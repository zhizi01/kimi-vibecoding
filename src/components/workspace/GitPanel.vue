<script setup>
import { ref, watch } from 'vue'
import { GitBranch, RefreshCw, FileDiff } from 'lucide-vue-next'

// 当前工程的 Git 工作区概览：分支 + 变更文件（只读）
const props = defineProps({
  project: { type: Object, default: null },
})

const loading = ref(false)
const result = ref(null) // { ok, branch, changes } | { ok: false, reason }

async function load() {
  if (!props.project || props.project.missing) {
    result.value = null
    return
  }
  loading.value = true
  try {
    result.value = await window.kimiAPI.getGitStatus(props.project.root)
  } finally {
    loading.value = false
  }
}

watch(() => props.project?.id, load, { immediate: true })

// porcelain 状态码 → 展示标签与着色
function tagOf(c) {
  return (c.x + c.y).trim() || '?'
}
const TAG_CLASS = { M: 'mod', A: 'add', D: 'del', R: 'mod', '?': 'new' }
function tagClass(c) {
  return TAG_CLASS[tagOf(c)[0]] ?? 'mod'
}
</script>

<template>
  <div class="panel">
    <div class="sec-head">
      <span class="branch" :title="result?.ok ? `当前分支 ${result.branch}` : ''">
        <GitBranch :size="12" aria-hidden="true" />
        {{ result?.ok ? result.branch : 'GIT' }}
      </span>
      <button
        class="head-btn"
        :disabled="loading"
        aria-label="刷新 Git 状态"
        title="刷新 Git 状态"
        @click="load"
      >
        <RefreshCw :size="13" :class="{ spin: loading }" aria-hidden="true" />
      </button>
    </div>

    <div class="scroll">
      <div v-if="!result" class="empty">请选择工程</div>
      <div v-else-if="!result.ok" class="empty">当前文件夹不是 Git 仓库</div>
      <div v-else-if="!result.changes.length" class="empty clean">
        <FileDiff :size="20" aria-hidden="true" />
        <p>工作区干净，无变更</p>
      </div>
      <div v-for="c in result.ok ? result.changes : []" :key="c.x + c.y + c.path" class="row" :title="c.path">
        <span class="tag mono" :class="tagClass(c)">{{ tagOf(c) }}</span>
        <span class="path">{{ c.path }}</span>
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
  border-bottom: 1px solid var(--border);
  flex-shrink: 0;
}

.branch {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
  font-size: 11px;
  font-weight: 600;
  color: var(--accent);
  letter-spacing: 0.04em;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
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

.head-btn:hover:not(:disabled) {
  color: var(--accent);
  border-color: var(--accent-border);
}

.head-btn:disabled {
  opacity: 0.6;
}

.spin {
  animation: spin 900ms linear infinite;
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
  min-height: 28px;
  padding: 0 8px;
  border-radius: 7px;
}

.row:hover {
  background: var(--surface-hover);
}

.tag {
  flex-shrink: 0;
  min-width: 20px;
  text-align: center;
  font-size: 10.5px;
  font-weight: 600;
  padding: 1px 4px;
  border-radius: 5px;
}

.tag.mod {
  color: var(--warning);
  background: rgba(245, 158, 11, 0.12);
}

.tag.add,
.tag.new {
  color: var(--accent);
  background: var(--accent-soft);
}

.tag.del {
  color: var(--danger);
  background: rgba(239, 68, 68, 0.12);
}

.path {
  min-width: 0;
  font-size: 12px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.empty {
  padding: 24px 12px;
  text-align: center;
  color: var(--text-muted);
  font-size: 12px;
}

.clean {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
}
</style>
