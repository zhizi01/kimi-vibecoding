<script setup>
import { ref } from 'vue'
import { RouterLink } from 'vue-router'
import { ArrowLeft, Palette, Image, Info, Terminal, KeyRound } from 'lucide-vue-next'
import AppearanceSection from '../components/AppearanceSection.vue'
import BackgroundSection from '../components/BackgroundSection.vue'
import AuthSection from '../components/AuthSection.vue'

const sections = [
  { id: 'appearance', name: '外观', icon: Palette, desc: '主题与配色' },
  { id: 'background', name: '背景', icon: Image, desc: '图片与效果' },
  { id: 'auth', name: '授权', icon: KeyRound, desc: 'API 端点与密钥' },
  { id: 'about', name: '关于', icon: Info, desc: '版本信息' },
]

const active = ref('appearance')
const versions = window.electronAPI?.versions ?? {}
</script>

<template>
  <div class="page">
    <header class="topbar">
      <div class="brand">
        <RouterLink to="/" class="back-btn" aria-label="返回启动页" title="返回启动页">
          <ArrowLeft :size="18" />
        </RouterLink>
        <span class="logo" aria-hidden="true"><Terminal :size="20" /></span>
        <div>
          <h1>设置</h1>
          <p class="tagline">外观与个性化</p>
        </div>
      </div>
    </header>

    <div class="layout">
      <!-- 左侧：设置目录 -->
      <nav class="card catalog" aria-label="设置目录">
        <button
          v-for="s in sections"
          :key="s.id"
          class="catalog-item"
          :class="{ active: active === s.id }"
          :aria-current="active === s.id ? 'page' : undefined"
          @click="active = s.id"
        >
          <span class="catalog-icon" aria-hidden="true"><component :is="s.icon" :size="17" /></span>
          <span class="catalog-text">
            <span class="catalog-name">{{ s.name }}</span>
            <span class="catalog-desc">{{ s.desc }}</span>
          </span>
        </button>
      </nav>

      <!-- 右侧：设置功能区 -->
      <main class="card content">
        <AppearanceSection v-if="active === 'appearance'" />
        <BackgroundSection v-else-if="active === 'background'" />
        <AuthSection v-else-if="active === 'auth'" />
        <div v-else class="about">
          <header class="section-head">
            <h2>关于</h2>
            <p class="section-desc">Kimi VibeCoding 启动台</p>
          </header>
          <ul class="version-list mono">
            <li><span>Electron</span><span>{{ versions.electron ?? '—' }}</span></li>
            <li><span>Chromium</span><span>{{ versions.chrome ?? '—' }}</span></li>
            <li><span>Node.js</span><span>{{ versions.node ?? '—' }}</span></li>
          </ul>
        </div>
      </main>
    </div>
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
}

.brand {
  display: flex;
  align-items: center;
  gap: 14px;
}

.back-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  border-radius: 12px;
  border: 1px solid var(--border);
  background: var(--surface);
  color: var(--text);
  transition:
    border-color 200ms ease,
    color 200ms ease;
}

.back-btn:hover {
  border-color: var(--accent-border);
  color: var(--accent);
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

.layout {
  display: grid;
  grid-template-columns: 260px 1fr;
  gap: 20px;
  align-items: start;
}

.catalog {
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 4px;
  position: sticky;
  top: 28px;
}

.catalog-item {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px;
  border: 1px solid transparent;
  border-radius: 10px;
  background: transparent;
  color: var(--text);
  font-family: var(--sans);
  text-align: left;
  cursor: pointer;
  transition:
    background-color 200ms ease,
    border-color 200ms ease;
}

.catalog-item:hover {
  background: var(--surface-hover);
}

.catalog-item.active {
  background: var(--accent-soft);
  border-color: var(--accent-border);
}

.catalog-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  border-radius: 8px;
  background: var(--surface-hover);
  color: var(--text-muted);
  flex-shrink: 0;
  transition:
    background-color 200ms ease,
    color 200ms ease;
}

.catalog-item.active .catalog-icon {
  background: var(--accent-soft);
  color: var(--accent);
}

.catalog-text {
  display: flex;
  flex-direction: column;
}

.catalog-name {
  font-size: 14px;
  font-weight: 600;
}

.catalog-desc {
  font-size: 12px;
  color: var(--text-muted);
}

.content {
  padding: 26px 28px;
  min-height: 420px;
}

.about {
  display: flex;
  flex-direction: column;
  gap: 20px;
}

.section-head h2 {
  font-size: 18px;
}

.section-desc {
  font-size: 13px;
  color: var(--text-muted);
  margin-top: 4px;
}

.version-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  max-width: 360px;
}

.version-list li {
  display: flex;
  justify-content: space-between;
  padding: 10px 0;
  border-bottom: 1px solid var(--border);
  font-size: 13px;
  color: var(--text-muted);
}

.version-list li:last-child {
  border-bottom: none;
}

@media (max-width: 900px) {
  .page {
    padding: 20px 16px 28px;
  }

  .layout {
    grid-template-columns: 1fr;
  }

  .catalog {
    position: static;
    flex-direction: row;
  }

  .catalog-item {
    flex: 1;
  }
}
</style>
