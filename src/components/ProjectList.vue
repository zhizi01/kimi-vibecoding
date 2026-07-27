<script setup>
import { FolderGit2, Clock, FolderPlus, X } from 'lucide-vue-next'
import { formatTokens, formatRelative } from '../utils/format.js'

defineProps({
  projects: { type: Array, default: () => [] },
  loading: { type: Boolean, default: false },
})
const emit = defineEmits(['add', 'remove', 'open'])
</script>

<template>
  <section class="card project-panel" aria-label="最近项目">
    <header class="panel-head">
      <h2>最近项目</h2>
      <span v-if="projects.length" class="count mono">{{ projects.length }}</span>
      <button class="add-btn" aria-label="添加项目" @click="emit('add')">
        <FolderPlus :size="14" aria-hidden="true" /> 添加项目
      </button>
    </header>

    <div v-if="loading" class="list" aria-busy="true">
      <div v-for="i in 3" :key="i" class="sk-row"></div>
    </div>

    <div v-else-if="!projects.length" class="empty">
      <FolderGit2 :size="28" aria-hidden="true" />
      <p>还没有项目</p>
      <p class="hint">点击右上角「添加项目」选择项目文件夹，Tokens 与代码行数将按本软件内的 API 实际使用统计</p>
    </div>

    <ul v-else class="list">
      <li
        v-for="p in projects"
        :key="p.id"
        class="row clickable"
        tabindex="0"
        :title="p.root"
        @click="emit('open', p.id)"
        @keydown.enter="emit('open', p.id)"
      >
        <span class="folder" aria-hidden="true"><FolderGit2 :size="18" /></span>
        <div class="meta">
          <p class="name">{{ p.name }}</p>
          <p class="path mono">{{ p.root }}</p>
        </div>
        <div class="stats">
          <span class="tokens mono">{{ formatTokens(p.totalTokens) }} tokens</span>
          <span class="sub">
            <Clock :size="12" aria-hidden="true" /> {{ formatRelative(p.lastActive) }}
          </span>
        </div>
        <button class="remove-btn" :aria-label="`移除项目 ${p.name}`" @click.stop="emit('remove', p.id)">
          <X :size="14" />
        </button>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.project-panel {
  padding: 20px 22px;
  display: flex;
  flex-direction: column;
  min-height: 0;
}

.panel-head {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 14px;
}

.panel-head h2 {
  font-size: 16px;
  flex: 1;
}

.count {
  font-size: 12px;
  color: var(--accent);
  background: var(--accent-soft);
  border-radius: 999px;
  padding: 1px 10px;
}

.add-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 32px;
  padding: 0 12px;
  border-radius: 8px;
  border: 1px solid var(--border);
  background: transparent;
  color: var(--text-muted);
  font-family: var(--sans);
  font-size: 12px;
  cursor: pointer;
  transition:
    border-color 200ms ease,
    color 200ms ease,
    background-color 200ms ease;
}

.add-btn:hover {
  color: var(--accent);
  border-color: var(--accent-border);
  background: var(--accent-soft);
}

.list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  overflow-y: auto;
  margin: 0;
  padding: 0;
  list-style: none;
  /* 最多 10 行，超出后卡片内滚动（行高 62px + 8px 间距） */
  max-height: 692px;
}

.row {
  position: relative;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 14px;
  border: 1px solid var(--border);
  border-radius: 10px;
}

.folder {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  flex-shrink: 0;
  border-radius: 8px;
  background: var(--info-soft);
  color: var(--info);
}

.meta {
  min-width: 0;
  flex: 1;
}

.name {
  font-weight: 600;
  font-size: 14px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.path {
  font-size: 12px;
  color: var(--text-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.stats {
  text-align: right;
  flex-shrink: 0;
}

.tokens {
  display: block;
  font-size: 14px;
  font-weight: 600;
  color: var(--accent);
}

.sub {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 5px;
  font-size: 12px;
  color: var(--text-muted);
}

.remove-btn {
  display: none;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--text-muted);
  cursor: pointer;
  flex-shrink: 0;
  transition:
    background-color 200ms ease,
    color 200ms ease;
}

.row:hover .remove-btn,
.row:focus-within .remove-btn {
  display: inline-flex;
}

.remove-btn:hover {
  color: var(--danger);
  background: rgba(239, 68, 68, 0.12);
}

.empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding: 40px 20px;
  color: var(--text-muted);
  text-align: center;
}

.hint {
  font-size: 12px;
  max-width: 320px;
}

.sk-row {
  height: 62px;
  border-radius: 10px;
  background: linear-gradient(90deg, var(--border) 25%, var(--surface-hover) 50%, var(--border) 75%);
  background-size: 200% 100%;
  animation: shimmer 1.4s infinite;
}

@keyframes shimmer {
  to {
    background-position: -200% 0;
  }
}
</style>
