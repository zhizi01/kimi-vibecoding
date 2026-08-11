// SSE 解析。
//
// 三个必须处理的坑（照抄 grok 的踩坑清单）：
//   1. chunk 边界会切断一行，甚至切断一个 UTF-8 字符 —— 用 stream 模式的 decoder
//      并保留未完成的行缓冲；
//   2. 事件之间是空行分隔，`data:` 后面可能有也可能没有空格；
//   3. `[DONE]` 之外，某些网关会插入注释行（以 `:` 开头）和心跳，要跳过。

/**
 * 把 fetch 的 body 流解析成一个个 JSON 事件对象。
 * @param {ReadableStream<Uint8Array>} body
 * @returns {AsyncGenerator<object>}
 */
export async function* parseSSE(body) {
  const reader = body.getReader()
  const decoder = new TextDecoder('utf-8')
  let buffer = ''

  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break

      buffer += decoder.decode(value, { stream: true })

      let newlineIndex
      while ((newlineIndex = buffer.indexOf('\n')) !== -1) {
        const line = buffer.slice(0, newlineIndex).replace(/\r$/, '')
        buffer = buffer.slice(newlineIndex + 1)

        if (!line || line.startsWith(':')) continue
        if (!line.startsWith('data:')) continue

        const data = line.slice(5).trim()
        if (!data || data === '[DONE]') continue

        try {
          yield JSON.parse(data)
        } catch {
          // 网关偶尔会发非 JSON 的保活帧，忽略即可
        }
      }
    }

    // 流结束时缓冲区可能还剩最后一行（没有结尾换行）
    const tail = buffer.trim()
    if (tail.startsWith('data:')) {
      const data = tail.slice(5).trim()
      if (data && data !== '[DONE]') {
        try {
          yield JSON.parse(data)
        } catch {
          // 同上
        }
      }
    }
  } finally {
    reader.releaseLock?.()
  }
}
