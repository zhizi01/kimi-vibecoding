<script setup>
import { FolderGit2 } from 'lucide-vue-next'

// 工程平铺列表：点击选中，硬盘上已不存在的工程置灰并标记“丢失”
defineProps({
  projects: { type: Array, default: () => [] },
  activeId: { type: String, default: '' },
})
const emit = defineEmits(['select'])
</script>

<template>
  <div class="panel">
    <div class="sec-head">
      <span>工程</span>
      <span v-if="projects.length" class="count mono">{{ projects.length }}</span>
    </div>
    <div class="scroll">
      <div v-if="!projects.length" class="empty">暂无工程，请从启动页添加</div>
      <button
        v-for="p in projects"
        :key="p.id"
        class="row"
        :class="{ active: p.id === activeId, missing: p.missing }"
        :title="p.missing ? `${p.root}（文件夹已不存在）` : p.root"
        @click="emit('select', p)"
      >
        <FolderGit2 :size="15" class="icon" aria-hidden="true" />
        <div class="meta">
          <p class="name">{{ p.name }}</p>
          <p class="path">{{ p.root }}</p>
        </div>
        <span v-if="p.missing" class="lost">丢失</span>
      </button>
    </div>
  </div>
</template>

<style scoped>
.panel {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
}

.sec-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 12px;
  font-size: 11px;
  font-weight: 600;
  color: var(--text-muted);
  letter-spacing: 0.08em;
  border-bottom: 1px solid var(--border);
  flex-shrink: 0;
}

.count {
  color: var(--accent);
}

.scroll {
  flex: 1;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 6px;
}

.row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px;
  border: 1px solid transparent;
  border-radius: 8px;
  background: transparent;
  color: var(--text);
  font-family: var(--sans);
  text-align: left;
  cursor: pointer;
  transition:
    background-color 150ms ease,
    border-color 150ms ease;
}

.row:hover {
  background: var(--surface-hover);
}

.row.active {
  background: var(--accent-soft);
  border-color: var(--accent-border);
}

/* 硬盘上已不存在的工程置灰 */
.row.missing {
  opacity: 0.45;
  filter: grayscale(1);
}

.icon {
  color: var(--text-muted);
  flex-shrink: 0;
}

.row.active .icon {
  color: var(--accent);
}

.meta {
  min-width: 0;
  flex: 1;
}

.name {
  font-size: 12.5px;
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.path {
  font-size: 11px;
  color: var(--text-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.lost {
  flex-shrink: 0;
  font-size: 10.5px;
  padding: 1px 6px;
  border-radius: 999px;
  border: 1px solid var(--border);
  color: var(--text-muted);
}

.empty {
  padding: 24px 12px;
  text-align: center;
  color: var(--text-muted);
  font-size: 12px;
}
</style>
