// grep —— 内容检索。
//
// 优先调用 ripgrep（快几个数量级），检测不到就退回纯 JS 遍历，保证在没装 rg 的
// 机器上功能不缺失。输出包在 <workspace_result> 里，让模型清楚这是工作区内的
// 检索结果而不是它自己的推断。

import { spawn } from 'node:child_process'
import fs from 'node:fs/promises'
import path from 'node:path'
import { resolveInWorkspaceSafe, displayPath } from '../paths.js'
import { truncateLine, DEFAULT_MAX_CHARS_PER_LINE } from '../truncate.js'

const CONTENT_LINE_LIMIT = 2000
const CONTENT_LINE_DEFAULT = 200
const FILE_COUNT_LIMIT = 10000
const FILE_COUNT_DEFAULT = 500
const GREP_TIMEOUT_MS = 20000
const MAX_STDOUT_BYTES = 5_000_000

const SKIP_DIRS = new Set(['.git', 'node_modules', 'dist', 'build', '.next', '.venv', '__pycache__'])

let ripgrepChecked = false
let ripgrepAvailable = false

async function hasRipgrep() {
  if (ripgrepChecked) return ripgrepAvailable
  ripgrepChecked = true
  ripgrepAvailable = await new Promise((resolve) => {
    try {
      const child = spawn('rg', ['--version'], { stdio: 'ignore', shell: false })
      child.on('error', () => resolve(false))
      child.on('close', (code) => resolve(code === 0))
    } catch {
      resolve(false)
    }
  })
  return ripgrepAvailable
}

function runRipgrep(args, cwd, signal) {
  return new Promise((resolve) => {
    const child = spawn('rg', args, { cwd, shell: false })
    let stdout = ''
    let stderr = ''
    let bytes = 0
    let settled = false

    const timer = setTimeout(() => {
      if (!settled) child.kill()
    }, GREP_TIMEOUT_MS)

    const onAbort = () => child.kill()
    signal?.addEventListener('abort', onAbort, { once: true })

    child.stdout.on('data', (chunk) => {
      bytes += chunk.length
      if (bytes > MAX_STDOUT_BYTES) {
        child.kill()
        return
      }
      stdout += chunk.toString('utf8')
    })
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString('utf8')
    })
    child.on('error', (err) => {
      settled = true
      clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
      resolve({ code: -1, stdout: '', stderr: err.message })
    })
    child.on('close', (code) => {
      settled = true
      clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
      resolve({ code, stdout, stderr })
    })
  })
}

/** 极简 glob → RegExp，支持 `*` `?` `**` 和 `{a,b}`。 */
function globToRegExp(glob) {
  let out = ''
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i]
    if (c === '*') {
      if (glob[i + 1] === '*') {
        out += '.*'
        i++
        if (glob[i + 1] === '/') i++
      } else out += '[^/]*'
    } else if (c === '?') out += '[^/]'
    else if (c === '{') out += '('
    else if (c === '}') out += ')'
    else if (c === ',') out += '|'
    else out += c.replace(/[.+^${}()|[\]\\]/g, '\\$&')
  }
  return new RegExp(`^${out}$`, 'i')
}

async function* walkFiles(dir, root) {
  let entries
  try {
    entries = await fs.readdir(dir, { withFileTypes: true })
  } catch {
    return
  }
  for (const entry of entries) {
    if (entry.name.startsWith('.') && entry.name !== '.env.example') continue
    const abs = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue
      yield* walkFiles(abs, root)
    } else if (entry.isFile()) {
      yield abs
    }
  }
}

