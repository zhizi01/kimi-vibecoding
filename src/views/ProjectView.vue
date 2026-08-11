<script setup>
import { computed, onMounted, onBeforeUnmount, ref } from 'vue'
import { useRoute, useRouter, RouterLink } from 'vue-router'
import { ArrowLeft, FolderOpen } from 'lucide-vue-next'
import ProjectsPanel from '../components/workspace/ProjectsPanel.vue'
import SessionsPanel from '../components/workspace/SessionsPanel.vue'
import FileTree from '../components/workspace/FileTree.vue'
import GitPanel from '../components/workspace/GitPanel.vue'
import ChatPanel from '../components/workspace/ChatPanel.vue'
import StatusBar from '../components/workspace/StatusBar.vue'
import { useSettings } from '../composables/useSettings.js'
import { estimateTokens } from '../utils/format.js'

const route = useRoute()
const router = useRouter()
const { settings, apply } = useSettings()

const projects = ref([])
const sessionsMap = ref({})
const activeProjectId = ref('')
const activeSessionId = ref('')
const sessionProjectId = ref('') // 当前会话所属工程（发送时随会话而非文件面板）
const session = ref(null)
const sending = ref(false)
const chatError = ref('')

// 左侧两个分区的切换：上 工程/会话，下 文件/GIT
const topTab = ref('sessions')
const bottomTab = ref('files')

const models = ref([settings.model || 'k3-256k'])

const activeProject = computed(
  () => projects.value.find((p) => p.id === activeProjectId.value) ?? null
)

const stats = ref({ totalTokens: 0, totalLines: 0 })
const quota = ref(null)
let unsubscribeQuota = null
let unsubscribeAgent = null

// Agent 运行时状态
const phase = ref('') // 当前阶段，驱动状态提示
const todos = ref([]) // 待办清单，Agent 通过 todo_write 维护
const contextUsage = ref(null) // { percentage, contextUsed, contextWindow }
const pendingApproval = ref(null) // 待用户裁决的工具调用
const mcpServers = ref({}) // { [name]: { status, toolCount } }

// 流式回答中的占位消息：已推入 session.messages，直接改字段即响应式更新
let streamMsg = null

async function loadAll() {
  const [ps, map] = await Promise.all([
    window.kimiAPI.listProjects(),
    window.kimiAPI.listAllSessions(),
  ])
  projects.value = ps
  sessionsMap.value = map
}

async function refreshStats() {
  if (!activeProjectId.value) {
    stats.value = { totalTokens: 0, totalLines: 0 }
    return
  }
  stats.value = await window.kimiAPI.getProjectStats(activeProjectId.value)
}

// 点击工程：设为当前工程并自动切到其会话列表
async function selectProject(p) {
  activeProjectId.value = p.id
  topTab.value = 'sessions'
  await refreshStats()
}

// 点击会话：文件 / GIT 面板跟随到该会话所属工程
async function selectSession(p, sessionId) {
  activeProjectId.value = p.id
  activeSessionId.value = sessionId
  sessionProjectId.value = p.id
  chatError.value = ''
  pendingApproval.value = null
  contextUsage.value = null
  session.value = await window.kimiAPI.getSession(p.id, sessionId)
  todos.value = await window.kimiAPI.getAgentTodos(sessionId)
  await refreshStats()
}

async function createSession(p) {
  const s = await window.kimiAPI.createSession(p.id)
  await loadAll()
  await selectSession(p, s.id)
}

async function deleteSession(p, sessionId) {
  await window.kimiAPI.deleteSession(p.id, sessionId)
  if (sessionId === activeSessionId.value) {
    activeSessionId.value = ''
    session.value = null
  }
  await loadAll()
}

// 新建一条流式占位消息并挂到会话末尾。一个回合里模型可能说好几轮话
// （说一段 → 调工具 → 再说一段），每轮都是独立的一条。
function beginStreamMessage() {
  streamMsg = { role: 'assistant', content: '', reasoning: '', toolCalls: [], time: 0, tokens: 0 }
  session.value.messages.push(streamMsg)
  return streamMsg
}

function ensureStreamMessage() {
  // time 非 0 说明上一条已定稿，需要新起一条
  if (!streamMsg || streamMsg.time) return beginStreamMessage()
  return streamMsg
}

function findToolCard(toolCallId) {
  for (let i = session.value.messages.length - 1; i >= 0; i--) {
    const card = session.value.messages[i].toolCalls?.find((t) => t.id === toolCallId)
    if (card) return card
  }
  return null
}

