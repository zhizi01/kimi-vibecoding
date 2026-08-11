// 会话状态：持有条目历史、组装请求、核算 token 预算、触发压缩。
//
// 所有对历史的修改都必须经过这里，不允许外部直接改数组 —— 这样"什么时候该压缩"
// 只有一个判断点，不会出现某条路径漏判的情况。

import { AgentEvent, Phase } from './events.js'
import { Item, SyntheticReason, toApiMessages, toDisplayMessages } from './conversation.js'
import { compactHistory } from './compaction.js'
import {
  estimateItems,
  exceedsThreshold,
  usagePercentage,
  DEFAULT_AUTO_COMPACT_THRESHOLD_PERCENT,
} from './tokens.js'

/** 压缩失败后的抑制状态，避免在同一个坏状态上反复烧钱。 */
const SUPPRESS_NONE = 0
const SUPPRESS_TURN = 1
const SUPPRESS_STICKY = 2

export class ChatState {
  #items = []
  #contextWindow
  #thresholdPercent
  #suppress = SUPPRESS_NONE
  #lastUsage = null
  #turnUsage = { promptTokens: 0, completionTokens: 0, totalTokens: 0 }
  #markFresh = false

  /**
   * @param {object} opts
   * @param {string} opts.systemPrompt
   * @param {number} opts.contextWindow
   * @param {number} [opts.thresholdPercent]
   */
  constructor({ systemPrompt, contextWindow, thresholdPercent }) {
    this.#contextWindow = contextWindow || 128000
    this.#thresholdPercent = thresholdPercent || DEFAULT_AUTO_COMPACT_THRESHOLD_PERCENT
    this.#items.push(Item.system(systemPrompt))
  }

  get items() {
    return this.#items
  }

  get contextWindow() {
    return this.#contextWindow
  }

  /**
   * 标记"从现在起新增的条目属于本回合"。落盘时只写这部分，避免把恢复出来的
   * 历史重复写一遍。压缩会重建数组，但保留的条目是同一批对象引用，标记不丢。
   */
  beginTurn() {
    this.#markFresh = true
  }

  push(item) {
    if (this.#markFresh) item.fresh = true
    this.#items.push(item)
    return item
  }

  pushAll(items) {
    for (const item of items) this.#items.push(item)
  }

  /** 项目指令只放置一次，之后永不移动，以保持请求前缀稳定。 */
  pushProjectInstructions(body) {
    if (!body) return
    if (this.#items.some((it) => it.syntheticReason === SyntheticReason.PROJECT_INSTRUCTIONS)) return
    this.#items.push(Item.systemReminder(body, SyntheticReason.PROJECT_INSTRUCTIONS))
  }

  pushSystemReminder(body, reason) {
    this.#items.push(Item.systemReminder(body, reason))
  }

  /** 从已落盘的会话消息恢复历史。 */
  restore(messages) {
    for (const m of messages ?? []) {
      if (m.role === 'user') {
        this.#items.push({ ...Item.user(m.content ?? ''), time: m.time })
      } else if (m.role === 'assistant') {
        // 历史里的工具调用不回放：对应的 tool_result 不一定还在，回放会造成
        // "有 tool_call 没有结果"的非法请求。文字内容足以承载上下文。
        //
        // 因此只调工具、没说话的那些回合会剩下一个空壳，必须整条丢掉 ——
        // 留着就会发出既无 content 又无 tool_calls 的 assistant 消息，
        // 接口直接 400（"message at position N with role 'assistant'
        // must not be empty"）。丢掉不影响连贯性：模型需要那些文件内容时
        // 会自己重新读。
        const content = m.content ?? ''
        if (!content.trim()) continue

        const item = Item.assistant(content, [])
        item.time = m.time
        if (m.reasoning) item.reasoning = m.reasoning
        this.#items.push(item)
      }
    }
  }

  buildRequest({ tools }) {
    return { messages: toApiMessages(this.#items), tools }
  }

  displayMessages() {
    return toDisplayMessages(this.#items)
  }

  /** 只返回本回合新增的可展示消息，用于增量落盘。 */
  newDisplayMessages() {
    return toDisplayMessages(this.#items.filter((it) => it.fresh))
  }

  /** 上下文里估算已用的 token。有真实 usage 时以它为准，更接近服务端口径。 */
  estimatedTokens() {
    const estimated = estimateItems(this.#items)
    if (!this.#lastUsage?.promptTokens) return estimated
    // 上次请求的 prompt_tokens 是精确值，加上此后新增条目的估算
    return Math.max(estimated, this.#lastUsage.promptTokens + this.#lastUsage.completionTokens)
  }

  recordUsage(usage, emit) {
    if (!usage) return
    this.#lastUsage = usage
    this.#turnUsage.promptTokens += usage.promptTokens ?? 0
    this.#turnUsage.completionTokens += usage.completionTokens ?? 0
    this.#turnUsage.totalTokens += usage.totalTokens ?? 0

    const used = this.estimatedTokens()
    emit?.(AgentEvent.USAGE_UPDATED, {
      ...usage,
      contextUsed: used,
      contextWindow: this.#contextWindow,
      percentage: usagePercentage(used, this.#contextWindow),
    })
  }

  turnUsage() {
    return { ...this.#turnUsage }
  }

  resetTurnUsage() {
    this.#turnUsage = { promptTokens: 0, completionTokens: 0, totalTokens: 0 }
    this.#suppress = this.#suppress === SUPPRESS_STICKY ? SUPPRESS_STICKY : SUPPRESS_NONE
  }

  /** 是否已越过自动压缩阈值。 */
  needsCompaction() {
    if (this.#suppress !== SUPPRESS_NONE) return false
    return exceedsThreshold(this.estimatedTokens(), this.#contextWindow, this.#thresholdPercent)
  }

  /** 硬溢出预检：工具结果写回后调用，超过整个窗口就必须立刻压。 */
  overflows() {
    return this.estimatedTokens() > this.#contextWindow
  }

  /**
   * 执行压缩。失败不抛出 —— 压缩失败不该让用户的回合整个挂掉，
   * 而是抑制后续尝试并继续跑，让模型自己面对可能的截断。
   */
  async compact({ sampler, signal, emit, userContext = '' }) {
    const before = this.estimatedTokens()
    emit?.(AgentEvent.COMPACT_STARTED, {
      tokensUsed: before,
      contextWindow: this.#contextWindow,
      percentage: usagePercentage(before, this.#contextWindow),
    })
    emit?.(AgentEvent.PHASE_CHANGED, { phase: Phase.COMPACTING })

    try {
      const { items } = await compactHistory({
        items: this.#items,
        sampler,
        signal,
        userContext,
      })
      this.#items = items
      this.#lastUsage = null

      const after = this.estimatedTokens()
      emit?.(AgentEvent.COMPACT_COMPLETED, { before, after, saved: before - after })
      return true
    } catch (err) {
      // 尺寸/schema 类失败重试也修不好，用 sticky 抑制；其余只抑制本回合
      this.#suppress = err?.statusCode === 400 ? SUPPRESS_STICKY : SUPPRESS_TURN
      emit?.(AgentEvent.COMPACT_FAILED, { error: err?.message ?? String(err) })
      return false
    }
  }
}
