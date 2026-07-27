<script setup>
import { MessageSquare, Plus, Trash2 } from 'lucide-vue-next'
import { formatRelative } from '../../utils/format.js'

defineProps({
  sessions: { type: Array, default: () => [] },
  activeId: { type: String, default: '' },
})
const emit = defineEmits(['select', 'create', 'delete'])
</script>

<template>
  <div class="session-col">
    <div class="col-head">
      <span class="col-title">会话</span>
      <button class="head-btn" aria-label="新建会话" title="新建会话" @click="emit('create')">
        <Plus :size="15" />
      </button>
    </div>

    <div class="list">
      <div v-if="!sessions.length" class="empty">暂无会话，点击 + 新建</div>
      <div
        v-for="s in sessions"
        :key="s.id"
        class="item"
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
        <button
          class="del"
          :aria-label="`删除会话 ${s.title}`"
          @click.stop="emit('delete', s.id)"
        >
          <Trash2 :size="13" />
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.session-col {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
}

.col-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 12px 8px;
}

.col-title {
  font-size: 12px;
  font-weight: 600;
  color: var(--text-muted);
  letter-spacing: 0.04em;
}

.head-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  border: 1px solid var(--border);
  border-radius: 7px;
  background: transparent;
  color: var(--text-muted);
  cursor: pointer;
  transition:
    color 200ms ease,
    border-color 200ms ease;
}

.head-btn:hover {
  color: var(--accent);
  border-color: var(--accent-border);
}

.list {
  flex: 1;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 0 6px 6px;
}

.item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 9px 8px;
  border-radius: 8px;
  border: 1px solid transparent;
  cursor: pointer;
  transition:
    background-color 150ms ease,
    border-color 150ms ease;
}

.item:hover {
  background: var(--surface-hover);
}

.item.active {
  background: var(--accent-soft);
  border-color: var(--accent-border);
}

.icon {
  color: var(--text-muted);
  flex-shrink: 0;
}

.item.active .icon {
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

.item:hover .del {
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
