// 采样错误分类与退避。
//
// 分类顺序即语义，不能随便调换：鉴权错误要立刻交给用户处理（重试没意义），
// 上下文溢出要交给压缩逻辑而不是重试，限流有独立的更保守的次数上限。

export const DEFAULT_MAX_RETRIES = 6
export const RATE_LIMIT_RETRY_THRESHOLD = 3
export const MAX_RETRY_BACKOFF_MS = 30000

/** 2s、4s、8s… 上限 30s，带 ±20% 抖动避免多客户端共振。 */
export function retryBackoffWithJitter(retryCount) {
  const base = Math.min(2000 * 2 ** Math.max(0, retryCount - 1), MAX_RETRY_BACKOFF_MS)
  const range = base / 5
  return Math.round(base - range + Math.random() * range * 2)
}

export class SamplingError extends Error {
  constructor(message, info = {}) {
    super(message)
    this.name = 'SamplingError'
    Object.assign(this, info)
  }
}

/** 429 与除 525/526 外的 5xx 都值得重试；源站证书错误不会自愈。 */
function isRetryableStatus(status) {
  if (status === 429) return true
  if (status === 525 || status === 526) return false
  return status >= 500 && status < 600
}

const RETRYABLE_CODES = new Set([
  'ECONNRESET',
  'ECONNREFUSED',
  'ETIMEDOUT',
  'EPIPE',
  'EAI_AGAIN',
  'ENOTFOUND',
  'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_SOCKET',
])

/**
 * @returns {{kind:'retry',delayMs:number} | {kind:'compact'} | {kind:'fatal'}}
 */
export function classifyError(err, retryCount, maxRetries = DEFAULT_MAX_RETRIES) {
  const status = err?.statusCode

  if (status === 401 || status === 403) return { kind: 'fatal' }
  if (err?.isContextOverflow) return { kind: 'compact' }
  if (err?.name === 'AbortError') return { kind: 'fatal' }
  if (maxRetries === 0) return { kind: 'fatal' }

  if (status === 429) {
    const next = retryCount + 1
    if (next >= Math.min(maxRetries, RATE_LIMIT_RETRY_THRESHOLD)) return { kind: 'fatal' }
    const delayMs = err.retryAfterSecs != null ? err.retryAfterSecs * 1000 : retryBackoffWithJitter(next)
    return { kind: 'retry', delayMs }
  }

  const retryable =
    (status != null && isRetryableStatus(status)) ||
    RETRYABLE_CODES.has(err?.code) ||
    RETRYABLE_CODES.has(err?.cause?.code)

  if (retryable) {
    const next = retryCount + 1
    if (next >= maxRetries) return { kind: 'fatal' }
    return { kind: 'retry', delayMs: retryBackoffWithJitter(next) }
  }

  return { kind: 'fatal' }
}

/** 从错误正文里嗅探"上下文超长"。各家网关措辞不一，只能靠关键词。 */
export function looksLikeContextOverflow(body) {
  if (!body) return false
  const text = String(body).toLowerCase()
  return (
    text.includes('context length') ||
    text.includes('context_length_exceeded') ||
    text.includes('maximum context') ||
    text.includes('too many tokens') ||
    text.includes('reduce the length of the messages')
  )
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
