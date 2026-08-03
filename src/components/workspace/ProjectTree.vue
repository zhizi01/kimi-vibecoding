<script setup>
import { ref } from 'vue'
import { RouterLink } from 'vue-router'
import {
  ArrowLeft,
  FolderGit2,
  MessageSquare,
  Plus,
  Trash2,
  ChevronRight,
  ChevronDown,
} from 'lucide-vue-next'
import { formatRelative } from '../../utils/format.js'

// 工程与会话合并树：一个工程下展示其全部会话；硬盘上已不存在的工程置灰，会话仍可查阅
defineProps({
  projects: { type: Array, default: () => [] }, // [{ id, name, root, missing }]
  sessionsMap: { type: Object, default: () => ({}) }, // { [projectId]: [sessionMeta] }
  activeProjectId: { type: String, default: '' },
  activeSessionId: { type: String, default: '' },
})
const emit = defineEmits(['select-project', 'select-session', 'create-session', 'delete-session'])

// 折叠集合：默认全部展开，chevron 切换；点击工程行自动展开
const collapsed = ref(new Set())
const isCollapsed = (id) => collapsed.value.has(id)
function toggle(id) {
  const next = new Set(collapsed.value)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  collapsed.value = next
}
function onProjectClick(p) {
  emit('select-project', p)
  if (isCollapsed(p.id)) toggle(p.id)
}
</script>

<template>
  <div class="tree">
    <div class="col-head">
      <RouterLink to="/" class="back" aria-label="返回启动页" title="返回启动页">
        <ArrowLeft :size="15" />
      </RouterLink>
      <span class="col-title">工程 / 会话</span>
    </div>

    <div class="groups">
      <div v-for="p in projects" :key="p.id" class="group">
        <!-- 工程行 -->
        <div
          class="p-row"
          :class="{ active: p.id === activeProjectId, missing: p.missing }"
          role="button"
          tabindex="0"
          :title="p.missing ? `${p.root}（文件夹已不存在）` : p.root"
          @click="onProjectClick(p)"
          @keydown.enter="onProjectClick(p)"
        >
          <span class="chev" aria-hidden="true" @click.stop="toggle(p.id)">
            <ChevronDown v-if="!isCollapsed(p.id)" :size="13" />
            <ChevronRight v-else :size="13" />
          </span>
          <FolderGit2 :size="14" class="p-icon" aria-hidden="true" />
          <span class="pname">{{ p.name }}</span>
          <button
            v-if="!p.missing"
            class="row-btn"
            :aria-label="`在 ${p.name} 新建会话`"
            :title="`在 ${p.name} 新建会话`"
            @click.stop="emit('create-session', p)"
          >
            <Plus :size="13" />
          </button>
        </div>

        <!-- 会话列表 -->
        <div v-if="!isCollapsed(p.id)" class="s-list">
          <div v-if="!(sessionsMap[p.id] ?? []).length" class="s-empty">无会话</div>
          <div
            v-for="s in sessionsMap[p.id] ?? []"
            :key="s.id"
            class="s-row"
            :class="{ active: s.id === activeSessionId }"
            role="button"
            tabindex="0"
            @click="emit('select-session', p, s.id)"
            @keydown.enter="emit('select-session', p, s.id)"
          >
            <MessageSquare :size="13" class="s-icon" aria-hidden="true" />
            <div class="s-meta">
              <p class="s-title">{{ s.title }}</p>
              <p class="s-sub">{{ s.messageCount }} 条 · {{ formatRelative(s.updatedAt) }}</p>
            </div>
            <button
              class="row-btn del"
              :aria-label="`删除会话 ${s.title}`"
              @click.stop="emit('delete-session', p, s.id)"
            >
              <Trash2 :size="13" />
            </button>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.tree {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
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

.groups {
  flex: 1;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 6px;
}

/* 工程行 */
.p-row {
  display: flex;
  align-items: center;
  gap: 6px;
  min-height: 32px;
  padding: 0 8px;
  border-radius: 8px;
  border: 1px solid transparent;
  color: var(--text);
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;
  transition:
    background-color 150ms ease,
    border-color 150ms ease;
}

.p-row:hover {
  background: var(--surface-hover);
}

.p-row.active {
  background: var(--accent-soft);
  border-color: var(--accent-border);
}

/* 硬盘上已不存在的工程置灰，会话历史仍可查阅 */
.p-row.missing {
  opacity: 0.45;
  filter: grayscale(1);
}

.chev {
  width: 16px;
  display: inline-flex;
  justify-content: center;
  align-items: center;
  color: var(--text-muted);
  flex-shrink: 0;
}

.p-icon {
  color: var(--text-muted);
  flex-shrink: 0;
}

.p-row.active .p-icon {
  color: var(--accent);
}

.pname {
  flex: 1;
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* 行内按钮：新建会话 / 删除会话，悬停所在行时显示 */
.row-btn {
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

.p-row:hover .row-btn,
.s-row:hover .row-btn {
  display: inline-flex;
}

.row-btn:hover {
  color: var(--accent);
  background: var(--accent-soft);
}

.row-btn.del:hover {
  color: var(--danger);
  background: rgba(239, 68, 68, 0.12);
}

/* 会话列表：相对工程行缩进 */
.s-list {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 2px 0 6px 22px;
}

.s-empty {
  padding: 4px 8px;
  color: var(--text-muted);
  font-size: 11.5px;
  opacity: 0.8;
}

.s-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 8px;
  border-radius: 8px;
  border: 1px solid transparent;
  cursor: pointer;
  transition:
    background-color 150ms ease,
    border-color 150ms ease;
}

.s-row:hover {
  background: var(--surface-hover);
}

.s-row.active {
  background: var(--accent-soft);
  border-color: var(--accent-border);
}

.s-icon {
  color: var(--text-muted);
  flex-shrink: 0;
}

.s-row.active .s-icon {
  color: var(--accent);
}

.s-meta {
  min-width: 0;
  flex: 1;
}

.s-title {
  font-size: 12.5px;
  font-weight: 500;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.s-sub {
  font-size: 11px;
  color: var(--text-muted);
}
</style>
