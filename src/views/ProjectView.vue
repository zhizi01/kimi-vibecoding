<script setup>
import { computed, onMounted, onBeforeUnmount, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { FolderOpen } from 'lucide-vue-next'
import FileTree from '../components/workspace/FileTree.vue'
import ProjectTree from '../components/workspace/ProjectTree.vue'
import ChatPanel from '../components/workspace/ChatPanel.vue'
import StatusBar from '../components/workspace/StatusBar.vue'

const route = useRoute()
const router = useRouter()

const projects = ref([])
const sessionsMap = ref({})
const activeProjectId = ref('')
const activeSessionId = ref('')
const sessionProjectId = ref('') // 当前会话所属工程（发送时随会话而非文件面板）
const session = ref(null)
const sending = ref(false)
const chatError = ref('')

const activeProject = computed(
  () => projects.value.find((p) => p.id === activeProjectId.value) ?? null
)

const stats = ref({ totalTokens: 0, totalLines: 0 })
const quota = ref(null)
let unsubscribeQuota = null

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

// 点击工程行：切换文件面板与统计到该工程，不改变当前打开的会话
async function selectProject(p) {
  activeProjectId.value = p.id
  await refreshStats()
}

// 点击会话：文件面板跟随到该会话所属工程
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

async function send(text) {
  if (!session.value) return
  sending.value = true
  chatError.value = ''
  // 乐观插入用户消息
  session.value.messages.push({ role: 'user', content: text, time: Date.now() })
  try {
    const res = await window.kimiAPI.sendChat({
      projectId: sessionProjectId.value,
      sessionId: session.value.id,
      content: text,
    })
    if (res.session) session.value = res.session
    if (!res.ok) chatError.value = res.error ?? '发送失败'
    await Promise.all([loadAll(), refreshStats()])
  } catch (err) {
    chatError.value = `发送失败：${err?.message ?? err}`
  } finally {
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
  // 跟随主进程 5 分钟轮询实时更新
  unsubscribeQuota = window.kimiAPI.onQuotaUpdate((data) => {
    if (data) quota.value = data
  })
})

onBeforeUnmount(() => unsubscribeQuota?.())
</script>

<template>
  <div v-if="activeProject" class="workspace">
    <!-- 第一列：工程 + 会话合并树（卡片） -->
    <aside class="card panel">
      <ProjectTree
        :projects="projects"
        :sessions-map="sessionsMap"
        :active-project-id="activeProjectId"
        :active-session-id="activeSessionId"
        @select-project="selectProject"
        @select-session="selectSession"
        @create-session="createSession"
        @delete-session="deleteSession"
      />
    </aside>

    <!-- 第二列：文件（卡片），跟随所选会话的工程；工程丢失则不显示内容 -->
    <aside class="card panel">
      <div class="panel-head">
        <span class="col-title">文件</span>
        <span class="proj-tag" :title="activeProject.root">{{ activeProject.name }}</span>
      </div>
      <FileTree
        v-if="!activeProject.missing"
        :key="activeProject.id"
        :root-path="activeProject.root"
      />
      <div v-else class="files-empty">
        <FolderOpen :size="22" aria-hidden="true" />
        <p>项目文件夹已不存在</p>
      </div>
    </aside>

    <!-- 主区域：对话视为背景，发送区与状态栏为卡片 -->
    <main class="main">
      <ChatPanel :session="session" :sending="sending" :error="chatError" @send="send" />
      <StatusBar :stats="stats" :quota="quota" />
    </main>
  </div>
</template>

<style scoped>
/* 卡片化工作台：列与主区域皆为浮在背景层上的卡片，背景图 / 模糊透过来 */
.workspace {
  display: grid;
  grid-template-columns: 280px 300px 1fr;
  gap: 12px;
  height: 100vh;
  padding: 12px;
  background: transparent;
}

.panel {
  min-height: 0;
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

.panel-head {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 12px;
  border-bottom: 1px solid var(--border);
  flex-shrink: 0;
}

.col-title {
  font-size: 11px;
  font-weight: 600;
  color: var(--text-muted);
  letter-spacing: 0.08em;
  text-transform: uppercase;
}

.proj-tag {
  flex: 1;
  min-width: 0;
  font-size: 11px;
  color: var(--text-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  text-align: right;
}

.files-empty {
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
  gap: 12px;
  overflow: hidden;
  background: transparent;
}

.main > :first-child {
  flex: 1;
  min-height: 0;
}

@media (max-width: 1100px) {
  .workspace {
    grid-template-columns: 230px 250px 1fr;
  }
}
</style>