// 主进程 Agent 事件
function onAgentEvent(evt) {
  if (!evt || evt.sessionId !== activeSessionId.value || !session.value) return

  switch (evt.type) {
    case 'phase:changed':
      phase.value = evt.phase
      break

    case 'message:delta': {
      const msg = ensureStreamMessage()
      msg.content += evt.delta
      msg.tokens = estimateTokens(msg.content)
      break
    }

    case 'reasoning:delta':
      ensureStreamMessage().reasoning += evt.delta
      break

    case 'message:committed':
      // 定稿：后续的工具事件仍挂在这条消息下
      if (streamMsg) streamMsg.time = Date.now()
      break

    case 'tool:started': {
      const host = streamMsg ?? ensureStreamMessage()
      host.toolCalls = host.toolCalls ?? []
      host.toolCalls.push({
        id: evt.toolCallId,
        name: evt.name,
        title: evt.title,
        status: 'running',
        output: '',
      })
      break
    }

    case 'tool:progress': {
      const card = findToolCard(evt.toolCallId)
      // 只留尾部，长输出没必要全量渲染
      if (card) card.output = (card.output + evt.chunk).slice(-4000)
      break
    }

    case 'tool:completed': {
      const card = findToolCard(evt.toolCallId)
      if (card) {
        card.status = 'done'
        card.durationMs = evt.durationMs
        card.output = evt.preview ?? card.output
        card.detail = evt.detail
      }
      break
    }

    case 'tool:failed': {
      const card = findToolCard(evt.toolCallId)
      if (card) {
        card.status = 'failed'
        card.durationMs = evt.durationMs
        card.output = evt.error
      }
      break
    }

    case 'tool:permission':
      pendingApproval.value = evt
      break

    case 'todos:updated':
      todos.value = evt.todos ?? []
      break

    case 'usage:updated':
      contextUsage.value = {
        percentage: evt.percentage,
        contextUsed: evt.contextUsed,
        contextWindow: evt.contextWindow,
      }
      break

    case 'compact:started':
      phase.value = 'compacting'
      break

    case 'compact:completed':
      chatError.value = ''
      break

    case 'compact:failed':
      chatError.value = `上下文压缩失败：${evt.error}`
      break

    case 'mcp:status':
      // 只记录，失败细节由 mcp:error 单独报
      mcpServers.value = {
        ...mcpServers.value,
        [evt.server]: { status: evt.status, toolCount: evt.toolCount ?? 0 },
      }
      break

    case 'mcp:error':
      chatError.value = evt.message
      break

    case 'retry:attempt':
      phase.value = 'retrying'
      chatError.value = `第 ${evt.attempt}/${evt.maxRetries} 次重试（${evt.reason}）`
      break

    case 'turn:failed':
    case 'turn:cancelled':
      chatError.value = evt.error ?? '回合中断'
      break

    case 'session:updated':
      // 以落盘会话为准替换，占位消息随之消失
      if (evt.session) session.value = evt.session
      streamMsg = null
      break

    default:
      break
  }
}

function approve(decision) {
  const req = pendingApproval.value
  if (!req) return
  pendingApproval.value = null
  window.kimiAPI.approveAgentTool(activeSessionId.value, req.requestId, decision)
}

async function cancel() {
  if (!session.value) return
  await window.kimiAPI.cancelAgent(session.value.id)
}

async function send(text) {
  if (!session.value) return

  // 回合运行中再发消息 = 插话：排队，由 Agent 在下一个安全注入点合并
  if (sending.value) {
    const ok = await window.kimiAPI.interjectAgent(session.value.id, text)
    if (ok) {
      session.value.messages.push({ role: 'user', content: text, time: Date.now() })
    }
    return
  }

  sending.value = true
  chatError.value = ''
  phase.value = 'waiting_for_model'

  session.value.messages.push({
    role: 'user',
    content: text,
    time: Date.now(),
    tokens: estimateTokens(text),
  })
  beginStreamMessage()

  try {
    const res = await window.kimiAPI.runAgent({
      projectId: sessionProjectId.value,
      sessionId: session.value.id,
      content: text,
    })
    if (res.session && res.session.id === activeSessionId.value) session.value = res.session
    if (!res.ok) chatError.value = res.error ?? '发送失败'
    await Promise.all([loadAll(), refreshStats()])
  } catch (err) {
    chatError.value = `发送失败：${err?.message ?? err}`
  } finally {
    streamMsg = null
    phase.value = ''
    sending.value = false
  }
}

onMounted(async () => {
  await loadAll()
  // 从启动页进入的工程作为初始聚焦；不存在则回启动页
  const entry = projects.value.find((p) => p.id === route.params.id)
  if (!entry) {
    router.replace('/')
    return
  }
  activeProjectId.value = entry.id
  await refreshStats()
  quota.value = await window.kimiAPI.getLaunchData().then((d) => d.quota)
  // 可选模型：当前模型 + API /models 列表（拉取失败则仅保留当前）
  const remote = await window.kimiAPI.listChatModels()
  models.value = [...new Set([settings.model || 'k3-256k', ...remote])]
  // 跟随主进程 5 分钟轮询实时更新
  unsubscribeQuota = window.kimiAPI.onQuotaUpdate((data) => {
    if (data) quota.value = data
  })
  // Agent 事件推送：流式增量、工具调用、审批请求
  unsubscribeAgent = window.kimiAPI.onAgentEvent(onAgentEvent)
})

onBeforeUnmount(() => {
  unsubscribeQuota?.()
  unsubscribeAgent?.()
})
</script>

