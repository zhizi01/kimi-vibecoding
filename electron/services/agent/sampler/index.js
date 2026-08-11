// 采样器：向 OpenAI 兼容端点发起流式补全，并把增量整理成一次完整响应。
//
// 工具调用在流里是按 index 分片到达的（id 和 name 通常只在第一片出现，
// arguments 是一段一段的 JSON 字符串），必须按 index 累积拼接，不能假设
// 每片都带完整字段。

import { AgentEvent, Phase } from '../events.js'
import { parseSSE } from './sse.js'
import { SamplingError, classifyError, looksLikeContextOverflow, sleep } from './retry.js'

/** 单次采样请求的总时长上限。超过基本可以断定是卡住而不是在思考。 */
export const REQUEST_TIMEOUT_MS = 600000

/**
 * 流空闲上限。连接建起来但迟迟不发数据是最难查的一类故障：TCP 层没断，
 * fetch 不会报错，回合就永久挂在那里。所以必须有独立于总时长的停顿检测。
 */
export const STREAM_IDLE_TIMEOUT_MS = 120000

export class Sampler {
  #config

  /**
   * @param {{ apiBaseUrl:string, apiKey:string, model:string, temperature?:number,
   *           maxRetries?:number, requestTimeoutMs?:number }} config
   */
  constructor(config) {
    this.#config = config
  }

  get model() {
    return this.#config.model
  }

