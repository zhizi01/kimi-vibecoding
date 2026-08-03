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
let unsubscribeChat = null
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
  session.value = await window.kimiAPI.getSession(p.id, sessionId)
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

// 主进程流式事件：正文/思考增量、完成、流中断
function onChatEvent(evt) {
  if (!evt || evt.sessionId !== activeSessionId.value) return
  if (evt.type === 'delta' && streamMsg) {
    streamMsg.content += evt.delta
    streamMsg.tokens = estimateTokens(streamMsg.content)
  } else if (evt.type === 'reasoning' && streamMsg) {
    streamMsg.reasoning += evt.delta
  } else if (evt.type === 'done' || evt.type === 'error') {
    if (evt.type === 'error') chatError.value = evt.error ?? '回答中断'
    // 以落盘会话为准替换（含真实 tokens / 时间），流式占位消息随之消失
    if (evt.session) session.value = evt.session
    streamMsg = null
  }
}

async function send(text) {
  if (!session.value) return
  sending.value = true
  chatError.value = ''
  // 乐观插入用户消息（时间 + 本地估算 tokens，与主进程口径一致）
  session.value.messages.push({
    role: 'user',
    content: text,
    time: Date.now(),
    tokens: estimateTokens(text),
  })
  // 流式占位消息：增量事件直接追加到它的 content / reasoning
  streamMsg = { role: 'assistant', content: '', reasoning: '', time: 0, tokens: 0 }
  session.value.messages.push(streamMsg)
  try {
    const res = await window.kimiAPI.sendChatStream({
      projectId: sessionProjectId.value,
      sessionId: session.value.id,
      content: text,
    })
    // done/error 事件通常已先到达并处理；这里兜底无事件推送的失败（如未配置 Key）
    if (res.session && res.session.id === activeSessionId.value) session.value = res.session
    if (!res.ok) chatError.value = res.error ?? '发送失败'
    await Promise.all([loadAll(), refreshStats()])
  } catch (err) {
    chatError.value = `发送失败：${err?.message ?? err}`
  } finally {
    streamMsg = null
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
  // 流式回答的块事件推送
  unsubscribeChat = window.kimiAPI.onChatEvent(onChatEvent)
})

onBeforeUnmount(() => {
  unsubscribeQuota?.()
  unsubscribeChat?.()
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
      <ChatPanel :session="session" :sending="sending" :error="chatError" @send="send" />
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
