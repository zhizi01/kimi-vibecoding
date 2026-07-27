<script setup>
import { computed, onMounted, ref, watch } from 'vue'
import { RefreshCw, Zap, CalendarDays, Terminal, KeyRound, Settings } from 'lucide-vue-next'
import QuotaCard from './components/QuotaCard.vue'
import ProjectList from './components/ProjectList.vue'
import UsageChart from './components/UsageChart.vue'
import ThemeToggle from './components/ThemeToggle.vue'
import SettingsPanel from './components/SettingsPanel.vue'

const loading = ref(true)
const refreshing = ref(false)
const projects = ref([])
const weekly = ref([])
const quota = ref(null)

// 外观设置（持久化在主进程 userData/settings.json）
const settings = ref({
  theme: 'dark',
  bgImage: '',
  bgBlur: false,
  bgBlurAmount: 12,
  bgMaskOpacity: 0.55,
})
const bgPreview = ref('') // 背景图 data URL
const showSettings = ref(false)

// 主题应用到根元素，驱动 CSS 变量切换
watch(
  () => settings.value.theme,
  (theme) => {
    document.documentElement.dataset.theme = theme
  },
  { immediate: true }
)

// 有背景图时通知全局样式关闭 body 实色底
watch(
  bgPreview,
  (url) => {
    document.documentElement.dataset.bg = url ? 'true' : 'false'
  },
  { immediate: true }
)

const bgBlurStyle = computed(() =>
  settings.value.bgBlur ? { filter: `blur(${settings.value.bgBlurAmount}px)` } : {}
)

let saveTimer = null
function applySettings(patch, { persist = true } = {}) {
  Object.assign(settings.value, patch)
  if (!persist) return
  clearTimeout(saveTimer)
  saveTimer = setTimeout(() => {
    window.kimiAPI.saveSettings({ ...settings.value })
  }, 300)
}

async function refreshBgPreview() {
  bgPreview.value = settings.value.bgImage
    ? (await window.kimiAPI.getBackgroundImageData(settings.value.bgImage)) ?? ''
    : ''
}

async function pickImage() {
  const filePath = await window.kimiAPI.pickBackgroundImage()
  if (!filePath) return
  applySettings({ bgImage: filePath })
  await refreshBgPreview()
}

function clearImage() {
  applySettings({ bgImage: '', bgBlur: false })
  bgPreview.value = ''
}

async function load(isRefresh = false) {
  if (isRefresh) refreshing.value = true
  else loading.value = true
  try {
    const data = await window.kimiAPI.getLaunchData()
    projects.value = data.projects ?? []
    weekly.value = data.weekly ?? []
    quota.value = data.quota ?? null
  } catch (err) {
    quota.value = { ok: false, error: `数据加载失败：${err?.message ?? err}` }
  } finally {
    loading.value = false
    refreshing.value = false
  }
}

onMounted(async () => {
  const saved = await window.kimiAPI.getSettings()
  applySettings(saved, { persist: false })
  await refreshBgPreview()
  load()
})
</script>

<template>
  <!-- 自定义背景图层 -->
  <div v-if="bgPreview" class="bg-layer" aria-hidden="true">
    <img :src="bgPreview" :style="bgBlurStyle" alt="" />
  </div>
  <div
    v-if="bgPreview"
    class="bg-mask"
    :style="{ opacity: settings.bgMaskOpacity }"
    aria-hidden="true"
  ></div>

  <div class="page">
    <header class="topbar">
      <div class="brand">
        <span class="logo" aria-hidden="true"><Terminal :size="20" /></span>
        <div>
          <h1>Kimi VibeCoding</h1>
          <p class="tagline">你的 AI 编程工作台</p>
        </div>
      </div>
      <div class="top-actions">
        <span v-if="quota?.ok && quota.membership" class="badge mono">
          <KeyRound :size="12" aria-hidden="true" />
          {{ quota.membership.replace('LEVEL_', '') }}
        </span>
        <ThemeToggle
          :theme="settings.theme"
          @toggle="applySettings({ theme: settings.theme === 'dark' ? 'light' : 'dark' })"
        />
        <button class="icon-btn" aria-label="外观设置" title="外观设置" @click="showSettings = true">
          <Settings :size="16" aria-hidden="true" />
        </button>
        <button
          class="icon-btn"
          :disabled="loading || refreshing"
          aria-label="刷新数据"
          @click="load(true)"
        >
          <RefreshCw :size="16" :class="{ spin: refreshing }" aria-hidden="true" />
          刷新
        </button>
      </div>
    </header>

    <main class="content">
      <div class="quota-row">
        <QuotaCard
          title="5 小时滚动窗口"
          subtitle="KIMI 5H 剩余量"
          :quota="quota?.ok ? quota.fiveHour : null"
          :loading="loading"
          :unsupported="quota ? !quota.ok && !!quota.unsupported : false"
          :error="quota && !quota.ok ? quota.error : ''"
        >
          <template #icon><Zap :size="20" /></template>
        </QuotaCard>
        <QuotaCard
          title="每周配额"
          subtitle="KIMI 7Days 剩余量"
          :quota="quota?.ok ? quota.weekly : null"
          :loading="loading"
          :unsupported="quota ? !quota.ok && !!quota.unsupported : false"
          :error="quota && !quota.ok ? quota.error : ''"
        >
          <template #icon><CalendarDays :size="20" /></template>
        </QuotaCard>
      </div>

      <div class="main-grid">
        <ProjectList :projects="projects" :loading="loading" class="col-projects" />
        <UsageChart :data="weekly" :loading="loading" :theme="settings.theme" class="col-chart" />
      </div>
    </main>

    <SettingsPanel
      v-if="showSettings"
      :settings="settings"
      :bg-preview="bgPreview"
      @change="applySettings"
      @pick-image="pickImage"
      @clear-image="clearImage"
      @close="showSettings = false"
    />
  </div>
</template>

<style scoped>
.page {
  max-width: 1200px;
  margin: 0 auto;
  padding: 28px 32px 40px;
  display: flex;
  flex-direction: column;
  gap: 24px;
  min-height: 100vh;
}

.topbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}

.brand {
  display: flex;
  align-items: center;
  gap: 14px;
}

.logo {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  border-radius: 12px;
  background: var(--accent-soft);
  border: 1px solid var(--accent-border);
  color: var(--accent);
}

.brand h1 {
  font-size: 22px;
  letter-spacing: -0.02em;
}

.tagline {
  font-size: 13px;
  color: var(--text-muted);
}

.top-actions {
  display: flex;
  align-items: center;
  gap: 12px;
}

.badge {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  padding: 5px 12px;
  border-radius: 999px;
  color: var(--accent);
  background: var(--accent-soft);
  border: 1px solid var(--accent-border);
}

.content {
  display: flex;
  flex-direction: column;
  gap: 20px;
  flex: 1;
  min-height: 0;
}

.quota-row {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 20px;
}

.main-grid {
  display: grid;
  grid-template-columns: 5fr 7fr;
  gap: 20px;
  flex: 1;
  min-height: 0;
}

.col-projects,
.col-chart {
  min-width: 0;
}

@media (max-width: 900px) {
  .page {
    padding: 20px 16px 28px;
  }

  .quota-row,
  .main-grid {
    grid-template-columns: 1fr;
  }
}
</style>
