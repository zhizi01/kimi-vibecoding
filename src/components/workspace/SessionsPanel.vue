<script setup>
import { MessageSquare, Plus, Trash2 } from 'lucide-vue-next'
import { formatRelative } from '../../utils/format.js'

// 当前工程的会话平铺列表；工程已丢失时会话历史仍可查阅（只读，不新建）
defineProps({
  project: { type: Object, default: null },
  sessions: { type: Array, default: () => [] },
  activeId: { type: String, default: '' },
})
const emit = defineEmits(['select', 'create', 'delete'])
</script>

<template>
  <div class="panel">
    <div class="sec-head">
      <span class="ctx" :title="project?.root">{{ project?.name ?? '未选择工程' }}</span>
      <button
        v-if="project && !project.missing"
        class="head-btn"
        aria-label="新建会话"
        title="新建会话"
        @click="emit('create')"
      >
        <Plus :size="15" />
      </button>
    </div>

    <div class="scroll">
      <div v-if="!project" class="empty">请先在「工程」中选择一个工程</div>
      <div v-else-if="!sessions.length" class="empty">
        {{ project.missing ? '该工程无会话记录' : '暂无会话，点击右上角 + 新建' }}
      </div>
      <div
        v-for="s in sessions"
        :key="s.id"
        class="row"
        :class="{ active: s.id === activeId }"
        role="button"
        tabindex="0"
        @click="emit('select', s.id)"
        @keydown.enter="emit('select', s.id)"
      >
        <MessageSquare :size="13" class="icon" aria-hidden="true" />
        <div class="meta">
          <p class="title">{{ s.title }}</p>
          <p class="sub">{{ s.messageCount }} 条 · {{ formatRelative(s.updatedAt) }}</p>
        </div>
        <button class="del" :aria-label="`删除会话 ${s.title}`" @click.stop="emit('delete', s.id)">
          <Trash2 :size="13" />
        </button>
      </div>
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
  gap: 8px;
  padding: 8px 12px;
  font-size: 11px;
  font-weight: 600;
  color: var(--text-muted);
  letter-spacing: 0.08em;
  border-bottom: 1px solid var(--border);
  flex-shrink: 0;
}

.ctx {
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  text-transform: uppercase;
}

.head-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  border: 1px solid var(--border);
  border-radius: 7px;
  background: transparent;
  color: var(--text-muted);
  cursor: pointer;
  flex-shrink: 0;
  transition:
    color 200ms ease,
    border-color 200ms ease;
}

.head-btn:hover {
  color: var(--accent);
  border-color: var(--accent-border);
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
  border-radius: 8px;
  border: 1px solid transparent;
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

.title {
  font-size: 12.5px;
  font-weight: 500;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.sub {
  font-size: 11px;
  color: var(--text-muted);
}

.del {
  display: none;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--text-muted);
  cursor: pointer;
  flex-shrink: 0;
}

.row:hover .del {
  display: inline-flex;
}

.del:hover {
  color: var(--danger);
  background: rgba(239, 68, 68, 0.12);
}

.empty {
  padding: 24px 12px;
  text-align: center;
  color: var(--text-muted);
  font-size: 12px;
}
</style>
