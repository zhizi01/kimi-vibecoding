// Agent 会话编排：把提示词、工具、审批、上下文管理和采样器组装成一次可运行的回合。
//
// 对外只暴露四个动作：跑一个回合、取消、中途插话、回应审批。所有状态按
// sessionId 隔离，一个会话同一时刻只允许有一个回合在跑。

import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

import { AgentEvent } from './events.js'
import { Item, wrapUserQuery } from './conversation.js'
import { ChatState } from './chat-state.js'
import { Sampler } from './sampler/index.js'
import { ToolRegistry } from './tools/registry.js'
import { builtinTools } from './tools/builtin/index.js'
import { createSkillTool } from './tools/builtin/skill.js'
import { ApprovalManager, PendingApprovals, APPROVAL_TIMEOUT_MS } from './permissions.js'
import { runTurn } from './turn.js'
import { buildSystemPrompt } from './prompt/system-prompt.js'
import { discoverAgentFiles, formatAgentsMdSection } from './prompt/agents-md.js'
import { discoverSkills, SkillRegistry } from './skills/index.js'
import { managerFor, closeAllMcp } from './mcp/manager.js'
import { estimateTokens } from './tokens.js'

const execFileAsync = promisify(execFile)

/** 模型上下文窗口。未知模型按名字里的数字猜，再兜底到一个保守值。 */
const CONTEXT_WINDOWS = {
  'k3-256k': 256000,
  'k2-128k': 128000,
  'grok-4.5': 500000,
}
const FALLBACK_CONTEXT_WINDOW = 128000

export function contextWindowFor(model) {
  if (CONTEXT_WINDOWS[model]) return CONTEXT_WINDOWS[model]
  const match = /(\d+)k\b/i.exec(model ?? '')
  if (match) return Number(match[1]) * 1000
  return FALLBACK_CONTEXT_WINDOW
}

/** 会话级待办清单。 */
class TodoStore {
  #todos = []
  list() {
    return this.#todos.map((t) => ({ ...t }))
  }
  replace(todos) {
    this.#todos = todos.map((t) => ({ ...t }))
  }
}

/** 一个活跃回合的运行时状态。 */
class ActiveRun {
  constructor(sessionId) {
    this.sessionId = sessionId
    this.controller = new AbortController()
    this.interjections = []
    this.approvals = new PendingApprovals()
  }

  cancel() {
    this.controller.abort()
    this.approvals.denyAll()
  }
}

/** sessionId → ActiveRun */
const activeRuns = new Map()

/** sessionId → TodoStore（跨回合保留，待办清单不该每轮清空） */
const todoStores = new Map()

/** sessionId → ApprovalManager（"本会话都允许"要跨回合生效） */
const approvalManagers = new Map()

function todosFor(sessionId) {
  if (!todoStores.has(sessionId)) todoStores.set(sessionId, new TodoStore())
  return todoStores.get(sessionId)
}

async function gitInfo(root) {
  try {
    const { stdout } = await execFileAsync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], {
      cwd: root,
      timeout: 3000,
    })
    return { isGitRepo: true, branch: stdout.trim() }
  } catch {
    return { isGitRepo: fs.existsSync(path.join(root, '.git')), branch: '' }
  }
}

/**
 * 跑一个完整回合。
 *
 * @param {object} params
 * @param {string} params.projectId
 * @param {string} params.sessionId
 * @param {string} params.workspaceRoot
 * @param {string} params.content         用户输入
 * @param {object} params.settings        来自 settings.js
 * @param {object[]} params.history       已落盘的历史消息
 * @param {(event:object)=>void} onEvent  事件回调
 * @returns {Promise<{ ok:boolean, error?:string, messages:object[], usage:object, outcome?:object }>}
 */
