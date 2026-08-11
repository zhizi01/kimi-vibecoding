// MCP 客户端：JSON-RPC 2.0 over stdio / Streamable HTTP。
//
// 协议版本固定写死，不跟着依赖漂移 —— 通告的协议版本应该是一个刻意的决定，
// 而不是某次升级的副作用。

import { StdioTransport } from './transport/stdio.js'
import { HttpTransport } from './transport/http.js'
import { DEFAULT_TOOL_TIMEOUT_MS } from './config.js'

export const PROTOCOL_VERSION = '2025-06-18'
export const CLIENT_NAME = 'kimi-vibecoding'
export const CLIENT_VERSION = '0.1.0'

/**
 * 各家 provider 对工具名的要求取最严交集：
 *   Anthropic/OpenAI: ^[a-zA-Z0-9_-]{1,64}$
 *   Google Gemini:    ^[a-zA-Z_][a-zA-Z0-9_.-]{0,63}$
 */
const TOOL_NAME_RE = /^[a-zA-Z_][a-zA-Z0-9_-]{0,63}$/

export function isValidToolName(name) {
  return TOOL_NAME_RE.test(name)
}

/**
 * 有些服务器对无参工具发 `inputSchema: {}`，缺 `type` 会被部分 OpenAI 兼容网关拒绝。
 */
export function normalizeInputSchema(schema) {
  const s = schema && typeof schema === 'object' && !Array.isArray(schema) ? { ...schema } : {}
  if (!s.type) s.type = 'object'
  if (!s.properties) s.properties = {}
  return s
}

export class McpClient {
  #transport = null
  #pending = new Map()
  #nextId = 1
  #closed = false

  constructor(config) {
    this.config = config
    this.serverInfo = null
    this.instructions = ''
    this.tools = []
  }

  get name() {
    return this.config.name
  }

  #handleMessage(message) {
    if (message?.id == null) return // 通知，暂不处理
    const pending = this.#pending.get(message.id)
    if (!pending) return
    this.#pending.delete(message.id)
    clearTimeout(pending.timer)

    if (message.error) {
      pending.reject(
        new Error(`MCP server '${this.name}': ${message.error.message ?? 'unknown error'}`)
      )
    } else {
      pending.resolve(message.result)
    }
  }

  #failAll(err) {
    for (const { reject, timer } of this.#pending.values()) {
      clearTimeout(timer)
      reject(err)
    }
    this.#pending.clear()
  }

  #request(method, params, timeoutMs) {
    if (this.#closed) return Promise.reject(new Error(`MCP server '${this.name}' is closed`))

    const id = this.#nextId++
    const message = { jsonrpc: '2.0', id, method, params }

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#pending.delete(id)
        reject(new Error(`MCP server '${this.name}' timed out after ${timeoutMs}ms on ${method}`))
      }, timeoutMs)

      this.#pending.set(id, { resolve, reject, timer })

      Promise.resolve(this.#transport.send(message)).catch((err) => {
        this.#pending.delete(id)
        clearTimeout(timer)
        reject(err)
      })
    })
  }

  #notify(method, params) {
    return Promise.resolve(this.#transport.send({ jsonrpc: '2.0', method, params })).catch(() => {
      // 通知失败不影响主流程
    })
  }

  /** 建立连接并完成 initialize 握手。 */
  async connect() {
    this.#transport =
      this.config.transport === 'stdio'
        ? new StdioTransport(this.config)
        : new HttpTransport(this.config)

    await this.#transport.start({
      onMessage: (m) => this.#handleMessage(m),
      onClose: (err) => {
        this.#closed = true
        this.#failAll(err ?? new Error(`MCP server '${this.name}' closed`))
      },
    })

    const result = await this.#request(
      'initialize',
      {
        protocolVersion: PROTOCOL_VERSION,
        capabilities: {},
        clientInfo: { name: CLIENT_NAME, version: CLIENT_VERSION },
      },
      this.config.startupTimeoutMs
    )

    this.serverInfo = result?.serverInfo ?? null
    this.instructions = typeof result?.instructions === 'string' ? result.instructions : ''

    await this.#notify('notifications/initialized', {})
    return this
  }

  /** 拉取全部工具，自动翻页。 */
  async listTools() {
    const collected = []
    let cursor
    // 翻页上限兜底，防止服务器给出环形游标
    for (let page = 0; page < 50; page++) {
      const result = await this.#request(
        'tools/list',
        cursor ? { cursor } : {},
        this.config.startupTimeoutMs
      )
      for (const tool of result?.tools ?? []) collected.push(tool)
      cursor = result?.nextCursor
      if (!cursor) break
    }

    const disabled = new Set(this.config.disabledTools ?? [])
    this.tools = collected
      .filter((t) => t?.name && !disabled.has(t.name))
      .filter((t) => isValidToolName(t.name))
      .map((t) => ({
        name: t.name,
        description: t.description ?? '',
        inputSchema: normalizeInputSchema(t.inputSchema),
        // readOnlyHint 是服务器的自我声明，只能当提示不能当保证
        readOnlyHint: t.annotations?.readOnlyHint === true,
        title: t.annotations?.title ?? t.title ?? '',
      }))

    return this.tools
  }

  /** 调用一个工具。 */
  async callTool(toolName, args, timeoutMs) {
    const result = await this.#request(
      'tools/call',
      { name: toolName, arguments: args ?? {} },
      timeoutMs ?? this.config.toolTimeoutMs ?? DEFAULT_TOOL_TIMEOUT_MS
    )
    return result
  }

  close() {
    this.#closed = true
    this.#failAll(new Error(`MCP server '${this.name}' closed`))
    this.#transport?.close()
    this.#transport = null
  }
}

/** 把 MCP 的 content 数组拍平成给模型看的文本。 */
export function renderToolResult(result) {
  if (result == null) return '(no result)'

  const parts = []
  for (const item of result.content ?? []) {
    if (item?.type === 'text') parts.push(item.text ?? '')
    else if (item?.type === 'resource') {
      const uri = item.resource?.uri ?? ''
      const text = item.resource?.text
      parts.push(text ? `[resource ${uri}]\n${text}` : `[resource ${uri}]`)
    } else if (item?.type === 'image') {
      parts.push(`[image content of type ${item.mimeType ?? 'unknown'} returned by the tool]`)
    } else if (item != null) {
      parts.push(JSON.stringify(item))
    }
  }

  // 有些服务器只回 structuredContent，不回 content
  if (!parts.length && result.structuredContent != null) {
    parts.push(JSON.stringify(result.structuredContent, null, 2))
  }

  const text = parts.join('\n').trim()
  return text || '(the tool returned no content)'
}
