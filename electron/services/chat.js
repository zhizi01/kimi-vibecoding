// 对话服务：把 Agent 编排层接到 IPC、会话落盘和用量记账上。
//
// 与旧版的区别：这里跑的不再是"一问一答"，而是一个完整的 agentic loop —— 模型
// 可以读文件、改代码、跑命令，循环直到任务完成。所以一次调用可能产生多条
// assistant 消息，落盘走增量追加。

import path from 'node:path'
import { getSettings } from './settings.js'
import { recordUsage } from './usage.js'
import { appendMessages, getSession } from './sessions.js'
import { listProjects } from './projects.js'
import {
  runAgentTurn,
  cancelAgentTurn,
  interjectAgentTurn,
  resolveApproval,
  isAgentRunning,
  getTodos,
  inspectCapabilities,
  closeAllMcp,
} from './agent/index.js'
import { estimateTokens } from './agent/tokens.js'

const DEFAULT_MODEL = 'k3-256k'

export {
  estimateTokens,
  cancelAgentTurn,
  interjectAgentTurn,
  resolveApproval,
  isAgentRunning,
  getTodos,
  closeAllMcp,
}

function projectRoot(projectId) {
  return listProjects().find((p) => p.id === projectId)?.root ?? ''
}

/** 设置页用：列出当前项目可用的技能与 MCP 服务器。 */
export async function getCapabilities(projectId) {
  const root = projectRoot(projectId)
  if (!root) return { skills: [], mcpServers: [], mcpTools: [], errors: ['找不到该项目'] }
  return inspectCapabilities(path.resolve(root))
}

/**
 * 跑一个 Agent 回合。
 *
 * 事件通过 onEvent 推给渲染进程，形如 { sessionId, type, ... }；
 * invoke 的返回值是最终结果（含落盘后的完整会话）。
 */
export async function sendAgentTurn({ projectId, sessionId, content }, onEvent = () => {}) {
  const settings = getSettings()
  const model = settings.model || DEFAULT_MODEL

  const session = getSession(projectId, sessionId)
  if (!session) return { ok: false, error: '会话不存在' }

  const root = projectRoot(projectId)
  if (!root) return { ok: false, error: '找不到该会话对应的项目', session }

  const result = await runAgentTurn(
    {
      projectId,
      sessionId,
      workspaceRoot: path.resolve(root),
      content,
      settings: { ...settings, model },
      history: session.messages ?? [],
    },
    onEvent
  )

  // 中断的回合里往往已经改过文件了，那些记录不能丢，否则用户看不到 agent 做了
  // 什么。但如果模型一句话都没产出（例如刚发请求就 400），这一轮等于没发生：
  // 只落一条孤零零的用户消息，重试时又会再落一条，历史里就堆出重复提问。
  const producedOutput = result.messages?.some((m) => m.role === 'assistant')

  let updated = session
  if (result.messages?.length && (result.ok || producedOutput)) {
    updated = appendMessages(projectId, sessionId, result.messages) ?? session
  }

  if (result.usage) {
    recordUsage({
      projectId,
      model,
      input: result.usage.promptTokens ?? 0,
      output: result.usage.completionTokens ?? 0,
      lines: result.changes?.linesAdded ?? 0,
    })
  }

  const payload = { ...result, session: updated }
  onEvent({ sessionId, type: 'session:updated', session: updated })
  return payload
}

/** 拉取 OpenAI 兼容 /models 列表，失败时返回空数组（界面回退到默认模型）。 */
export async function listModels() {
  const { apiBaseUrl, apiKey } = getSettings()
  if (!apiKey) return []
  const url = `${(apiBaseUrl || '').replace(/\/+$/, '')}/models`
  try {
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(15000),
    })
    if (!res.ok) return []
    const payload = await res.json()
    return (payload.data ?? []).map((m) => m?.id).filter(Boolean)
  } catch {
    return []
  }
}
