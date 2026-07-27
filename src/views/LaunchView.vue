<script setup>
import { onMounted, ref } from 'vue'
import { RouterLink } from 'vue-router'
import { RefreshCw, Zap, CalendarDays, Terminal, KeyRound, Settings } from 'lucide-vue-next'
import QuotaCard from '../components/QuotaCard.vue'
import ProjectList from '../components/ProjectList.vue'
import UsageChart from '../components/UsageChart.vue'
import ThemeToggle from '../components/ThemeToggle.vue'
import { useSettings } from '../composables/useSettings.js'

const { settings, apply } = useSettings()

const loading = ref(true)
const refreshing = ref(false)
const projects = ref([])
const weekly = ref([])
const quota = ref(null)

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

async function addProject() {
  const id = await window.kimiAPI.addProject()
  if (id) await load(true)
}

async function removeProject(id) {
  await window.kimiAPI.removeProject(id)
  await load(true)
}

onMounted(() => load())
</script>

<template>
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
          @toggle="apply({ theme: settings.theme === 'dark' ? 'light' : 'dark' })"
        />
        <RouterLink to="/settings" class="icon-btn" aria-label="外观设置" title="外观设置">
          <Settings :size="16" aria-hidden="true" />
        </RouterLink>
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
        <ProjectList
          :projects="projects"
          :loading="loading"
          class="col-projects"
          @add="addProject"
          @remove="removeProject"
        />
        <UsageChart
          :data="weekly"
          :loading="loading"
          :theme="settings.theme"
          :scheme="settings.scheme"
          class="col-chart"
        />
      </div>
    </main>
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
  background: linear-gradient(135deg, var(--accent-soft), transparent);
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
  gap: 10px;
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
