// MCP Streamable HTTP 传输。
//
// 每个请求都是一次 POST。响应可能是普通 JSON，也可能是 SSE 流（服务器要推进度
// 通知时用），两种都要认。服务器在 initialize 响应里可能带 Mcp-Session-Id 头，
// 之后所有请求都要带上它。

const PROTOCOL_ACCEPT = 'application/json, text/event-stream'

export class HttpTransport {
  #onMessage = null
  #sessionId = null
  #closed = false

  constructor(config) {
    this.config = config
  }

  async start({ onMessage, onClose }) {
    this.#onMessage = onMessage
    this.onClose = onClose
  }

  #headers() {
    const headers = {
      'Content-Type': 'application/json',
      Accept: PROTOCOL_ACCEPT,
      ...this.config.headers,
    }
    if (this.#sessionId) headers['Mcp-Session-Id'] = this.#sessionId
    return headers
  }

  async send(message) {
    if (this.#closed) throw new Error(`MCP server '${this.config.name}' is closed`)

    let res
    try {
      res = await fetch(this.config.url, {
        method: 'POST',
        headers: this.#headers(),
        body: JSON.stringify(message),
      })
    } catch (err) {
      throw new Error(`MCP server '${this.config.name}' request failed: ${err.message}`)
    }

    const session = res.headers.get('mcp-session-id')
    if (session) this.#sessionId = session

    if (res.status === 401 || res.status === 403) {
      throw new Error(
        `MCP server '${this.config.name}': authentication required (HTTP ${res.status}). Add an Authorization header to its config.`
      )
    }
    if (!res.ok) {
      const body = await res.text().catch(() => '')
      throw new Error(
        `MCP server '${this.config.name}' returned HTTP ${res.status}${body ? `: ${body.slice(0, 300)}` : ''}`
      )
    }

    // 通知类消息没有响应体
    if (res.status === 202 || !res.body) return

    const contentType = res.headers.get('content-type') ?? ''
    if (contentType.includes('text/event-stream')) {
      await this.#drainSSE(res.body)
      return
    }

    const text = await res.text()
    if (!text.trim()) return
    try {
      const payload = JSON.parse(text)
      for (const m of Array.isArray(payload) ? payload : [payload]) this.#onMessage?.(m)
    } catch {
      throw new Error(`MCP server '${this.config.name}' returned a non-JSON response`)
    }
  }

  async #drainSSE(body) {
    const reader = body.getReader()
    const decoder = new TextDecoder('utf-8')
    let buffer = ''

    try {
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })

        let index
        while ((index = buffer.indexOf('\n')) !== -1) {
          const line = buffer.slice(0, index).replace(/\r$/, '')
          buffer = buffer.slice(index + 1)
          if (!line.startsWith('data:')) continue
          const data = line.slice(5).trim()
          if (!data || data === '[DONE]') continue
          try {
            this.#onMessage?.(JSON.parse(data))
          } catch {
            // 保活帧
          }
        }
      }
    } finally {
      reader.releaseLock?.()
    }
  }

  close() {
    this.#closed = true
  }
}