<template>
  <div v-if="activeProject" class="workspace">
    <!-- 左侧合并区：上 工程/会话，下 文件/GIT，各区左侧铁轨切换 -->
    <aside class="left panel-bg">
      <div class="left-head">
        <RouterLink to="/" class="back" aria-label="返回启动页" title="返回启动页">
          <ArrowLeft :size="15" />
        </RouterLink>
        <span class="head-title" :title="activeProject.root">{{ activeProject.name }}</span>
      </div>

      <section class="half">
        <nav class="rail" aria-label="工程与会话切换">
          <button
            class="rail-btn"
            :class="{ active: topTab === 'projects' }"
            @click="topTab = 'projects'"
          >
            工程
          </button>
          <button
            class="rail-btn"
            :class="{ active: topTab === 'sessions' }"
            @click="topTab = 'sessions'"
          >
            会话
          </button>
        </nav>
        <div class="section">
          <ProjectsPanel
            v-if="topTab === 'projects'"
            :projects="projects"
            :active-id="activeProjectId"
            @select="selectProject"
          />
          <SessionsPanel
            v-else
            :project="activeProject"
            :sessions="sessionsMap[activeProjectId] ?? []"
            :active-id="activeSessionId"
            @select="(id) => selectSession(activeProject, id)"
            @create="createSession(activeProject)"
            @delete="(id) => deleteSession(activeProject, id)"
          />
        </div>
      </section>

      <section class="half bottom">
        <nav class="rail" aria-label="文件与 GIT 切换">
          <button
            class="rail-btn"
            :class="{ active: bottomTab === 'files' }"
            @click="bottomTab = 'files'"
          >
            文件
          </button>
          <button
            class="rail-btn"
            :class="{ active: bottomTab === 'git' }"
            @click="bottomTab = 'git'"
          >
            GIT
          </button>
        </nav>
        <div class="section">
          <template v-if="!activeProject.missing">
            <FileTree
              v-if="bottomTab === 'files'"
              :key="activeProject.id"
              :root-path="activeProject.root"
            />
            <GitPanel v-else :project="activeProject" />
          </template>
          <div v-else class="sec-empty">
            <FolderOpen :size="22" aria-hidden="true" />
            <p>项目文件夹已不存在</p>
          </div>
        </div>
      </section>
    </aside>

    <!-- 主区域：对话视为背景，发送区与 CODING 条齐平铺底 -->
    <main class="main">
      <ChatPanel
        :session="session"
        :sending="sending"
        :error="chatError"
        :phase="phase"
        :todos="todos"
        :context-usage="contextUsage"
        :pending-approval="pendingApproval"
        :mcp-servers="mcpServers"
        @send="send"
        @cancel="cancel"
        @approve="approve"
      />
      <StatusBar
        :stats="stats"
        :quota="quota"
        :approval="settings.approvalMode"
        :model="settings.model"
        :models="models"
        @update:approval="apply({ approvalMode: $event })"
        @update:model="apply({ model: $event })"
      />
    </main>
  </div>
</template>

<style scoped>
/* 齐平工作台：无页面留白与卡片间隙，面板共享卡片质感（panel-bg），背景图透过来 */
.workspace {
  display: grid;
  grid-template-columns: 340px 1fr;
  height: 100vh;
  background: transparent;
}

.left {
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border-right: 1px solid var(--border);
}

.left-head {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 10px;
  border-bottom: 1px solid var(--border);
  flex-shrink: 0;
}

.back {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  border-radius: 7px;
  border: 1px solid var(--border);
  color: var(--text-muted);
  flex-shrink: 0;
  transition:
    color 200ms ease,
    border-color 200ms ease;
}

.back:hover {
  color: var(--accent);
  border-color: var(--accent-border);
}

.head-title {
  min-width: 0;
  font-size: 12.5px;
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.half {
  flex: 1 1 50%;
  min-height: 0;
  display: flex;
  overflow: hidden;
}

.half.bottom {
  border-top: 1px solid var(--border);
}

/* 铁轨：竖排文字切换，类似 VSCode Activity Bar */
.rail {
  width: 38px;
  flex-shrink: 0;
  border-right: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 6px 4px;
}

.rail-btn {
  writing-mode: vertical-rl;
  letter-spacing: 0.15em;
  font-family: var(--sans);
  font-size: 11.5px;
  padding: 10px 0;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--text-muted);
  cursor: pointer;
  transition:
    background-color 150ms ease,
    color 150ms ease;
}

.rail-btn:hover {
  background: var(--surface-hover);
  color: var(--text);
}

.rail-btn.active {
  background: var(--accent-soft);
  color: var(--accent);
}

.section {
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

.sec-empty {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  color: var(--text-muted);
  font-size: 12.5px;
}

.main {
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: transparent;
}

.main > :first-child {
  flex: 1;
  min-height: 0;
}

@media (max-width: 1100px) {
  .workspace {
    grid-template-columns: 300px 1fr;
  }
}
</style>