  #url() {
    return `${(this.#config.apiBaseUrl || '').replace(/\/+$/, '')}/chat/completions`
  }

  /**
   * 发一次请求并收齐整个响应（含重试）。
   *
   * @param {{ messages:object[], tools?:object[] }} request
   * @param {{ signal:AbortSignal, emit:Function }} opts
   * @returns {Promise<{ text:string, reasoning:string, toolCalls:object[],
   *                     usage:object, stopReason:string }>}
   */
  async submitAndCollect(request, { signal, emit }) {
    const maxRetries = this.#config.maxRetries ?? 6

    for (let attempt = 0; ; attempt++) {
      try {
        return await this.#streamOnce(request, { signal, emit })
      } catch (err) {
        if (signal.aborted) throw err

        const decision = classifyError(err, attempt, maxRetries)
        if (decision.kind === 'compact') throw Object.assign(err, { needsCompaction: true })
        if (decision.kind === 'fatal') throw err

        emit(AgentEvent.RETRYING, {
          attempt: attempt + 1,
          maxRetries,
          reason: err.message,
          delayMs: decision.delayMs,
        })
        await sleep(decision.delayMs)
      }
    }
  }

  async #streamOnce(request, { signal, emit }) {
    const { apiKey, model, temperature } = this.#config

    const body = {
      model,
      messages: request.messages,
      stream: true,
      stream_options: { include_usage: true },
    }
    if (request.tools?.length) {
      body.tools = request.tools
      body.tool_choice = 'auto'
      body.parallel_tool_calls = true
    }
    if (temperature != null) body.temperature = temperature

    emit(AgentEvent.PHASE_CHANGED, { phase: Phase.WAITING_FOR_MODEL })

    // 停顿看门狗：每收到一个数据块就重新计时，静默超过阈值就主动断开。
    // 用独立的 controller，好在事后分辨"用户取消"和"服务端卡住"——前者要停，
    // 后者要重试。
    const stallController = new AbortController()
    let stalled = false
    let stallTimer = null

    const armStall = () => {
      clearTimeout(stallTimer)
      stallTimer = setTimeout(() => {
        stalled = true
        stallController.abort()
      }, STREAM_IDLE_TIMEOUT_MS)
    }
    const disarmStall = () => clearTimeout(stallTimer)

    const combined = AbortSignal.any([
      signal,
      stallController.signal,
      AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    ])

    /** 把底层 abort 翻译成调用方能正确处理的错误。 */
    const translateAbort = (err) => {
      if (signal.aborted) return err
      if (stalled) {
        return new SamplingError(
          `模型 ${STREAM_IDLE_TIMEOUT_MS / 1000}s 未返回任何数据，已断开重试`,
          { code: 'ETIMEDOUT' }
        )
      }
      return new SamplingError(`请求超过 ${REQUEST_TIMEOUT_MS / 1000}s 未完成`, { code: 'ETIMEDOUT' })
    }

    armStall()

    let res
    try {
      res = await fetch(this.#url(), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify(body),
        signal: combined,
      })
    } catch (err) {
      disarmStall()
      if (err.name === 'AbortError' || err.name === 'TimeoutError') throw translateAbort(err)
      throw new SamplingError(`请求失败：${err.message}`, { code: err.code, cause: err.cause })
    }

    if (!res.ok) {
      const text = await res.text().catch(() => '')
      const retryAfter = Number(res.headers.get('retry-after'))
      throw new SamplingError(`API 返回 HTTP ${res.status}${text ? `：${text.slice(0, 300)}` : ''}`, {
        statusCode: res.status,
        retryAfterSecs: Number.isFinite(retryAfter) ? retryAfter : null,
        isContextOverflow: res.status === 400 && looksLikeContextOverflow(text),
      })
    }
    if (!res.body) throw new SamplingError('API 未返回响应流')

    let text = ''
    let reasoning = ''
    let usage = null
    let stopReason = 'stop'
    let sawText = false
    let sawReasoning = false

    /** index → { id, name, arguments } */
    const toolCallsByIndex = new Map()

    try {
      for await (const chunk of parseSSE(res.body)) {
        if (signal.aborted) break
        armStall()

        if (chunk.usage) usage = chunk.usage

        const choice = chunk.choices?.[0]
        if (!choice) continue
        if (choice.finish_reason) stopReason = choice.finish_reason

        const delta = choice.delta
        if (!delta) continue

        // 不同网关的思考字段命名不一致，两种都收
        const reasoningDelta = delta.reasoning_content ?? delta.reasoning
        if (reasoningDelta) {
          if (!sawReasoning) {
            sawReasoning = true
            emit(AgentEvent.PHASE_CHANGED, { phase: Phase.STREAMING_REASONING })
          }
          reasoning += reasoningDelta
          emit(AgentEvent.REASONING_DELTA, { delta: reasoningDelta })
        }

        if (delta.content) {
          if (!sawText) {
            sawText = true
            emit(AgentEvent.PHASE_CHANGED, { phase: Phase.STREAMING_TEXT })
          }
          text += delta.content
          emit(AgentEvent.TEXT_DELTA, { delta: delta.content })
        }

        for (const tc of delta.tool_calls ?? []) {
          const index = tc.index ?? 0
          const entry = toolCallsByIndex.get(index) ?? { id: '', name: '', arguments: '' }
          if (tc.id) entry.id = tc.id
          if (tc.function?.name) entry.name = tc.function.name
          if (tc.function?.arguments) entry.arguments += tc.function.arguments
          toolCallsByIndex.set(index, entry)
        }
      }
    } catch (err) {
      if (err.name === 'AbortError' || err.name === 'TimeoutError') throw translateAbort(err)
      throw new SamplingError(`响应流中断：${err.message}`, { code: err.code ?? 'ECONNRESET' })
    } finally {
      disarmStall()
    }

    const toolCalls = [...toolCallsByIndex.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([index, entry]) => ({
        id: entry.id || `call_${Date.now()}_${index}`,
        name: entry.name,
        arguments: entry.arguments,
      }))
      .filter((tc) => tc.name)

    return {
      text,
      reasoning,
      toolCalls,
      stopReason,
      usage: {
        promptTokens: usage?.prompt_tokens ?? 0,
        completionTokens: usage?.completion_tokens ?? 0,
        totalTokens: usage?.total_tokens ?? 0,
        cachedPromptTokens: usage?.prompt_tokens_details?.cached_tokens ?? 0,
      },
    }
  }

  /** 非流式的一次性补全，压缩摘要用它（不需要给用户看增量）。 */
  async complete(messages, { signal, maxTokens, timeoutMs = REQUEST_TIMEOUT_MS } = {}) {
    const body = { model: this.#config.model, messages, stream: false }
    if (maxTokens) body.max_tokens = maxTokens

    // 压缩是回合中途的阻塞步骤，卡住的话整个会话就停了，必须有独立超时
    const combined = signal
      ? AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)])
      : AbortSignal.timeout(timeoutMs)

    let res
    try {
      res = await fetch(this.#url(), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.#config.apiKey}`,
        },
        body: JSON.stringify(body),
        signal: combined,
      })
    } catch (err) {
      if (signal?.aborted) throw err
      if (err.name === 'AbortError' || err.name === 'TimeoutError') {
        throw new SamplingError(`压缩请求超过 ${timeoutMs / 1000}s 未完成`, { code: 'ETIMEDOUT' })
      }
      throw new SamplingError(`压缩请求失败：${err.message}`, { code: err.code })
    }

    if (!res.ok) {
      const text = await res.text().catch(() => '')
      throw new SamplingError(`API 返回 HTTP ${res.status}${text ? `：${text.slice(0, 200)}` : ''}`, {
        statusCode: res.status,
      })
    }

    const payload = await res.json()
    return {
      text: payload.choices?.[0]?.message?.content ?? '',
      usage: payload.usage ?? {},
    }
  }
}