/** 纯 JS 后备实现。逐文件读、逐行匹配，跳过疑似二进制。 */
async function jsGrep(rootDir, workspaceRoot, opts) {
  const { regex, globRe, before, after, mode, limit } = opts
  const contentLines = []
  const files = []
  const counts = new Map()
  let truncated = false

  for await (const abs of walkFiles(rootDir, workspaceRoot)) {
    if (globRe && !globRe.test(displayPath(workspaceRoot, abs))) continue

    let text
    try {
      const buf = await fs.readFile(abs)
      if (buf.includes(0)) continue
      if (buf.length > 2_000_000) continue
      text = buf.toString('utf8')
    } catch {
      continue
    }

    const lines = text.split('\n')
    let fileHits = 0
    for (let i = 0; i < lines.length; i++) {
      regex.lastIndex = 0
      if (!regex.test(lines[i])) continue
      fileHits++
      if (mode === 'content') {
        const rel = displayPath(workspaceRoot, abs)
        for (let b = Math.max(0, i - before); b < i; b++) {
          contentLines.push(`${rel}-${b + 1}-${truncateLine(lines[b])}`)
        }
        contentLines.push(`${rel}:${i + 1}:${truncateLine(lines[i])}`)
        for (let a = i + 1; a <= Math.min(lines.length - 1, i + after); a++) {
          contentLines.push(`${rel}-${a + 1}-${truncateLine(lines[a])}`)
        }
        if (contentLines.length > limit) {
          truncated = true
          break
        }
      }
    }

    if (fileHits) {
      files.push(displayPath(workspaceRoot, abs))
      counts.set(displayPath(workspaceRoot, abs), fileHits)
      if (mode !== 'content' && files.length > limit) {
        truncated = true
        break
      }
    }
    if (truncated) break
  }

  return { contentLines, files, counts, truncated }
}

