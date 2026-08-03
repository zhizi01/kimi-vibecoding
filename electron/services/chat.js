import { getSettings } from './settings.js'
import { recordUsage } from './usage.js'
import { appendMessages } from './sessions.js'

// 聊天补全：OpenAI 兼容端点；sendChat 为非流式一次性返回，sendChatStream 为 SSE 流式
const DEFAULT_MODEL = 'k3-256k'

// 粗略估算 token：CJK 约 1 字 1 token，其余约 4 字符 1 token
// 仅用于用户消息与缺失 usage 时的兜底统计（渲染进程 format.js 中有一份相同实现）
export function estimateTokens(text) {
  if (!text) return 0
  const cjk = (text.match(/[一-鿿＀-￿　-〿]/g) ?? []).length
  return Math.max(1, Math.round(cjk + (text.length - cjk) / 4))
}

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

// 流式聊天补全：SSE 逐块推送，onEvent 收到 { sessionId, type, ... } 事件
// type: 'reasoning' 思考增量 | 'delta' 正文增量 | 'done' 完成 | 'error' 流中断
export async function sendChatStream({ projectId, sessionId, content }, onEvent = () => {}) {
  const { apiBaseUrl, apiKey, model: configuredModel } = getSettings()
  const model = configuredModel || DEFAULT_MODEL
  if (!apiKey) return { ok: false, error: '尚未配置 API Key，请前往设置页授权' }
  if (!content?.trim()) return { ok: false, error: '消息不能为空' }

  // 先落盘用户消息（时间为发送时间，tokens 为本地估算）
  const text = content.trim()
  const userMsg = { role: 'user', content: text, time: Date.now(), tokens: estimateTokens(text) }
  let session = appendMessages(projectId, sessionId, [userMsg])
  if (!session) return { ok: false, error: '会话不存在' }

  const emit = (msg) => onEvent({ sessionId, ...msg })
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
      body: JSON.stringify({
        model,
        messages,
        stream: true,
        stream_options: { include_usage: true },
      }),
      signal: AbortSignal.timeout(300000),
    })
  } catch (err) {
    return { ok: false, error: `请求失败：${err?.message ?? '网络错误'}`, session }
  }

  if (!res.ok) {
    const body = await res.text().catch(() => '')
    return { ok: false, error: `API 返回 HTTP ${res.status}${body ? `：${body.slice(0, 200)}` : ''}`, session }
  }

  // 解析 SSE：data: {...}\n\n，结束标记 data: [DONE]
  let answer = ''
  let reasoning = ''
  let usage = null
  try {
    const reader = res.body.getReader()
    const decoder = new TextDecoder()
    let buf = ''
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      buf += decoder.decode(value, { stream: true })
      const lines = buf.split('\n')
      buf = lines.pop() ?? ''
      for (const line of lines) {
        const t = line.trim()
        if (!t.startsWith('data:')) continue
        const data = t.slice(5).trim()
        if (!data || data === '[DONE]') continue
        let json
        try {
          json = JSON.parse(data)
        } catch {
          continue
        }
        if (json.usage) usage = json.usage
        const delta = json.choices?.[0]?.delta
        if (delta?.reasoning_content) {
          reasoning += delta.reasoning_content
          emit({ type: 'reasoning', delta: delta.reasoning_content })
        }
        if (delta?.content) {
          answer += delta.content
          emit({ type: 'delta', delta: delta.content })
        }
      }
    }
  } catch (err) {
    // 流中断：已收到的部分内容仍然落盘，避免整段丢失
    if (answer || reasoning) {
      const partial = { role: 'assistant', content: answer, time: Date.now(), tokens: estimateTokens(answer) }
      if (reasoning) partial.reasoning = reasoning
      session = appendMessages(projectId, sessionId, [partial])
    }
    const error = `连接中断：${err?.message ?? '网络错误'}`
    emit({ type: 'error', error, session })
    return { ok: false, error, session }
  }

  const input = usage?.prompt_tokens ?? 0
  const output = usage?.completion_tokens ?? estimateTokens(answer)
  const lines = answer ? answer.split('\n').length : 0

  // 按本软件内的实际 API 使用记账
  recordUsage({ projectId, model, input, output, lines })

  const assistantMsg = { role: 'assistant', content: answer, time: Date.now(), tokens: output }
  if (reasoning) assistantMsg.reasoning = reasoning
  session = appendMessages(projectId, sessionId, [assistantMsg])

  emit({ type: 'done', session, usage: { input, output, lines } })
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
