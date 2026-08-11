// 工具批次执行。
//
// 三条关键语义直接照搬 grok-build，任何一条改了都会出问题：
//
//   1. **准备阶段串行、执行阶段并行**。审批必须一个一个问（并发弹窗没法用），
//      但真正跑起来可以全并发。
//   2. **同一文件路径的写操作互斥**，不同路径全并行。模型经常在一轮里连改
//      同一个文件的多处，不加锁就会互相覆盖。
//   3. **工具错误是普通的 tool_result，永远不中断 turn**。让模型自己看到报错、
//      自己决定怎么修，比直接把回合打断有用得多。

import { AgentEvent } from '../events.js'
import { Item, SyntheticReason } from '../conversation.js'

/** 同路径写操作串行化。 */
class PathLocks {
  #locks = new Map()

  async withLock(key, fn) {
    if (!key) return fn()
    const prev = this.#locks.get(key) ?? Promise.resolve()
    let release
    const next = new Promise((r) => {
      release = r
    })
    this.#locks.set(
      key,
      prev.then(() => next)
    )
    await prev.catch(() => {})
    try {
      return await fn()
    } finally {
      release()
      if (this.#locks.get(key) === next) this.#locks.delete(key)
    }
  }
}

function parseArguments(raw) {
  if (!raw || !raw.trim()) return {}
  try {
    return JSON.parse(raw)
  } catch (err) {
    throw new Error(`invalid JSON arguments: ${err.message}`)
  }
}

/** 把可能泄露的绝对路径收敛成相对路径，避免报错串里带出用户目录结构。 */
function sanitize(message, workspaceRoot) {
  if (!workspaceRoot) return message
  return String(message).split(workspaceRoot).join('.')
}

/**
 * 执行一批工具调用，把结果写回 chatState。
 *
 * @returns {Promise<{ kind:'continue' } | { kind:'cancelled' } | { kind:'denied', toolName:string }>}
 */
export async function executeToolCalls(toolCalls, ctx) {
  const { chatState, tools, emit, signal, workspaceRoot, approvals } = ctx
  const locks = new PathLocks()

  // ── 准备阶段（串行）：解析参数 → 审批。一旦拒绝，后续调用补合成结果 ──
  const prepared = []
  let denied = null

  for (const call of toolCalls) {
    const tool = tools.get(call.name)

    if (!tool) {
      prepared.push({
        call,
        skip: `Error: unknown tool \`${call.name}\`. Available tools: ${tools.names().join(', ')}.`,
      })
      continue
    }

    if (denied) {
      prepared.push({ call, tool, skip: 'Skipped: an earlier tool call in this batch was rejected.' })
      continue
    }

    let input
    try {
      input = parseArguments(call.arguments)
    } catch (err) {
      prepared.push({ call, tool, skip: `Error: ${err.message}` })
      continue
    }

    if (signal.aborted) {
      prepared.push({ call, tool, skip: 'Skipped: the run was cancelled.' })
      continue
    }

    const verdict = await approvals.check({
      tool,
      input,
      toolCallId: call.id,
      workspaceRoot,
      emit,
    })
    if (!verdict.allowed) {
      denied = { toolName: tool.name, reason: verdict.reason }
      prepared.push({ call, tool, skip: `The user rejected this action: ${verdict.reason}.` })
      continue
    }

    prepared.push({ call, tool, input })
  }

  // ── 执行阶段（并行）──
  await Promise.all(
    prepared.map(async ({ call, tool, input, skip }) => {
      if (skip !== undefined) {
        chatState.push(Item.toolResult(call.id, skip))
        emit(AgentEvent.TOOL_FAILED, { toolCallId: call.id, name: call.name, error: skip })
        return
      }

      const title = tool.title?.(input) ?? tool.name
      emit(AgentEvent.TOOL_STARTED, { toolCallId: call.id, name: tool.name, title, input })

      const startedAt = Date.now()
      const toolCtx = {
        workspaceRoot,
        signal,
        emit,
        toolCallId: call.id,
        todos: ctx.todos,
        session: ctx.session,
      }

      const lockKey = tool.readOnly ? null : tool.writePath?.(input, toolCtx) ?? null

      try {
        const raw = await locks.withLock(lockKey, () => tool.execute(input, toolCtx))
        const content = typeof raw === 'string' ? raw : (raw?.content ?? '')
        const detail = typeof raw === 'string' ? undefined : raw?.detail

        chatState.push(Item.toolResult(call.id, content))
        emit(AgentEvent.TOOL_COMPLETED, {
          toolCallId: call.id,
          name: tool.name,
          title,
          durationMs: Date.now() - startedAt,
          preview: content.slice(0, 4000),
          detail,
        })

        if (tool.kind === 'plan') emit(AgentEvent.TODOS_UPDATED, { todos: ctx.todos.list() })
      } catch (err) {
        // 工具抛异常也只是一条 tool_result；turn 继续
        const message = `Tool \`${tool.name}\` failed: ${sanitize(err?.message ?? err, workspaceRoot)}`
        chatState.push(Item.toolResult(call.id, message))
        emit(AgentEvent.TOOL_FAILED, {
          toolCallId: call.id,
          name: tool.name,
          title,
          durationMs: Date.now() - startedAt,
          error: message,
        })
      }
    })
  )

  if (signal.aborted) return { kind: 'cancelled' }

  if (denied) {
    // 让模型知道是用户拒绝的，好去换方案而不是原样重试
    chatState.push(
      Item.systemReminder(
        `The user rejected the \`${denied.toolName}\` call. Do not retry it as-is. Explain what you were trying to do and ask how they would like to proceed.`,
        SyntheticReason.TOOL_DENIED
      )
    )
    return { kind: 'denied', toolName: denied.toolName }
  }

  return { kind: 'continue' }
}