export const grepTool = {
  name: 'grep',
  kind: 'search',
  readOnly: true,
  description: `A powerful search tool for finding content inside files.

Usage:
- Prefer this over shell grep/findstr. Supports full regex syntax (e.g. "log.*Error", "function\\s+\\w+").
- Filter files with the \`glob\` parameter (e.g. "*.js", "**/*.{ts,tsx}").
- Output modes: "content" shows matching lines (default), "files_with_matches" shows only file paths, "count" shows match counts per file.
- Use "files_with_matches" first when you want to know where something lives, then read those files.
- Results are capped; when truncated the summary says "at least N", so narrow the pattern or use head_limit.`,
  parameters: {
    type: 'object',
    properties: {
      pattern: {
        type: 'string',
        description: 'The regular expression pattern to search for in file contents.',
      },
      path: {
        type: 'string',
        description: 'File or directory to search in. Defaults to the workspace root.',
      },
      glob: {
        type: 'string',
        description: 'Glob pattern to filter files (e.g. "*.js", "*.{ts,tsx}").',
      },
      output_mode: {
        type: 'string',
        enum: ['content', 'files_with_matches', 'count'],
        description:
          'Output mode: "content" shows matching lines, "files_with_matches" shows file paths, "count" shows per-file match counts. Defaults to "content".',
      },
      '-i': { type: 'boolean', description: 'Case insensitive search.' },
      '-A': { type: 'integer', description: 'Number of lines to show after each match.' },
      '-B': { type: 'integer', description: 'Number of lines to show before each match.' },
      '-C': { type: 'integer', description: 'Number of lines to show before and after each match.' },
      head_limit: {
        type: 'integer',
        description:
          'Limit output to the first N lines (content mode) or N files. Defaults to 200 lines / 500 files.',
      },
      multiline: {
        type: 'boolean',
        description: 'Enable multiline mode where . matches newlines and patterns can span lines.',
      },
    },
    required: ['pattern'],
  },

  title: (input) => `Grep ${JSON.stringify(input?.pattern ?? '')}`,

  async execute(input, ctx) {
    const { workspaceRoot, signal } = ctx
    const mode = input.output_mode ?? 'content'
    const searchRoot = input.path
      ? await resolveInWorkspaceSafe(workspaceRoot, input.path)
      : workspaceRoot

    const context = Number(input['-C']) || 0
    const before = context || Number(input['-B']) || 0
    const after = context || Number(input['-A']) || 0

    const limit =
      mode === 'content'
        ? Math.min(Number(input.head_limit) || CONTENT_LINE_DEFAULT, CONTENT_LINE_LIMIT)
        : Math.min(Number(input.head_limit) || FILE_COUNT_DEFAULT, FILE_COUNT_LIMIT)

    const wrap = (body) =>
      `<workspace_result workspace_path="${displayPath(workspaceRoot, searchRoot)}">\n${body}\n</workspace_result>`

    let contentLines = []
    let files = []
    let counts = new Map()
    let truncated = false

    if (await hasRipgrep()) {
      const args = ['--no-heading', '--color', 'never']
      if (input['-i']) args.push('-i')
      if (input.multiline) args.push('-U', '--multiline-dotall')
      if (input.glob) args.push('--glob', input.glob)
      if (mode === 'content') {
        args.push('-n')
        if (before) args.push('-B', String(before))
        if (after) args.push('-A', String(after))
      } else if (mode === 'files_with_matches') args.push('-l')
      else args.push('-c')
      // 多读一行用来区分"恰好装满"和"确实溢出"
      args.push('-m', String(limit + 1), '--regexp', input.pattern, '--', searchRoot)

      const { code, stdout, stderr } = await runRipgrep(args, workspaceRoot, signal)
      if (code === -1) {
        ripgrepAvailable = false
      } else {
        if (code === 1 && !stdout.trim()) return wrap('No matches found')
        if (code === 2 && stderr) return wrap(`Search failed: ${stderr.trim().slice(0, 400)}`)

        const lines = stdout.split('\n').filter(Boolean)
        truncated = lines.length > limit
        const kept = lines.slice(0, limit)
        if (mode === 'content') contentLines = kept.map((l) => truncateLine(l, DEFAULT_MAX_CHARS_PER_LINE))
        else if (mode === 'files_with_matches') files = kept.map((l) => displayPath(workspaceRoot, l))
        else {
          for (const l of kept) {
            const idx = l.lastIndexOf(':')
            counts.set(displayPath(workspaceRoot, l.slice(0, idx)), Number(l.slice(idx + 1)) || 0)
          }
        }
      }
    }

    if (!ripgrepAvailable) {
      let regex
      try {
        regex = new RegExp(input.pattern, input['-i'] ? 'i' : '')
      } catch (err) {
        return wrap(`Invalid regular expression: ${err.message}`)
      }
      const result = await jsGrep(searchRoot, workspaceRoot, {
        regex,
        globRe: input.glob ? globToRegExp(input.glob) : null,
        before,
        after,
        mode,
        limit,
      })
      contentLines = result.contentLines.slice(0, limit)
      files = result.files.slice(0, limit)
      counts = result.counts
      truncated = result.truncated
    }

    const atLeast = truncated ? 'at least ' : ''

    if (mode === 'files_with_matches') {
      if (!files.length) return wrap('No matches found')
      return {
        content: wrap(`Found ${atLeast}${files.length} files\n${files.join('\n')}`),
        detail: { mode, count: files.length },
      }
    }

    if (mode === 'count') {
      if (!counts.size) return wrap('No matches found')
      const total = [...counts.values()].reduce((a, b) => a + b, 0)
      const body = [...counts.entries()].map(([f, n]) => `${f}: ${n}`).join('\n')
      return {
        content: wrap(`Found ${total} matches across ${atLeast}${counts.size} files\n${body}`),
        detail: { mode, count: counts.size },
      }
    }

    if (!contentLines.length) return wrap('No matches found')
    const footer = truncated ? `\n... [output truncated at ${limit} lines] ...` : ''
    return {
      content: wrap(`Found ${atLeast}${contentLines.length} matching lines\n${contentLines.join('\n')}${footer}`),
      detail: { mode, count: contentLines.length },
    }
  },
}