export async function runAgentTurn(params, onEvent = () => {}) {
  const { projectId, sessionId, workspaceRoot, content, settings, history = [] } = params

  if (!settings.apiKey) return { ok: false, error: '尚未配置 API Key，请前往设置页授权', messages: [] }
  if (!content?.trim()) return { ok: false, error: '消息不能为空', messages: [] }
  if (activeRuns.has(sessionId)) {
    return {
      ok: false,
      error: '该会话已有正在运行的任务。点击停止按钮结束它，或等它完成。',
      messages: [],
    }
  }
  if (!workspaceRoot || !fs.existsSync(workspaceRoot)) {
    return { ok: false, error: '项目目录不存在，无法启动 Agent', messages: [] }
  }

  const run = new ActiveRun(sessionId)
  activeRuns.set(sessionId, run)

  // 实际改动的代码行数，比"回答有多少行"更能反映这次干了多少活
  const stats = { linesAdded: 0, linesRemoved: 0, filesTouched: new Set() }

  const emit = (type, payload = {}) => {
    if (type === AgentEvent.TOOL_COMPLETED && payload.detail?.path) {
      const { added, removed, path: touched } = payload.detail
      if (Array.isArray(added)) stats.linesAdded += added.length
      if (Array.isArray(removed)) stats.linesRemoved += removed.length
      if (Array.isArray(added) || Array.isArray(removed)) stats.filesTouched.add(touched)
    }
    try {
      onEvent({ sessionId, type, ...payload })
    } catch {
      // 渲染进程已销毁时忽略
    }
  }

  // 在 try 外声明，好让异常路径也能把已产生的内容交回去落盘
  let chatState = null

  try {
    const model = settings.model || 'k3-256k'
    const tools = new ToolRegistry().registerAll(builtinTools)

    // 技能与 MCP 并行准备。任一失败都只降级、不阻断会话 —— 编码能力不该
    // 因为某个外部服务器起不来就整个不可用。
    const mcp = managerFor(workspaceRoot)
    const [{ isGitRepo, branch }, skillList, mcpResult] = await Promise.all([
      gitInfo(workspaceRoot),
      settings.skillsEnabled === false ? Promise.resolve([]) : discoverSkills(workspaceRoot),
      settings.mcpEnabled === false
        ? Promise.resolve({ tools: [], errors: [] })
        : mcp
            .connect(workspaceRoot, {
              onEvent: (e) => emit(AgentEvent.MCP_SERVER_STATUS, e),
            })
            .catch((err) => ({ tools: [], errors: [`MCP 初始化失败：${err.message}`] })),
    ])

    const skills = new SkillRegistry(skillList)
    if (skills.size) tools.register(createSkillTool(skills))
    tools.registerAll(mcpResult.tools)

    for (const message of mcpResult.errors) emit(AgentEvent.MCP_ERROR, { message })

    const systemPrompt = buildSystemPrompt({
      workspaceRoot,
      toolNames: tools.names(),
      gitBranch: branch,
      isGitRepo,
      approvalMode: settings.approvalMode,
      extraSections: [skills.promptSection(), mcp.promptSection()].filter(Boolean),
    })

    chatState = new ChatState({
      systemPrompt,
      contextWindow: contextWindowFor(model),
    })

    // 项目指令一次性前置，之后永不移动
    const agentFiles = await discoverAgentFiles(workspaceRoot)
    chatState.pushProjectInstructions(formatAgentsMdSection(agentFiles))

    chatState.restore(history)
    chatState.beginTurn()

    const userItem = Item.user(wrapUserQuery(content.trim()))
    userItem.time = Date.now()
    userItem.displayText = content.trim()
    userItem.tokens = estimateTokens(content)
    chatState.push(userItem)

    const sampler = new Sampler({
      apiBaseUrl: settings.apiBaseUrl,
      apiKey: settings.apiKey,
      model,
    })

    if (!approvalManagers.has(sessionId)) {
      approvalManagers.set(
        sessionId,
        new ApprovalManager(settings.approvalMode, (request) => {
          const requestId = crypto.randomUUID()
          const waiting = activeRuns.get(sessionId)?.approvals.await(requestId)
          if (!waiting) return Promise.resolve('deny')
          emit(AgentEvent.TOOL_PERMISSION, {
            requestId,
            timeoutMs: APPROVAL_TIMEOUT_MS,
            ...request,
          })
          return waiting
        })
      )
    }
    const approvals = approvalManagers.get(sessionId)

    emit(AgentEvent.TURN_STARTED, { model, workspaceRoot })

    const outcome = await runTurn({
      chatState,
      sampler,
      tools,
      emit,
      signal: run.controller.signal,
      interjections: run.interjections,
      approvals,
      workspaceRoot,
      todos: todosFor(sessionId),
      session: { projectId, sessionId },
    })

    const messages = chatState.newDisplayMessages()
    const usage = chatState.turnUsage()
    const changes = {
      linesAdded: stats.linesAdded,
      linesRemoved: stats.linesRemoved,
      filesTouched: stats.filesTouched.size,
    }

    emit(AgentEvent.TURN_COMPLETED, { outcome, usage, changes })

    return { ok: true, messages, usage, outcome, changes }
  } catch (err) {
    const aborted = run.controller.signal.aborted
    const error = aborted ? '已取消' : `Agent 运行失败：${err?.message ?? err}`
    emit(aborted ? AgentEvent.TURN_CANCELLED : AgentEvent.TURN_FAILED, { error })
    // 中断时也把已产生的内容交回去落盘，避免整段工作丢失
    return { ok: false, error, messages: chatState?.newDisplayMessages() ?? [] }
  } finally {
    activeRuns.delete(sessionId)
  }
}

export function cancelAgentTurn(sessionId) {
  const run = activeRuns.get(sessionId)
  if (!run) return false
  run.cancel()
  return true
}

/** 用户在回合运行中又发了一条消息：排队，在下一个安全注入点合并进历史。 */
export function interjectAgentTurn(sessionId, text) {
  const run = activeRuns.get(sessionId)
  if (!run || !text?.trim()) return false
  run.interjections.push(text.trim())
  return true
}

export function resolveApproval(sessionId, requestId, decision) {
  return activeRuns.get(sessionId)?.approvals.settle(requestId, decision) ?? false
}

export function isAgentRunning(sessionId) {
  return activeRuns.has(sessionId)
}

/**
 * 供设置页展示：当前工作区能发现哪些技能、哪些 MCP 服务器连上了。
 * 会真的去连一次 MCP，这样用户改完配置能立刻看到成败而不用先发一条消息。
 */
export async function inspectCapabilities(workspaceRoot) {
  if (!workspaceRoot || !fs.existsSync(workspaceRoot)) {
    return { skills: [], mcpServers: [], mcpTools: [], errors: ['项目目录不存在'] }
  }

  const [skillList, mcpResult] = await Promise.all([
    discoverSkills(workspaceRoot).catch(() => []),
    managerFor(workspaceRoot)
      .connect(workspaceRoot)
      .catch((err) => ({ tools: [], errors: [err.message] })),
  ])

  return {
    skills: skillList.map((s) => ({
      name: s.name,
      description: s.description,
      scope: s.scope === 0 ? 'project' : 'user',
      path: s.filePath,
    })),
    mcpServers: managerFor(workspaceRoot).serverNames,
    mcpTools: mcpResult.tools.map((t) => ({ name: t.name, readOnly: t.readOnly })),
    errors: mcpResult.errors,
  }
}

export { closeAllMcp }

export function getTodos(sessionId) {
  return todosFor(sessionId).list()
}

export { estimateTokens }
