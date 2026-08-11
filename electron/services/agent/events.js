// Agent 事件名常量。所有事件经 IPC channel `agent:event` 推给渲染进程，
// payload 形如 { sessionId, type, ...data }。

export const AgentEvent = {
  // 回合生命周期
  TURN_STARTED: 'turn:started', // { turnNumber, model }
  TURN_COMPLETED: 'turn:completed', // { stopReason, usage, toolsCalled, session }
  TURN_FAILED: 'turn:failed', // { error }
  TURN_CANCELLED: 'turn:cancelled', // { category }
  PHASE_CHANGED: 'phase:changed', // { phase }

  // 流式内容
  TEXT_DELTA: 'message:delta', // { delta }
  REASONING_DELTA: 'reasoning:delta', // { delta }
  MESSAGE_COMMITTED: 'message:committed', // { content, reasoning, toolCalls }

  // 工具
  TOOL_STARTED: 'tool:started', // { toolCallId, name, title, input }
  TOOL_PROGRESS: 'tool:progress', // { toolCallId, chunk }
  TOOL_COMPLETED: 'tool:completed', // { toolCallId, name, durationMs, preview, detail }
  TOOL_FAILED: 'tool:failed', // { toolCallId, name, durationMs, error }
  TOOL_PERMISSION: 'tool:permission', // { requestId, toolCallId, name, title, input, risk }

  // 用户消息 / 中途插话
  USER_MESSAGE: 'user:message', // { text }

  // 待办清单
  TODOS_UPDATED: 'todos:updated', // { todos }

  // MCP 服务器
  MCP_SERVER_STATUS: 'mcp:status', // { server, status: 'ready'|'failed', toolCount?, error? }
  MCP_ERROR: 'mcp:error', // { message }

  // 错误与重试
  RETRYING: 'retry:attempt', // { attempt, maxRetries, reason, delayMs }

  // 上下文管理
  COMPACT_STARTED: 'compact:started', // { tokensUsed, contextWindow, percentage }
  COMPACT_COMPLETED: 'compact:completed', // { before, after, saved }
  COMPACT_FAILED: 'compact:failed', // { error }
  USAGE_UPDATED: 'usage:updated', // { promptTokens, completionTokens, totalTokens, contextWindow, percentage }
}

/** 回合阶段，驱动前端的状态指示。 */
export const Phase = {
  WAITING_FOR_MODEL: 'waiting_for_model',
  STREAMING_TEXT: 'streaming_text',
  STREAMING_REASONING: 'streaming_reasoning',
  TOOL_EXECUTION: 'tool_execution',
  COMPACTING: 'compacting',
}
