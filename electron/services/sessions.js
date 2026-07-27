import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { storeDir } from './storeDir.js'

// 会话存储：每个项目一个文件 ~/Documents/.kimi-vibecoding/sessions/<projectId>.json
// 结构: { sessions: [{ id, title, createdAt, updatedAt, messages: [{ role, content, time }] }] }
function sessionFile(projectId) {
  const dir = path.join(storeDir(), 'sessions')
  fs.mkdirSync(dir, { recursive: true })
  return path.join(dir, `${projectId}.json`)
}

function load(projectId) {
  try {
    const raw = JSON.parse(fs.readFileSync(sessionFile(projectId), 'utf-8'))
    return Array.isArray(raw.sessions) ? raw.sessions : []
  } catch {
    return []
  }
}

function save(projectId, sessions) {
  fs.writeFileSync(sessionFile(projectId), JSON.stringify({ sessions }, null, 2), 'utf-8')
}

export function listSessions(projectId) {
  return load(projectId)
    .map(({ messages, ...meta }) => ({ ...meta, messageCount: messages?.length ?? 0 }))
    .sort((a, b) => b.updatedAt - a.updatedAt)
}

export function getSession(projectId, sessionId) {
  return load(projectId).find((s) => s.id === sessionId) ?? null
}

export function createSession(projectId) {
  const sessions = load(projectId)
  const now = Date.now()
  const session = {
    id: crypto.randomUUID(),
    title: '新会话',
    createdAt: now,
    updatedAt: now,
    messages: [],
  }
  sessions.push(session)
  save(projectId, sessions)
  return session
}

export function deleteSession(projectId, sessionId) {
  save(
    projectId,
    load(projectId).filter((s) => s.id !== sessionId)
  )
}

// 追加消息并更新标题/时间；返回更新后的会话
export function appendMessages(projectId, sessionId, newMessages) {
  const sessions = load(projectId)
  const session = sessions.find((s) => s.id === sessionId)
  if (!session) return null
  session.messages.push(...newMessages)
  session.updatedAt = Date.now()
  // 首条用户消息生成会话名
  if (session.title === '新会话') {
    const firstUser = session.messages.find((m) => m.role === 'user')
    if (firstUser) session.title = firstUser.content.replace(/\s+/g, ' ').slice(0, 30)
  }
  save(projectId, sessions)
  return session
}
