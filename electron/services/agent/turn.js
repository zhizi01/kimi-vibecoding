// Agentic loop：一个用户回合的完整控制流。
//
// 循环体的步骤顺序是有讲究的，来自 grok-build 的实现：
//
//   停滞检查 → 打断注入 → 压缩检查 → 采样 → 落库 → 无工具则收工
//              → 有工具则执行 → 溢出预检 → 下一轮
//
// 压缩必须在采样**之前**（采样后才发现超了就已经浪费一次请求了），溢出预检必须
// 在工具结果写回**之后**（工具结果才是最容易撑爆窗口的东西）。

import { AgentEvent, Phase } from './events.js'
import { Item } from './conversation.js'
import { executeToolCalls } from './tools/executor.js'
import { IdenticalToolCallRun, signatureOf } from './stationarity.js'

/** 单回合内最多允许的工具轮次，兜底防失控。 */
export const DEFAULT_MAX_TOOL_TURNS = 100

/**
 * @typedef {{ kind:'completed', text:string, toolsCalled:string[] }
 *        | { kind:'cancelled', category:string }
 *        | { kind:'denied', toolName:string }
 *        | { kind:'max_turns_reached', limit:number }
 *        | { kind:'stationarity_ended', toolName:string, runLength:number }} TurnOutcome
 */

/**
 * 执行一个完整回合，内部循环直到模型不再返回工具调用。
 * @returns {Promise<TurnOutcome>}
 */
export async function runTurn(ctx) {
  const { chatState, sampler, tools, emit, signal, interjections } = ctx
  const maxToolTurns = ctx.maxToolTurns ?? DEFAULT_MAX_TOOL_TURNS

  const stationarity = new IdenticalToolCallRun()
  const toolsCalled = []
  let toolTurnCount = 0
  let lastText = ''

  for (;;) {
    if (signal.aborted) return { kind: 'cancelled', category: 'user_abort' }

    // 1) 停滞保护：先看要不要硬停，再看要不要提醒
    if (stationarity.shouldHardStop()) {
      chatState.push(
        Item.assistant(
          `我检测到自己在重复调用 \`${stationarity.toolName}\`（相同参数 ${stationarity.runLength} 次）却没有进展，已停止。请告诉我换个什么思路，或者补充我缺少的信息。`
        )
      )
      return {
        kind: 'stationarity_ended',
        toolName: stationarity.toolName,
        runLength: stationarity.runLength,
      }
    }
    if (stationarity.takeNudge()) chatState.pushSystemReminder(stationarity.nudgeText())

    // 2) 注入点：先处理用户插话，再决定要不要压缩
    drainInterjections(interjections, chatState, emit)

    if (chatState.needsCompaction()) {
      await chatState.compact({ sampler, signal, emit })
    }

    // 3) 采样
    let response
    try {
      response = await sampler.submitAndCollect(chatState.buildRequest({ tools: tools.specs() }), {
        signal,
        emit,
      })
    } catch (err) {
      if (signal.aborted) return { kind: 'cancelled', category: 'user_abort' }

      // 服务端说超窗了：压一次再重试，只给一次机会
      if (err?.needsCompaction) {
        const ok = await chatState.compact({ sampler, signal, emit })
        if (ok) continue
      }
      throw err
    }

    // 4) 响应落库
    chatState.recordUsage(response.usage, emit)

    const assistantItem = Item.assistant(response.text, response.toolCalls)
    assistantItem.time = Date.now()
    if (response.reasoning) assistantItem.reasoning = response.reasoning
    assistantItem.tokens = response.usage?.completionTokens ?? 0
    chatState.push(assistantItem)

    emit(AgentEvent.MESSAGE_COMMITTED, {
      content: response.text,
      reasoning: response.reasoning,
      toolCalls: response.toolCalls.map((tc) => ({ id: tc.id, name: tc.name })),
    })

    if (response.text) lastText = response.text

    // 5) 没有工具调用 = 模型认为说完了
    if (!response.toolCalls.length) {
      if (drainInterjections(interjections, chatState, emit)) continue
      return { kind: 'completed', text: lastText, toolsCalled }
    }

    // 6) 停滞签名 + 执行工具
    const allReadOnly = response.toolCalls.every((tc) => tools.isReadOnly(tc.name))
    stationarity.observe(
      signatureOf(response.toolCalls),
      response.toolCalls[0].name,
      allReadOnly && !response.text
    )
    toolsCalled.push(...response.toolCalls.map((tc) => tc.name))

    emit(AgentEvent.PHASE_CHANGED, { phase: Phase.TOOL_EXECUTION })
    const result = await executeToolCalls(response.toolCalls, ctx)

    if (result.kind === 'cancelled') return { kind: 'cancelled', category: 'user_abort' }
    if (result.kind === 'denied') {
      // 被拒绝后还让模型回一句话解释，用户体验比直接静默中断好
      toolTurnCount++
      continue
    }

    // 7) 硬上限 + 溢出预检
    toolTurnCount++
    if (toolTurnCount >= maxToolTurns) {
      chatState.pushSystemReminder(
        `You have reached the maximum of ${maxToolTurns} tool rounds for this request. Stop calling tools and summarize what you accomplished and what remains.`
      )
      return { kind: 'max_turns_reached', limit: maxToolTurns }
    }

    if (chatState.overflows()) {
      await chatState.compact({ sampler, signal, emit })
    }
  }
}

/** 把用户在回合中途输入的内容合并进历史。返回是否真的注入了内容。 */
function drainInterjections(interjections, chatState, emit) {
  if (!interjections?.length) return false
  const pending = interjections.splice(0, interjections.length)
  for (const text of pending) {
    chatState.push(Item.user(text))
    emit(AgentEvent.USER_MESSAGE, { text })
  }
  return true
}
