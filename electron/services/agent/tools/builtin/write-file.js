// write_file —— 整文件写入。
//
// 覆盖已有文件是有损操作，所以描述里明确要求优先用 search_replace，
// 只在新建文件或整体重写时才用它。

import fs from 'node:fs/promises'
import path from 'node:path'
import {
  resolveInWorkspaceSafe,
  displayPath,
  isDeniedPath,
  validatePathLength,
} from '../paths.js'

export const writeFileTool = {
  name: 'write_file',
  kind: 'edit',
  readOnly: false,
  description: `Write a file to the local filesystem, overwriting it if it already exists.

Usage:
- ALWAYS prefer \`search_replace\` for modifying existing files. Use this tool only to create a new file or to rewrite a file end to end.
- Read the file first if it already exists.
- NEVER proactively create documentation files (*.md) or README files unless explicitly requested.`,
  parameters: {
    type: 'object',
    properties: {
      file_path: {
        type: 'string',
        description:
          'The path of the file to write. You can use either a relative path in the workspace or an absolute path.',
      },
      contents: { type: 'string', description: 'The full contents to write to the file.' },
    },
    required: ['file_path', 'contents'],
  },

  title: (input) => `Write ${input?.file_path ?? ''}`,

  writePath: (input, ctx) => {
    try {
      return path.resolve(ctx.workspaceRoot, input.file_path ?? '')
    } catch {
      return null
    }
  },

  async execute(input, ctx) {
    const { workspaceRoot } = ctx
    const abs = await resolveInWorkspaceSafe(workspaceRoot, input.file_path)
    const shown = displayPath(workspaceRoot, abs)

    if (isDeniedPath(workspaceRoot, abs)) {
      return `Error: ${shown} is inside an excluded directory (.git / node_modules) and cannot be written.`
    }
    validatePathLength(abs)

    const contents = String(input.contents ?? '')

    let existed = false
    try {
      const stat = await fs.stat(abs)
      if (stat.isDirectory()) return `Error: ${shown} is a directory, not a file.`
      existed = true
    } catch (err) {
      if (err.code !== 'ENOENT') return `Error: failed to access ${shown}: ${err.message}`
    }

    try {
      await fs.mkdir(path.dirname(abs), { recursive: true })
      await fs.writeFile(abs, contents, 'utf8')
    } catch (err) {
      if (err.code === 'ENOTDIR') {
        return `Error: cannot create ${shown}. A component of the path already exists as a file where a directory is expected.`
      }
      return `Error: failed to write ${shown}: ${err.message}`
    }

    const lines = contents ? contents.split('\n').length : 0
    return {
      content: existed
        ? `The file ${shown} has been overwritten (${lines} lines).`
        : `The file ${shown} has been created successfully (${lines} lines).`,
      detail: { path: shown, created: !existed, added: contents.split('\n'), removed: [] },
    }
  },
}
