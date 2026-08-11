// read_file —— 读文件。
//
// 行号格式沿用 grok-build：`LINE_NUMBER→LINE_CONTENT`，且只在首行和每 10 行打
// 锚点，中间行只给内容。相比每行都带行号，这样能省掉可观的 token，而模型依然
// 可以从最近的锚点数出任意一行的行号。

import fs from 'node:fs/promises'
import path from 'node:path'
import { resolveInWorkspaceSafe, displayPath, isDeniedPath } from '../paths.js'
import { estimateTokens } from '../../tokens.js'

export const MAX_LINES_READ = 1000
export const MAX_NUM_TOKENS = 25000

const BINARY_SAMPLE_SIZE = 8192
const NON_PRINTABLE_THRESHOLD = 0.3

/** 采样前 8 KB，不可打印字符占比超过 30% 就认为是二进制。 */
function looksBinary(buf) {
  const sample = buf.subarray(0, BINARY_SAMPLE_SIZE)
  if (sample.length === 0) return false
  let nonPrintable = 0
  for (const byte of sample) {
    if (byte === 0) return true
    const printable = byte === 9 || byte === 10 || byte === 13 || (byte >= 32 && byte < 127)
    if (!printable) nonPrintable++
  }
  return nonPrintable / sample.length > NON_PRINTABLE_THRESHOLD
}

/** 负 offset 表示从文件尾往回数，-1 即最后一行。 */
function resolveStartLine(totalLines, offset) {
  const raw = Number.isFinite(offset) ? Math.trunc(offset) : 1
  if (raw === 0) return 1
  if (raw > 0) return raw
  return Math.max(1, totalLines + raw + 1)
}

function formatWithAnchors(lines, startLine) {
  const out = []
  for (let i = 0; i < lines.length; i++) {
    const lineNum = startLine + i
    if (i === 0 || lineNum % 10 === 0) out.push(`${lineNum}→${lines[i]}`)
    else out.push(lines[i])
  }
  return out.join('\n')
}

export const readFileTool = {
  name: 'read_file',
  kind: 'read',
  readOnly: true,
  description: `Read a file.

Usage:
- The target_file parameter can be a relative path in the workspace or an absolute path
- By default, it reads up to ${MAX_LINES_READ} lines starting from the beginning of the file
- Line numbers (1-based) appear as anchors in the format LINE_NUMBER→LINE_CONTENT on the first returned line and on every 10th line of the file; the lines in between show content only. Count from the nearest anchor when referring to a specific line
- Use offset and limit to page through files that are too large to read at once
- You have the capability to call multiple tools in a single response. It is always better to speculatively read multiple files as a batch that are potentially useful.`,
  parameters: {
    type: 'object',
    properties: {
      target_file: {
        type: 'string',
        description:
          'The path of the file to read. You can use either a relative path in the workspace or an absolute path.',
      },
      offset: {
        type: 'integer',
        description:
          'The line number to start reading from (1-based). Negative values count back from the end of the file. Only provide if the file is too large to read at once.',
      },
      limit: {
        type: 'integer',
        description:
          'The number of lines to read. Only provide if the file is too large to read at once.',
      },
    },
    required: ['target_file'],
  },

  title: (input) => `Read ${input?.target_file ?? ''}`,

  async execute(input, ctx) {
    const { workspaceRoot } = ctx
    const abs = await resolveInWorkspaceSafe(workspaceRoot, input.target_file)
    const shown = displayPath(workspaceRoot, abs)

    if (isDeniedPath(workspaceRoot, abs)) {
      return `Error: ${shown} is inside an excluded directory (.git / node_modules) and cannot be read.`
    }

    let stat
    try {
      stat = await fs.stat(abs)
    } catch (err) {
      if (err.code === 'ENOENT') return `Error: ${shown} does not exist.`
      if (err.code === 'EACCES') return `Permission denied: ${shown}`
      return `Failed to read file: ${shown}, ${err.message}`
    }
    if (stat.isDirectory()) return `Error: ${shown} is a directory, not a file.`

    let buf
    try {
      buf = await fs.readFile(abs)
    } catch (err) {
      if (err.code === 'EACCES') return `Permission denied: ${shown}`
      return `Failed to read file: ${shown}, ${err.message}`
    }

    if (looksBinary(buf)) return `Cannot read binary file: ${shown}`
    if (buf.length === 0) return 'File is empty.'

    const content = buf.toString('utf8').replace(/\r\n/g, '\n')
    const allLines = content.split('\n')
    // 末尾换行会产生一个空串元素，它不是真实的一行
    if (allLines.length > 1 && allLines[allLines.length - 1] === '') allLines.pop()
    const totalLines = allLines.length

    // SKILL.md 与技能目录下的 md 完整读取：这类文件本身就是给模型的指令
    const isSkillFile =
      path.basename(abs) === 'SKILL.md' ||
      (abs.toLowerCase().includes(`${path.sep}skills${path.sep}`) && abs.endsWith('.md'))

    const startLine = resolveStartLine(totalLines, input.offset)
    if (startLine > totalLines) {
      return `(no lines returned: the requested window is past the end of the file; the file has ${totalLines} lines)`
    }

    const limit = isSkillFile
      ? totalLines
      : Math.max(1, Math.min(Number(input.limit) || MAX_LINES_READ, MAX_LINES_READ))
    const slice = allLines.slice(startLine - 1, startLine - 1 + limit)
    if (!slice.length) return '(no lines returned)'

    const body = formatWithAnchors(slice, startLine)
    const tokens = estimateTokens(body)

    if (!isSkillFile && tokens > MAX_NUM_TOKENS) {
      const singleLineHint =
        slice.length === 1
          ? " Note: the requested read is a single very long line, so line-based offset/limit cannot narrow it further. Use the 'run_terminal_cmd' tool to extract the parts you need."
          : ''
      if (input.offset != null || input.limit != null) {
        return `The requested line range (offset=${input.offset ?? 1}, limit=${limit}) contains ${tokens} tokens, which exceeds the maximum allowed tokens (${MAX_NUM_TOKENS} tokens).\nTry a smaller \`limit\`, a different starting \`offset\`, or use the 'grep' tool to search for specific content.${singleLineHint}`
      }
      return `File content (${tokens} tokens) exceeds maximum allowed tokens (${MAX_NUM_TOKENS} tokens).\nPlease use offset and limit parameters to read a shorter range, or use the 'grep' tool to search for specific content.${singleLineHint}`
    }

    const endLine = startLine + slice.length - 1
    const more =
      endLine < totalLines
        ? `\n\n(showing lines ${startLine}-${endLine} of ${totalLines}; use offset=${endLine + 1} to continue)`
        : ''

    return {
      content: body + more,
      detail: { path: shown, startLine, endLine, totalLines },
    }
  },
}
