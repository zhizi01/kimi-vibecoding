// glob —— 按文件名模式查找。
//
// 结果按修改时间倒序：最近改过的文件通常就是任务相关的文件，这个排序能让模型
// 第一眼看到最相关的目标。

import fs from 'node:fs/promises'
import path from 'node:path'
import { resolveInWorkspaceSafe, displayPath } from '../paths.js'

const MAX_RESULTS = 300
const SKIP_DIRS = new Set(['.git', 'node_modules', 'dist', 'build', '.next', '.venv', '__pycache__'])

/** glob → RegExp。`**` 跨目录，`*`/`?` 不跨目录，支持 `{a,b}` 分支。 */
export function globToRegExp(glob) {
  let out = ''
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i]
    if (c === '*') {
      if (glob[i + 1] === '*') {
        i++
        if (glob[i + 1] === '/') {
          i++
          out += '(?:.*/)?'
        } else out += '.*'
      } else out += '[^/]*'
    } else if (c === '?') out += '[^/]'
    else if (c === '{') out += '(?:'
    else if (c === '}') out += ')'
    else if (c === ',') out += '|'
    else out += c.replace(/[.+^$()|[\]\\]/g, '\\$&')
  }
  return new RegExp(`^${out}$`, 'i')
}

async function* walk(dir) {
  let entries
  try {
    entries = await fs.readdir(dir, { withFileTypes: true })
  } catch {
    return
  }
  for (const entry of entries) {
    const abs = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name) || entry.name.startsWith('.')) continue
      yield* walk(abs)
    } else if (entry.isFile()) {
      yield abs
    }
  }
}

export const globTool = {
  name: 'glob',
  kind: 'list',
  readOnly: true,
  description: `Find files by name pattern.

- Works fast with codebases of any size.
- Returns matching file paths sorted by modification time (most recent first).
- Patterns not starting with "**/" are automatically prepended with "**/" to enable recursive searching.
- Examples: "*.js" finds all .js files; "src/**/*.tsx" finds tsx files under src; "**/test_*.py".
- Use this when you know the filename shape. Use \`grep\` when you know the file contents.`,
  parameters: {
    type: 'object',
    properties: {
      glob_pattern: { type: 'string', description: 'The glob pattern to match files against.' },
      target_directory: {
        type: 'string',
        description: 'Directory to search in. Defaults to the workspace root.',
      },
    },
    required: ['glob_pattern'],
  },

  title: (input) => `Glob ${input?.glob_pattern ?? ''}`,

  async execute(input, ctx) {
    const { workspaceRoot } = ctx
    const searchRoot = input.target_directory
      ? await resolveInWorkspaceSafe(workspaceRoot, input.target_directory)
      : workspaceRoot

    let pattern = String(input.glob_pattern ?? '').trim()
    if (!pattern) return 'Error: glob_pattern must be a non-empty string.'
    if (!pattern.startsWith('**/') && !pattern.startsWith('/')) pattern = `**/${pattern}`

    const re = globToRegExp(pattern)
    const hits = []

    for await (const abs of walk(searchRoot)) {
      const rel = displayPath(searchRoot, abs)
      if (!re.test(rel)) continue
      let mtime = 0
      try {
        mtime = (await fs.stat(abs)).mtimeMs
      } catch {
        // 竞态删除：忽略即可
      }
      hits.push({ path: displayPath(workspaceRoot, abs), mtime })
      if (hits.length > MAX_RESULTS * 4) break
    }

    if (!hits.length) return `No files matched ${input.glob_pattern}`

    hits.sort((a, b) => b.mtime - a.mtime)
    const shown = hits.slice(0, MAX_RESULTS)
    const footer =
      hits.length > MAX_RESULTS ? `\n... [${hits.length - MAX_RESULTS} more files truncated] ...` : ''

    return {
      content: `Found ${hits.length} files\n${shown.map((h) => h.path).join('\n')}${footer}`,
      detail: { count: hits.length },
    }
  },
}
