// Token 估算与上下文预算核算。
//
// 口径对齐 grok-build 的 xai-token-estimation：按 UTF-8 字节数 / 4 估算。
// 对 CJK 而言一个字符 3 字节 ≈ 0.75 token，与真实分词器接近；纯 ASCII 则是
// 经典的 4 字符 1 token。图片按固定 765 token 计（视觉编码器的典型开销）。

export const BYTES_PER_TOKEN = 4
export const IMAGE_TOKEN_ESTIMATE = 765

/** 默认自动压缩阈值（百分比）。grok-build 的 DEFAULT_AUTO_COMPACT_THRESHOLD_PERCENT。 */
export const DEFAULT_AUTO_COMPACT_THRESHOLD_PERCENT = 85

/** 为模型输出预留的窗口尾部空间，避免"刚好塞满导致无处生成"。 */
export const OUTPUT_RESERVE_TOKENS = 32768

export function estimateTokens(text) {
  if (!text) return 0
  return Math.ceil(Buffer.byteLength(String(text), 'utf8') / BYTES_PER_TOKEN)
}

/** 估算单条 ContentPart 数组的 token 量。 */
export function estimateParts(parts) {
  if (!Array.isArray(parts)) return estimateTokens(parts)
  let total = 0
  for (const p of parts) {
    if (p?.type === 'image') total += IMAGE_TOKEN_ESTIMATE
    else total += estimateTokens(p?.text ?? '')
  }
  return total
}

/** 估算一条会话条目的 token 量（含工具调用参数与结果）。 */
export function estimateItem(item) {
  if (!item) return 0
  switch (item.type) {
    case 'system':
      return estimateTokens(item.content)
    case 'user':
      return estimateParts(item.content)
    case 'assistant': {
      let n = estimateTokens(item.content)
      for (const tc of item.toolCalls ?? []) {
        n += estimateTokens(tc.name) + estimateTokens(tc.arguments)
      }
      return n
    }
    case 'tool_result':
      return estimateTokens(item.content) + estimateParts(item.images ?? [])
    default:
      return 0
  }
}

export function estimateItems(items) {
  let total = 0
  for (const item of items ?? []) total += estimateItem(item)
  return total
}

/**
 * 是否越过压缩阈值。整数算术 + `>=` 语义，与 grok-build 的
 * `exceeds_threshold` 完全一致（cw=1000/pct=85 时 850 就触发）。
 */
export function exceedsThreshold(used, contextWindow, thresholdPercent) {
  if (!contextWindow) return false
  return used * 100 >= contextWindow * thresholdPercent
}

export function usagePercentage(used, contextWindow) {
  if (!contextWindow) return 0
  return Math.min(100, Math.round((used / contextWindow) * 100))
}
