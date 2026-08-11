// 修掉历史会话里的两类脏数据。
//
// 这些数据是旧版本写进去的，新版本的代码已经不会再产生：
//   1. content 为空的 assistant 消息 —— 恢复历史时会变成非法请求（400）
//   2. 连续重复的用户消息 —— 失败回合被反复落盘留下的
//
// 运行：node scripts/repair-sessions.mjs [--dry]

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const dryRun = process.argv.includes('--dry')
const dir = path.join(os.homedir(), 'Documents', '.kimi-vibecoding', 'sessions')

if (!fs.existsSync(dir)) {
  console.log('没有会话目录，无需处理')
  process.exit(0)
}

let filesChanged = 0
let emptyRemoved = 0
let dupesRemoved = 0

for (const name of fs.readdirSync(dir).filter((f) => f.endsWith('.json'))) {
  const file = path.join(dir, name)
  let doc
  try {
    doc = JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch (err) {
    console.error(`跳过 ${name}：JSON 解析失败 — ${err.message}`)
    continue
  }

  let touched = false

  for (const session of doc.sessions ?? []) {
    const before = session.messages?.length ?? 0
    const cleaned = []

    for (const m of session.messages ?? []) {
      // 空 assistant：没有正文的那条。带 toolCalls 也一样丢 —— 工具调用本来
      // 就不会回放进上下文，界面上的记录价值不抵它引发 400 的风险。
      if (m.role === 'assistant' && !String(m.content ?? '').trim()) {
        emptyRemoved++
        touched = true
        continue
      }

      // 紧邻的重复用户消息
      const prev = cleaned.at(-1)
      if (m.role === 'user' && prev?.role === 'user' && prev.content === m.content) {
        dupesRemoved++
        touched = true
        continue
      }

      cleaned.push(m)
    }

    if (cleaned.length !== before) session.messages = cleaned
  }

  if (touched) {
    filesChanged++
    if (!dryRun) fs.writeFileSync(file, JSON.stringify(doc, null, 2), 'utf8')
    console.log(`${dryRun ? '[dry] ' : ''}${name}: 已清理`)
  }
}

console.log(
  `\n${dryRun ? '将会' : '已'}处理 ${filesChanged} 个文件：移除 ${emptyRemoved} 条空 assistant 消息、${dupesRemoved} 条重复用户消息`
)
