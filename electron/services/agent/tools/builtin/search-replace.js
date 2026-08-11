// search_replace —— 主力编辑工具。
//
// 语义与 grok-build 一致：精确字符串替换，old_string 必须唯一命中；空 old_string
// 表示新建文件。失败时的报错措辞很关键 —— "最近似匹配"提示能让模型一次就修对，
// 而不是反复瞎猜。

import fs from 'node:fs/promises'
import path from 'node:path'
import {
  resolveInWorkspaceSafe,
  displayPath,
  isDeniedPath,
  validatePathLength,
} from '../paths.js'

/** 生成 diff 预览时上下文行数。 */
const CONTEXT_LINES = 3

function countOccurrences(haystack, needle) {
  if (!needle) return 0
  let count = 0
  let idx = haystack.indexOf(needle)
  while (idx !== -1) {
    count++
    idx = haystack.indexOf(needle, idx + needle.length)
  }
  return count
}

/**
 * 找一处"最近似"的行给模型当线索：取 old_string 首行里最长的 token，
 * 在文件中找第一处包含它的行。
 */
function nearestMatchHint(content, oldString) {
  const firstLine = oldString.split('\n').find((l) => l.trim()) ?? ''
  const tokens = firstLine.split(/[^\w$.-]+/).filter((t) => t.length >= 3)
  if (!tokens.length) return ''
  const longest = tokens.reduce((a, b) => (b.length > a.length ? b : a))

  const lines = content.split('\n')
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].includes(longest)) {
      const snippet = `${i + 1}: ${lines[i].trim()}`
      return `\n\nNearest match: line ${snippet.slice(0, 200)}`
    }
  }
  return ''
}

/** 替换点周围的上下文，供 UI 渲染 diff。 */
function buildEditDetail(before, after, filePath) {
  const beforeLines = before.split('\n')
  const afterLines = after.split('\n')
  let start = 0
  while (
    start < beforeLines.length &&
    start < afterLines.length &&
    beforeLines[start] === afterLines[start]
  ) {
    start++
  }
  let endBefore = beforeLines.length - 1
  let endAfter = afterLines.length - 1
  while (endBefore >= start && endAfter >= start && beforeLines[endBefore] === afterLines[endAfter]) {
    endBefore--
    endAfter--
  }
  const from = Math.max(0, start - CONTEXT_LINES)
  return {
    path: filePath,
    startLine: from + 1,
    removed: beforeLines.slice(start, endBefore + 1),
    added: afterLines.slice(start, endAfter + 1),
    contextBefore: beforeLines.slice(from, start),
    contextAfter: beforeLines.slice(endBefore + 1, endBefore + 1 + CONTEXT_LINES),
  }
}

export const searchReplaceTool = {
  name: 'search_replace',
  kind: 'edit',
  readOnly: false,
  description: `Replace an exact string in a file.

- \`read_file\` prefixes each line with "LINE_NUMBER→". That prefix is not part of the file: match only what comes after the →, with its exact indentation.
- \`old_string\` must match exactly one place in the file. If it appears more than once, add surrounding lines to make it unique, or set \`replace_all\` to change every occurrence (handy for renaming an identifier).
- To create a new file, set \`old_string\` to an empty string. An empty \`old_string\` cannot overwrite an existing non-empty file.
- Read the file before editing it.`,
  parameters: {
    type: 'object',
    properties: {
      file_path: {
        type: 'string',
        description:
          'The path to the file to modify. You can use either a relative path in the workspace or an absolute path.',
      },
      old_string: { type: 'string', description: 'The text to replace' },
      new_string: {
        type: 'string',
        description: 'The text to replace it with (must be different from old_string)',
      },
      replace_all: {
        type: 'boolean',
        description: 'Replace all occurrences of old_string (default false)',
      },
    },
    required: ['file_path', 'old_string', 'new_string'],
  },

  title: (input) =>
    input?.old_string === '' ? `Create ${input?.file_path}` : `Edit ${input?.file_path ?? ''}`,

  writePath: (input, ctx) => {
    try {
      return path.resolve(ctx.workspaceRoot, input.file_path ?? '')
    } catch {
      return null
    }
  },

  async execute(input, ctx) {
    const { workspaceRoot } = ctx
    const { old_string: oldString = '', new_string: newString = '', replace_all: replaceAll } = input

    const abs = await resolveInWorkspaceSafe(workspaceRoot, input.file_path)
    const shown = displayPath(workspaceRoot, abs)

    if (isDeniedPath(workspaceRoot, abs)) {
      return `Error: ${shown} is inside an excluded directory (.git / node_modules) and cannot be edited.`
    }
    validatePathLength(abs)

    if (oldString === newString) {
      return 'Error: old_string and new_string are the same.'
    }

    let stat = null
    try {
      stat = await fs.stat(abs)
    } catch (err) {
      if (err.code !== 'ENOENT') return `Error: failed to access ${shown}: ${err.message}`
    }
    if (stat?.isDirectory()) return `Error: ${shown} is a directory, not a file.`

    // ── 新建文件 ──
    if (oldString === '') {
      if (stat && stat.size > 0) {
        return 'Error: old_string is empty, which is only allowed when creating a new file or when the file is empty.'
      }
      try {
        await fs.mkdir(path.dirname(abs), { recursive: true })
        await fs.writeFile(abs, newString, 'utf8')
      } catch (err) {
        if (err.code === 'ENOTDIR') {
          return `Error: cannot create ${shown}. A component of the path already exists as a file where a directory is expected.`
        }
        if (err.code === 'ENAMETOOLONG') {
          return 'Error: file name exceeds the 255-character limit. Please use a shorter file name.'
        }
        return `Error: failed to write ${shown}: ${err.message}`
      }
      return {
        content: `The file ${shown} has been created successfully.`,
        detail: { path: shown, created: true, added: newString.split('\n'), removed: [] },
      }
    }

    // ── 替换 ──
    if (!stat) return `Error: ${shown} does not exist. To create it, pass an empty old_string.`

    let original
    try {
      original = await fs.readFile(abs, 'utf8')
    } catch (err) {
      if (err.code === 'EACCES') return `Error: permission denied reading ${shown}.`
      return `Error: failed to read ${shown}: ${err.message}`
    }

    // CRLF 归一后匹配，写回时还原，避免在 Windows 上把整个文件的行尾改掉
    const hadCrlf = original.includes('\r\n')
    const text = hadCrlf ? original.replace(/\r\n/g, '\n') : original
    const needle = oldString.replace(/\r\n/g, '\n')
    const replacement = newString.replace(/\r\n/g, '\n')

    const occurrences = countOccurrences(text, needle)

    if (occurrences === 0) {
      return `The string to replace was not found in the file, use the read_file tool to see the correct string. The user may have changed the file since you last read it.${nearestMatchHint(text, needle)}`
    }
    if (occurrences > 1 && !replaceAll) {
      return `The string to replace was found ${occurrences} times in the file. Use replace_all to replace all occurrences, or include more context to only edit one occurrence.`
    }

    const updated = replaceAll
      ? text.split(needle).join(replacement)
      : text.replace(needle, () => replacement)

    const detail = buildEditDetail(text, updated, shown)

    try {
      await fs.writeFile(abs, hadCrlf ? updated.replace(/\n/g, '\r\n') : updated, 'utf8')
    } catch (err) {
      return `Error: failed to write ${shown}: ${err.message}`
    }

    const message = replaceAll
      ? `The file ${shown} has been updated. All ${occurrences} occurrences were successfully replaced.`
      : `The file ${shown} has been updated successfully.`

    return { content: message, detail }
  },
}
