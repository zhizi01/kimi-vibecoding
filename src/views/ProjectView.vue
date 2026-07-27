<script setup>
import { computed, onMounted, onBeforeUnmount, ref, watch } from 'vue'
import { useRoute, useRouter, RouterLink } from 'vue-router'
import { ArrowLeft, FolderGit2 } from 'lucide-vue-next'
import FileTree from '../components/workspace/FileTree.vue'
import SessionList from '../components/workspace/SessionList.vue'
import ChatPanel from '../components/workspace/ChatPanel.vue'
import StatusBar from '../components/workspace/StatusBar.vue'

const route = useRoute()
const router = useRouter()

const projects = ref([])
const project = computed(() => projects.value.find((p) => p.id === route.params.id) ?? null)

const sessions = ref([])
const activeSessionId = ref('')
const session = ref(null)
const sending = ref(false)
const chatError = ref('')

const stats = ref({ totalTokens: 0, totalLines: 0 })
const quota = ref(null)
let unsubscribeQuota = null

async function loadSessions() {
  sessions.value = await window.kimiAPI.listSessions(project.value.id)
}

async function selectSession(id) {
  activeSessionId.value = id
  session.value = await window.kimiAPI.getSession(project.value.id, id)
}

async function createSession() {
  const s = await window.kimiAPI.createSession(project.value.id)
  await loadSessions()
  await selectSession(s.id)
}

async function deleteSession(id) {
  await window.kimiAPI.deleteSession(project.value.id, id)
  if (id === activeSessionId.value) {
    activeSessionId.value = ''
    session.value = null
  }
  await loadSessions()
}

async function refreshStats() {
  stats.value = await window.kimiAPI.getProjectStats(project.value.id)
}

async function send(text) {
  if (!session.value) return
  sending.value = true
  chatError.value = ''
  // 乐观插入用户消息
  session.value.messages.push({ role: 'user', content: text, time: Date.now() })
  try {
    const res = await window.kimiAPI.sendChat({
      projectId: project.value.id,
      sessionId: session.value.id,
      content: text,
    })
    if (res.session) session.value = res.session
    if (!res.ok) chatError.value = res.error ?? '发送失败'
    await Promise.all([loadSessions(), refreshStats()])
  } catch (err) {
    chatError.value = `发送失败：${err?.message ?? err}`
  } finally {
    sending.value = false
  }
}

function switchProject(id) {
  if (id !== route.params.id) router.push(`/project/${id}`)
}

// 切换项目时重置并重新加载
watch(
  () => route.params.id,
  async () => {
    if (!project.value) return
    activeSessionId.value = ''
    session.value = null
    chatError.value = ''
    await Promise.all([loadSessions(), refreshStats()])
  }
)

onMounted(async () => {
  projects.value = await window.kimiAPI.listProjects()
  if (!project.value) {
    router.replace('/')
    return
  }
  await Promise.all([loadSessions(), refreshStats()])
  quota.value = await window.kimiAPI.getLaunchData().then((d) => d.quota)
  // 跟随主进程 5 分钟轮询实时更新
  unsubscribeQuota = window.kimiAPI.onQuotaUpdate((data) => {
    if (data) quota.value = data
  })
})

onBeforeUnmount(() => unsubscribeQuota?.())
</script>

<template>
  <div v-if="project" class="workspace">
    <!-- 第一列：工程列表 -->
    <aside class="col projects">
      <div class="col-head">
        <RouterLink to="/" class="back" aria-label="返回启动页" title="返回启动页">
          <ArrowLeft :size="15" />
        </RouterLink>
        <span class="col-title">工程</span>
      </div>
      <div class="project-list">
        <button
          v-for="p in projects"
          :key="p.id"
          class="project-item"
          :class="{ active: p.id === project.id }"
          :title="p.root"
          @click="switchProject(p.id)"
        >
          <FolderGit2 :size="14" aria-hidden="true" />
          <span class="pname">{{ p.name }}</span>
        </button>
      </div>
    </aside>

    <!-- 第二列：上 会话 / 下 文件，各占 50% -->
    <aside class="col side">
      <div class="half">
        <SessionList
          :sessions="sessions"
          :active-id="activeSessionId"
          @select="selectSession"
          @create="createSession"
          @delete="deleteSession"
        />
      </div>
      <div class="half files">
        <div class="col-head">
          <span class="col-title">文件</span>
        </div>
        <FileTree :key="project.id" :root-path="project.root" />
      </div>
    </aside>

    <!-- 主区域 -->
    <main class="main">
      <ChatPanel :session="session" :sending="sending" :error="chatError" @send="send" />
      <StatusBar :stats="stats" :quota="quota" />
    </main>
  </div>
</template>

<style scoped>
/* VSCode 风格：平面面板 + 分隔线，无卡片 */
.workspace {
  display: grid;
  grid-template-columns: 200px 300px 1fr;
  height: 100vh;
  background: var(--bg);
}

.col {
  min-height: 0;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  background: var(--surface);
  border-right: 1px solid var(--border);
}

.col-head {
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

.back {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  border-radius: 7px;
  border: 1px solid var(--border);
  color: var(--text-muted);
  transition:
    color 200ms ease,
    border-color 200ms ease;
}

.back:hover {
  color: var(--accent);
  border-color: var(--accent-border);
}

.project-list {
  flex: 1;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 1px;
  padding: 6px;
}

.project-item {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 32px;
  padding: 0 10px;
  border: none;
  border-left: 2px solid transparent;
  border-radius: 0 6px 6px 0;
  background: transparent;
  color: var(--text);
  font-family: var(--sans);
  font-size: 12.5px;
  text-align: left;
  cursor: pointer;
  transition: background-color 150ms ease;
}

.project-item:hover {
  background: var(--surface-hover);
}

.project-item.active {
  background: var(--accent-soft);
  border-left-color: var(--accent);
}

.project-item svg {
  color: var(--text-muted);
  flex-shrink: 0;
}

.project-item.active svg {
  color: var(--accent);
}

.pname {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* 第二列上下 50% 分区 */
.side {
  padding: 0;
}

.half {
  flex: 1 1 50%;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.half.files {
  border-top: 1px solid var(--border);
}

.main {
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: var(--bg);
}

.main > :first-child {
  flex: 1;
  min-height: 0;
}

@media (max-width: 1100px) {
  .workspace {
    grid-template-columns: 160px 250px 1fr;
  }
}
</style>
