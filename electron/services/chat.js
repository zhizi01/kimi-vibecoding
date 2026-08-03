import { getSettings } from './settings.js'
import { recordUsage } from './usage.js'
import { appendMessages } from './sessions.js'

// 聊天补全：OpenAI 兼容端点，非流式一次性返回
const DEFAULT_MODEL = 'k3-256k'

export async function sendChat({ projectId, sessionId, content }) {
  const { apiBaseUrl, apiKey, model: configuredModel } = getSettings()
  const model = configuredModel || DEFAULT_MODEL
  if (!apiKey) return { ok: false, error: '尚未配置 API Key，请前往设置页授权' }
  if (!content?.trim()) return { ok: false, error: '消息不能为空' }

  // 先落盘用户消息
  const userMsg = { role: 'user', content: content.trim(), time: Date.now() }
  let session = appendMessages(projectId, sessionId, [userMsg])
  if (!session) return { ok: false, error: '会话不存在' }

  const url = `${(apiBaseUrl || '').replace(/\/+$/, '')}/chat/completions`
  const messages = session.messages.map(({ role, content: c }) => ({ role, content: c }))

  let res
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({ model, messages, stream: false }),
      signal: AbortSignal.timeout(120000),
    })
  } catch (err) {
    return { ok: false, error: `请求失败：${err?.message ?? '网络错误'}`, session }
  }

  if (!res.ok) {
    const body = await res.text().catch(() => '')
    return { ok: false, error: `API 返回 HTTP ${res.status}${body ? `：${body.slice(0, 200)}` : ''}`, session }
  }

  let payload
  try {
    payload = await res.json()
  } catch {
    return { ok: false, error: 'API 响应解析失败', session }
  }

  const answer = payload.choices?.[0]?.message?.content ?? ''
  const input = payload.usage?.prompt_tokens ?? 0
  const output = payload.usage?.completion_tokens ?? 0
  const lines = answer ? answer.split('\n').length : 0

  // 按本软件内的实际 API 使用记账
  recordUsage({ projectId, model, input, output, lines })

  const assistantMsg = { role: 'assistant', content: answer, time: Date.now() }
  session = appendMessages(projectId, sessionId, [assistantMsg])

  return { ok: true, session, usage: { input, output, lines } }
}

// 拉取 OpenAI 兼容 /models 列表，失败时返回空数组（界面回退到默认模型）
export async function listModels() {
  const { apiBaseUrl, apiKey } = getSettings()
  if (!apiKey) return []
  const url = `${(apiBaseUrl || '').replace(/\/+$/, '')}/models`
  try {
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(15000),
    })
    if (!res.ok) return []
    const payload = await res.json()
    return (payload.data ?? []).map((m) => m?.id).filter(Boolean)
  } catch {
    return []
  }
}
