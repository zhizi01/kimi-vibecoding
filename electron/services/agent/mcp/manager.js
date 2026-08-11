// MCP 服务器管理：连接、发现工具、投影成本地 Tool 对象。
//
// 工具名用 `server__tool`（双下划线）限定，必须恰好有一个 `__` 边界 —— 三个下划线
// 会产生两个重叠边界，无法反解回服务器名，这类工具直接跳过。
//
// 连接是**按工作区缓存**的：MCP 服务器启动往往要几秒（npx 拉包更久），每个回合
// 重连一次不可接受。同一工作区的连接跨回合复用，配置变了才重建。

import { McpClient, renderToolResult } from './client.js'
import { loadMcpConfig, MAX_MCP_OUTPUT_BYTES } from './config.js'
import { truncateMiddle } from '../tools/truncate.js'

export const MCP_TOOL_NAME_DELIMITER = '__'

/** 平铺进工具列表的 MCP 工具数量上限，防止上下文被工具描述吃光。 */
export const MAX_EXPOSED_MCP_TOOLS = 60

/**
 * 恰好一个 `__` 边界才是合法的限定名。
 *
 * 必须按**重叠窗口**数边界，不能用 split：`a___b` 用 split 会得到两段看似合法，
 * 但它在位置 1 和 2 都有 `__`，反解不回唯一的 server/tool 组合。
 */
export function parseQualifiedName(qualified) {
  const s = String(qualified ?? '')
  const boundaries = []
  for (let i = 0; i + 1 < s.length; i++) {
    if (s[i] === '_' && s[i + 1] === '_') boundaries.push(i)
  }
  if (boundaries.length !== 1) return null

  const at = boundaries[0]
  const server = s.slice(0, at)
  const tool = s.slice(at + 2)
  if (!server || !tool) return null
  return { server, tool }
}

export function qualifyToolName(server, tool) {
  return `${server}${MCP_TOOL_NAME_DELIMITER}${tool}`
}

/** 把一个 MCP 工具投影成本地 Tool 契约。 */
function projectTool(client, mcpTool) {
  const qualified = qualifyToolName(client.name, mcpTool.name)

  return {
    name: qualified,
    kind: 'mcp',
    // 服务器自称只读才算只读；默认按有副作用处理，宁可多问一次
    readOnly: mcpTool.readOnlyHint,
    isMcp: true,
    serverName: client.name,
    description: mcpTool.description
      ? `[${client.name}] ${mcpTool.description}`
      : `[${client.name}] Tool \`${mcpTool.name}\` provided by the ${client.name} MCP server.`,
    parameters: mcpTool.inputSchema,

    title: () => mcpTool.title || `${client.name}: ${mcpTool.name}`,

    async execute(input) {
      let result
      try {
        result = await client.callTool(mcpTool.name, input)
      } catch (err) {
        return `Error: ${err.message}`
      }

      const text = renderToolResult(result)
      const { text: capped, truncated } = truncateMiddle(
        text,
        MAX_MCP_OUTPUT_BYTES,
        'Narrow the tool arguments to get a smaller result.'
      )

      // isError 是协议层的工具级错误，照常返回给模型让它自己应对
      if (result?.isError) return `Error from ${qualified}:\n${capped}`
      return { content: capped, detail: { server: client.name, tool: mcpTool.name, truncated } }
    },
  }
}

export class McpManager {
  #clients = new Map()
  #tools = []
  #errors = []
  #configKey = ''

  get errors() {
    return this.#errors
  }

  get tools() {
    return this.#tools
  }

  get serverNames() {
    return [...this.#clients.keys()]
  }

  /**
   * 按配置连接所有服务器并发现工具。配置未变时直接复用已有连接。
   * 单个服务器连接失败不影响其他服务器，也不影响会话本身。
   */
  async connect(workspaceRoot, { onEvent } = {}) {
    const { servers, errors } = await loadMcpConfig(workspaceRoot)
    const key = JSON.stringify(servers)

    if (key === this.#configKey && this.#clients.size) {
      return { tools: this.#tools, errors: this.#errors }
    }

    this.close()
    this.#configKey = key
    this.#errors = [...errors]

    if (!servers.length) return { tools: [], errors: this.#errors }

    const results = await Promise.allSettled(
      servers.map(async (config) => {
        const client = new McpClient(config)
        await client.connect()
        await client.listTools()
        return client
      })
    )

    const projected = []
    for (const [i, result] of results.entries()) {
      const serverName = servers[i].name
      if (result.status === 'rejected') {
        const message = `MCP server '${serverName}' failed to start: ${result.reason?.message ?? result.reason}`
        this.#errors.push(message)
        onEvent?.({ server: serverName, status: 'failed', error: message })
        continue
      }

      const client = result.value
      this.#clients.set(serverName, client)
      for (const tool of client.tools) projected.push(projectTool(client, tool))
      onEvent?.({ server: serverName, status: 'ready', toolCount: client.tools.length })
    }

    if (projected.length > MAX_EXPOSED_MCP_TOOLS) {
      this.#errors.push(
        `MCP servers exposed ${projected.length} tools; only the first ${MAX_EXPOSED_MCP_TOOLS} are available to the model. Trim them with "disabled_tools" in mcp.json.`
      )
    }

    this.#tools = projected.slice(0, MAX_EXPOSED_MCP_TOOLS)
    return { tools: this.#tools, errors: this.#errors }
  }

  /** 服务器自带的 instructions，拼进系统提示词。 */
  promptSection() {
    const blocks = []
    for (const client of this.#clients.values()) {
      if (client.instructions?.trim()) {
        blocks.push(`## ${client.name}\n${client.instructions.trim()}`)
      }
    }
    if (!blocks.length) return null
    return `<mcp_server_instructions>\n${blocks.join('\n\n')}\n</mcp_server_instructions>`
  }

  close() {
    for (const client of this.#clients.values()) client.close()
    this.#clients.clear()
    this.#tools = []
    this.#configKey = ''
  }
}

/** 每个工作区一个 manager，跨回合复用连接。 */
const managers = new Map()

export function managerFor(workspaceRoot) {
  if (!managers.has(workspaceRoot)) managers.set(workspaceRoot, new McpManager())
  return managers.get(workspaceRoot)
}

export function closeAllMcp() {
  for (const manager of managers.values()) manager.close()
  managers.clear()
}
