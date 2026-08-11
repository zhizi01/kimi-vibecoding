// list_dir —— 目录列举。
//
// 预算驱动的 BFS 展开（照搬 grok-build 的 budget_expand 思路）：先建树，再按层
// 尝试展开，一旦渲染长度要超预算就把该节点保持折叠、只显示"多少个文件 + 扩展名
// 分布"。这样在巨型目录上也能给出有用的概览，而不是刷屏或者直接放弃。

import fs from 'node:fs/promises'
import path from 'node:path'
import { resolveInWorkspaceSafe, displayPath } from '../paths.js'

const DEFAULT_MAX_OUTPUT_CHARS = 10000
const TOP_K_EXTENSIONS = 5
const SKIP_DIRS = new Set(['.git', 'node_modules', 'dist', 'build', '.next', '.venv', '__pycache__'])

async function buildNode(abs, depth, maxDepth) {
  const node = { abs, name: path.basename(abs), dir: true, children: null, fileCount: 0, exts: new Map() }
  let entries
  try {
    entries = await fs.readdir(abs, { withFileTypes: true })
  } catch {
    return node
  }

  const kids = []
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue
    if (entry.isDirectory() && SKIP_DIRS.has(entry.name)) continue

    const childAbs = path.join(abs, entry.name)
    if (entry.isDirectory()) {
      const child =
        depth < maxDepth
          ? await buildNode(childAbs, depth + 1, maxDepth)
          : { abs: childAbs, name: entry.name, dir: true, children: null, fileCount: 0, exts: new Map() }
      kids.push(child)
      node.fileCount += child.fileCount
      for (const [ext, n] of child.exts) node.exts.set(ext, (node.exts.get(ext) ?? 0) + n)
    } else {
      kids.push({ abs: childAbs, name: entry.name, dir: false })
      node.fileCount++
      const ext = path.extname(entry.name) || '(no ext)'
      node.exts.set(ext, (node.exts.get(ext) ?? 0) + 1)
    }
  }

  kids.sort((a, b) => (a.dir === b.dir ? a.name.localeCompare(b.name) : a.dir ? -1 : 1))
  node.children = kids
  return node
}

function summarize(node) {
  const top = [...node.exts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, TOP_K_EXTENSIONS)
    .map(([ext, n]) => `${ext}×${n}`)
    .join(', ')
  return `${node.fileCount} files${top ? ` (${top})` : ''}`
}

function render(node, indent, expanded) {
  const lines = []
  for (const child of node.children ?? []) {
    if (!child.dir) {
      lines.push(`${indent}${child.name}`)
    } else if (expanded.has(child)) {
      lines.push(`${indent}${child.name}/`)
      lines.push(...render(child, `${indent}  `, expanded))
    } else {
      lines.push(`${indent}${child.name}/  — ${summarize(child)}`)
    }
  }
  return lines
}

/** BFS 逐层展开，每次展开前先估算渲染长度，超预算就停手。 */
function budgetExpand(root, budget) {
  const expanded = new Set()
  const queue = [...(root.children ?? []).filter((c) => c.dir)]

  while (queue.length) {
    const node = queue.shift()
    expanded.add(node)
    const size = render(root, '  ', expanded).join('\n').length
    if (size > budget) {
      expanded.delete(node)
      continue
    }
    for (const child of node.children ?? []) if (child.dir) queue.push(child)
  }
  return expanded
}

export const listDirTool = {
  name: 'list_dir',
  kind: 'list',
  readOnly: true,
  description: `Lists files and directories in a given path.

The 'target_directory' parameter can be relative to the workspace root or absolute.

Other details:
- The result does not display dot-files and dot-directories.
- Build output and dependency directories (node_modules, dist, .git) are not shown.
- Large directories are summarized with file counts and extension breakdowns instead of listing all files.`,
  parameters: {
    type: 'object',
    properties: {
      target_directory: {
        type: 'string',
        description: 'Path to directory to list contents of, relative to the workspace root or absolute.',
      },
    },
    required: ['target_directory'],
  },

  title: (input) => `List ${input?.target_directory ?? '.'}`,

  async execute(input, ctx) {
    const { workspaceRoot } = ctx
    const target = input.target_directory ?? '.'
    const abs = await resolveInWorkspaceSafe(workspaceRoot, target)
    const shown = displayPath(workspaceRoot, abs)

    let stat
    try {
      stat = await fs.stat(abs)
    } catch (err) {
      if (err.code === 'ENOENT') return `Error: ${shown} does not exist.`
      if (err.code === 'EACCES') return `Permission denied: ${shown}`
      return `Error: ${shown} is not a valid directory.`
    }
    if (stat.isFile()) return `Error: ${shown} is a file, not a directory.`
    if (!stat.isDirectory()) return `Error: ${shown} is not a valid directory.`

    const root = await buildNode(abs, 0, 4)
    if (!root.children?.length) return `- ${shown}/\n  no children found`

    const expanded = budgetExpand(root, DEFAULT_MAX_OUTPUT_CHARS)
    const body = render(root, '  ', expanded).join('\n')

    return {
      content: `- ${shown}/\n${body}`,
      detail: { path: shown, fileCount: root.fileCount },
    }
  },
}
