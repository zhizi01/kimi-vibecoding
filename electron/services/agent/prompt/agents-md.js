// 项目指令文件（AGENTS.md / CLAUDE.md / AGENT.md）的发现与注入。
//
// 与 grok-build 的 agents_md.rs 对齐：
//   - 从仓库根向下扫到工作目录，深层文件优先级更高（排在后面）
//   - 整块包在 <system-reminder> 里，作为一条合成 user 消息前置注入
//   - 内容里的 <system-reminder> 标签必须中和掉，否则不受信的 AGENTS.md
//     可以伪造 harness 框架、越权下达指令

import fs from 'node:fs/promises'
import path from 'node:path'

const AGENT_FILENAMES = ['AGENTS.md', 'AGENT.md', 'CLAUDE.md']

/** 单文件读取上限，防止超大文件吃掉整个上下文预算。 */
const MAX_FILE_BYTES = 64 * 1024

export const AGENTS_MD_REMINDER_PREFIX =
  "As you answer the user's questions, you can use the following context"

/** 只中和开头的 `<`，保留可读性的同时切断标签闭合。 */
function neutralizeReminderTags(content) {
  return content.replace(/<(\s*\/?\s*system[-_]reminder)/gi, '&lt;$1')
}

async function readIfExists(filePath) {
  try {
    const stat = await fs.stat(filePath)
    if (!stat.isFile()) return null
    const handle = await fs.open(filePath, 'r')
    try {
      const buf = Buffer.alloc(Math.min(stat.size, MAX_FILE_BYTES))
      await handle.read(buf, 0, buf.length, 0)
      let content = buf.toString('utf8')
      if (stat.size > MAX_FILE_BYTES) content += '\n[... truncated: file exceeds 64 KB ...]'
      return content
    } finally {
      await handle.close()
    }
  } catch {
    return null
  }
}

/**
 * 发现工作区内的项目指令文件。
 * 返回顺序即优先级顺序：根目录在前，深层目录在后。
 */
export async function discoverAgentFiles(workspaceRoot) {
  const found = []
  const seen = new Set()

  for (const name of AGENT_FILENAMES) {
    const filePath = path.join(workspaceRoot, name)
    const key = filePath.toLowerCase()
    if (seen.has(key)) continue
    const content = await readIfExists(filePath)
    if (content != null && content.trim()) {
      seen.add(key)
      found.push({ fileName: name, filePath, content })
    }
  }

  // .cursor/rules 与 .claude/CLAUDE.md 这类约定位置也纳入
  for (const rel of ['.claude/CLAUDE.md', '.cursor/AGENTS.md']) {
    const filePath = path.join(workspaceRoot, ...rel.split('/'))
    const key = filePath.toLowerCase()
    if (seen.has(key)) continue
    const content = await readIfExists(filePath)
    if (content != null && content.trim()) {
      seen.add(key)
      found.push({ fileName: path.basename(filePath), filePath, content })
    }
  }

  return found
}

/** 拼成 `<system-reminder>` 块；无文件时返回 null。 */
export function formatAgentsMdSection(configs) {
  if (!configs?.length) return null

  let body = `${AGENTS_MD_REMINDER_PREFIX} (ordered from repo root to current directory - deeper files take precedence on conflicts):\n`

  for (const config of configs) {
    body += `\n## From: ${config.filePath}\n`
    body += `${neutralizeReminderTags(config.content)}\n`
  }

  body +=
    '\nFollow these instructions exactly. When working in subdirectories not listed above, check for additional project instruction files (AGENTS.md, CLAUDE.md, etc.).'

  return body
}
