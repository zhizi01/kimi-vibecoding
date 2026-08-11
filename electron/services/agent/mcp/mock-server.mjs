// 测试用的最小 MCP stdio 服务器。仅供 smoke-test 驱动真实的握手 / 发现 / 调用链路。
// 手写而不是引 SDK，是为了让测试不依赖网络安装，且能刻意复现真实服务器的怪癖
// （分页游标、空 inputSchema、isError 结果）。

let buffer = ''

process.stdin.on('data', (chunk) => {
  buffer += chunk.toString('utf8')
  let index
  while ((index = buffer.indexOf('\n')) !== -1) {
    const line = buffer.slice(0, index).trim()
    buffer = buffer.slice(index + 1)
    if (line) handle(JSON.parse(line))
  }
})

const send = (message) => process.stdout.write(`${JSON.stringify(message)}\n`)
const reply = (id, result) => send({ jsonrpc: '2.0', id, result })

function handle(message) {
  const { id, method, params } = message

  if (method === 'initialize') {
    reply(id, {
      protocolVersion: '2025-06-18',
      capabilities: { tools: {} },
      serverInfo: { name: 'mock', version: '1.0.0' },
      instructions: 'Mock server for tests.',
    })
    return
  }

  if (method === 'notifications/initialized') return

  if (method === 'tools/list') {
    // 分两页返回，逼客户端走翻页逻辑
    if (!params?.cursor) {
      reply(id, {
        tools: [
          {
            name: 'echo',
            description: 'Echo the input back.',
            inputSchema: {
              type: 'object',
              properties: { text: { type: 'string' } },
              required: ['text'],
            },
            annotations: { readOnlyHint: true },
          },
          // 故意给空 schema，验证客户端会补 type/properties
          { name: 'ping', description: 'Ping.', inputSchema: {} },
        ],
        nextCursor: 'page2',
      })
      return
    }
    reply(id, {
      tools: [
        { name: 'boom', description: 'Always fails.', inputSchema: {} },
        // 非法工具名，必须被客户端过滤掉
        { name: '9bad name', description: 'Invalid.', inputSchema: {} },
      ],
    })
    return
  }

  if (method === 'tools/call') {
    const { name, arguments: args } = params ?? {}
    if (name === 'echo') {
      reply(id, { content: [{ type: 'text', text: `echo: ${args?.text ?? ''}` }] })
    } else if (name === 'ping') {
      reply(id, { content: [{ type: 'text', text: 'pong' }] })
    } else if (name === 'boom') {
      reply(id, { content: [{ type: 'text', text: 'it broke' }], isError: true })
    } else if (name === 'slow') {
      // 不回复，用于测超时
    } else {
      send({ jsonrpc: '2.0', id, error: { code: -32601, message: `no tool ${name}` } })
    }
    return
  }

  send({ jsonrpc: '2.0', id, error: { code: -32601, message: `unknown method ${method}` } })
}
