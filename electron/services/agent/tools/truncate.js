// 工具输出截断。
//
// 单条工具结果失控就能吃掉整个上下文窗口，所以每个工具都必须在返回前过一遍
// 这里。策略与 grok-build 对齐：超长时保留首尾、丢中间，并明确告诉模型被截了
// 多少 —— 模型知道信息不全，才会去用更窄的查询重试。

/** 单行超过这个长度就截断，避免 minified 文件把窗口撑爆。 */
export const DEFAULT_MAX_CHARS_PER_LINE = 1000

/** 命令输出的默认字节上限。 */
export const DEFAULT_MAX_OUTPUT_BYTES = 30000

export function truncateLine(line, maxChars = DEFAULT_MAX_CHARS_PER_LINE) {
  if (line.length <= maxChars) return line
  return `${line.slice(0, maxChars)} [... truncated (${line.length} chars total)]`
}

/**
 * 首尾保留式截断。中间挖掉并注明丢了多少。
 * @returns {{ text:string, truncated:boolean, totalBytes:number }}
 */
export function truncateMiddle(text, maxBytes = DEFAULT_MAX_OUTPUT_BYTES, hint = '') {
  const totalBytes = Buffer.byteLength(text, 'utf8')
  if (totalBytes <= maxBytes) return { text, truncated: false, totalBytes }

  const keep = Math.floor(maxBytes / 2)
  const head = text.slice(0, keep)
  const tail = text.slice(text.length - keep)
  const marker = `\n\n... (output truncated — ${totalBytes} bytes total${hint ? `. ${hint}` : ''}) ...\n\n`
  return { text: head + marker + tail, truncated: true, totalBytes }
}
