<script setup>
import { computed, ref, watch } from 'vue'
import {
  GitBranch,
  RefreshCw,
  ChevronRight,
  ChevronDown,
  PencilLine,
  Undo2,
  Check,
  FileDiff,
  Upload,
} from 'lucide-vue-next'
import { formatRelative } from '../../utils/format.js'
import FilePreviewDialog from './FilePreviewDialog.vue'

// GIT 面板：首个节点为“正在修改的文件”（可撤回 / 提交），其下为提交记录，均可展开查看文件
const props = defineProps({
  project: { type: Object, default: null },
})

const loading = ref(false)
const status = ref(null) // getGitStatus 结果 { ok, branch, changes }
const log = ref(null) // getGitLog 结果 { ok, commits }
const expanded = ref(new Set(['worktree'])) // 默认展开正在修改的文件

const dialog = ref(null) // 'commit' | 'revert' | null
const message = ref('')
const acting = ref(false)
const actionError = ref('')
const pushing = ref(false)
const pushError = ref('')

// 文件预览：{ type: 'worktree'|'commit', path, hash?, shortHash? }
const preview = ref(null)
const openWorktreeFile = (c) => (preview.value = { type: 'worktree', path: c.path })
const openCommitFile = (c, f) =>
  (preview.value = { type: 'commit', hash: c.hash, shortHash: c.shortHash, path: f.path })

async function load() {
  if (!props.project || props.project.missing) {
    status.value = null
    log.value = null
    return
  }
  loading.value = true
  try {
    const [s, l] = await Promise.all([
      window.kimiAPI.getGitStatus(props.project.root),
      window.kimiAPI.getGitLog(props.project.root),
    ])
    status.value = s
    log.value = l
  } finally {
    loading.value = false
  }
}

watch(() => props.project?.id, load, { immediate: true })

const notRepo = computed(() => status.value && !status.value.ok)
const branch = computed(() => (status.value?.ok ? status.value.branch : 'GIT'))
const changes = computed(() => (status.value?.ok ? status.value.changes : []))
const commits = computed(() => (log.value?.ok ? log.value.commits : []))
// 有待推送提交，或当前分支未关联远程但已有本地提交时，提供“推送云端”
const canPush = computed(
  () =>
    !!status.value?.ok &&
    (status.value.ahead > 0 || (!status.value.upstream && commits.value.length > 0))
)

function toggle(key) {
  const next = new Set(expanded.value)
  if (next.has(key)) next.delete(key)
  else next.add(key)
  expanded.value = next
}
const isOpen = (key) => expanded.value.has(key)

// porcelain 状态码 → 展示标签与着色
function tagOf(c) {
  return (c.x + c.y).trim() || '?'
}
const TAG_CLASS = { M: 'mod', A: 'add', D: 'del', R: 'mod', '?': 'new' }
const tagClass = (letter) => TAG_CLASS[letter] ?? 'mod'

function openDialog(type) {
  message.value = ''
  actionError.value = ''
  dialog.value = type
}
function closeDialog() {
  if (!acting.value) dialog.value = null
}

async function doCommit() {
  if (!message.value.trim() || acting.value) return
  acting.value = true
  actionError.value = ''
  const res = await window.kimiAPI.gitCommit(props.project.root, message.value)
  acting.value = false
  if (!res?.ok) {
    actionError.value = res?.error ?? '提交失败'
    return
  }
  dialog.value = null
  await load()
}

async function doRevert() {
  if (acting.value) return
  acting.value = true
  actionError.value = ''
  const res = await window.kimiAPI.gitRevert(props.project.root)
  acting.value = false
  if (!res?.ok) {
    actionError.value = res?.error ?? '撤回失败'
    return
  }
  dialog.value = null
  await load()
}

// 推送本地提交到云端（无上游时自动 push -u origin 当前分支）
async function doPush() {
  if (pushing.value) return
  pushing.value = true
  pushError.value = ''
  const res = await window.kimiAPI.gitPush(props.project.root)
  pushing.value = false
  if (!res?.ok) {
    pushError.value = res?.error ?? '推送失败'
    return
  }
  await load()
}
</script>

<template>
  <div class="panel">
    <div class="sec-head">
      <span class="branch" :title="status?.ok ? `当前分支 ${branch}` : ''">
        <GitBranch :size="12" aria-hidden="true" />
        {{ branch }}
        <!-- VSCode 同款上游同步计数 -->
        <template v-if="status?.ok && status.upstream">
          <span v-if="status.ahead" class="sync ahead mono" title="领先远程的提交数"
            >↑{{ status.ahead }}</span
          >
          <span v-if="status.behind" class="sync behind mono" title="落后远程的提交数"
            >↓{{ status.behind }}</span
          >
        </template>
        <span v-else-if="status?.ok" class="sync noup" title="当前分支尚未关联远程上游"
          >未关联远程</span
        >
      </span>
      <span class="head-actions">
        <button
          v-if="canPush"
          class="head-btn push"
          :disabled="pushing"
          aria-label="推送本地提交到云端"
          title="推送本地提交到云端"
          @click="doPush"
        >
          <Upload :size="13" aria-hidden="true" />
          {{ pushing ? '推送中' : '推送' }}
        </button>
        <button
          class="head-btn"
          :disabled="loading"
          aria-label="刷新 Git 状态"
          title="刷新 Git 状态"
          @click="load"
        >
          <RefreshCw :size="13" :class="{ spin: loading }" aria-hidden="true" />
        </button>
      </span>
    </div>

    <p v-if="pushError" class="push-error" role="alert">{{ pushError }}</p>

    <div class="scroll">
      <div v-if="!status" class="empty">请选择工程</div>
      <div v-else-if="notRepo" class="empty">当前文件夹不是 Git 仓库</div>

      <template v-else>
        <!-- 第一个节点：正在修改的文件 -->
        <div v-if="changes.length" class="entry">
          <div class="row head" role="button" tabindex="0" @click="toggle('worktree')" @keydown.enter="toggle('worktree')">
            <span class="chev" aria-hidden="true">
              <ChevronDown v-if="isOpen('worktree')" :size="13" />
              <ChevronRight v-else :size="13" />
            </span>
            <PencilLine :size="13" class="icon wip" aria-hidden="true" />
            <span class="subject">正在修改的文件</span>
            <span class="count mono">{{ changes.length }}</span>
            <span class="actions" @click.stop>
              <button class="act-btn" title="撤回所有未提交的修改" @click="openDialog('revert')">
                <Undo2 :size="12" aria-hidden="true" /> 撤回
              </button>
              <button class="act-btn primary" title="提交所有修改" @click="openDialog('commit')">
                <Check :size="12" aria-hidden="true" /> 提交
              </button>
            </span>
          </div>
          <div v-if="isOpen('worktree')" class="files">
            <div
              v-for="c in changes"
              :key="c.x + c.y + c.path"
              class="file-row clickable"
              :title="`${c.path}（点击预览）`"
              role="button"
              tabindex="0"
              @click="openWorktreeFile(c)"
              @keydown.enter="openWorktreeFile(c)"
            >
              <span class="tag mono" :class="tagClass(tagOf(c)[0])">{{ tagOf(c) }}</span>
              <span class="path">{{ c.path }}</span>
            </div>
          </div>
        </div>
        <div v-else class="clean">
          <FileDiff :size="14" aria-hidden="true" />
          <span>工作区干净，无未提交修改</span>
        </div>

        <!-- 提交记录 -->
        <div v-if="log?.ok && !commits.length" class="empty">暂无提交记录</div>
        <div v-for="c in commits" :key="c.hash" class="entry">
          <div class="row head" role="button" tabindex="0" @click="toggle(c.hash)" @keydown.enter="toggle(c.hash)">
            <span class="chev" aria-hidden="true">
              <ChevronDown v-if="isOpen(c.hash)" :size="13" />
              <ChevronRight v-else :size="13" />
            </span>
            <!-- 未推送为实色亮点，已推送为灰点 -->
            <span class="dot" :class="{ unpushed: c.unpushed }" aria-hidden="true"></span>
            <div class="meta">
              <p class="subject">{{ c.subject }}</p>
              <p class="sub">
                <span class="mono">{{ c.shortHash }}</span> · {{ c.author }} ·
                {{ formatRelative(c.time) }}
              </p>
            </div>
            <span v-if="c.unpushed" class="push-tag">未推送</span>
            <span v-else class="push-tag cloud" title="已推送到远程">云端</span>
          </div>
          <div v-if="isOpen(c.hash)" class="files">
            <div
              v-for="f in c.files"
              :key="f.status + f.path"
              class="file-row clickable"
              :title="`${f.path}（点击预览该提交版本）`"
              role="button"
              tabindex="0"
              @click="openCommitFile(c, f)"
              @keydown.enter="openCommitFile(c, f)"
            >
              <span class="tag mono" :class="tagClass(f.status)">{{ f.status }}</span>
              <span class="path">{{ f.path }}</span>
            </div>
            <div v-if="!c.files.length" class="file-row none">无文件变更信息</div>
          </div>
        </div>
      </template>
    </div>

    <!-- 文件预览浮窗 -->
    <FilePreviewDialog
      v-if="preview"
      :root="project.root"
      :source="preview"
      @close="preview = null"
      @saved="load"
    />

    <!-- 提交 / 撤回 Dialog -->
    <Teleport to="body">
      <div v-if="dialog" class="overlay" @click.self="closeDialog">
        <div class="dialog card" role="dialog" aria-modal="true">
          <template v-if="dialog === 'commit'">
            <h3 class="dlg-title">提交修改</h3>
            <p class="dlg-sub">将暂存并提交全部 {{ changes.length }} 个修改的文件</p>
            <textarea
              v-model="message"
              class="dlg-input"
              rows="3"
              placeholder="输入提交说明，Enter 提交，Shift+Enter 换行"
              aria-label="提交说明"
              @keydown.enter.exact.prevent="doCommit"
            ></textarea>
            <p v-if="actionError" class="dlg-error" role="alert">{{ actionError }}</p>
            <div class="dlg-actions">
              <button class="btn" :disabled="acting" @click="closeDialog">取消</button>
              <button class="btn primary" :disabled="!message.trim() || acting" @click="doCommit">
                {{ acting ? '提交中…' : '提交' }}
              </button>
            </div>
          </template>
          <template v-else>
            <h3 class="dlg-title">撤回修改</h3>
            <p class="dlg-sub danger-text">
              将丢弃全部 {{ changes.length }} 个未提交的修改（含未跟踪的新文件），此操作不可恢复。
            </p>
            <p v-if="actionError" class="dlg-error" role="alert">{{ actionError }}</p>
            <div class="dlg-actions">
              <button class="btn" :disabled="acting" @click="closeDialog">取消</button>
              <button class="btn danger" :disabled="acting" @click="doRevert">
                {{ acting ? '撤回中…' : '确认撤回' }}
              </button>
            </div>
          </template>
        </div>
      </div>
    </Teleport>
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

/* 节点头：正在修改 / 提交记录共用 */
.row.head {
  display: flex;
  align-items: center;
  gap: 7px;
  min-height: 34px;
  padding: 2px 8px;
  border-radius: 8px;
  cursor: pointer;
  transition: background-color 150ms ease;
}

.row.head:hover {
  background: var(--surface-hover);
}

.chev {
  width: 14px;
  display: inline-flex;
  justify-content: center;
  color: var(--text-muted);
  flex-shrink: 0;
}

.icon.wip {
  color: var(--warning);
  flex-shrink: 0;
}

/* 提交记录的 GIT 点：已推送灰点，未推送实色亮点 */
.dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--text-muted);
  opacity: 0.55;
  flex-shrink: 0;
  margin: 0 3px;
}

.dot.unpushed {
  background: var(--accent);
  opacity: 1;
  box-shadow: 0 0 6px var(--accent-border);
}

/* 推送状态标签 */
.push-tag {
  flex-shrink: 0;
  font-size: 10.5px;
  padding: 1px 7px;
  border-radius: 999px;
  color: var(--accent);
  background: var(--accent-soft);
  border: 1px solid var(--accent-border);
}

.push-tag.cloud {
  color: var(--text-muted);
  background: transparent;
  border-color: var(--border);
}

/* 分支头部同步计数与操作 */
.head-actions {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

.sync {
  font-size: 10.5px;
  padding: 0 4px;
  border-radius: 5px;
}

.sync.ahead {
  color: var(--accent);
}

.sync.behind {
  color: var(--warning);
}

.sync.noup {
  color: var(--text-muted);
  opacity: 0.8;
  font-weight: 400;
}

.head-btn.push {
  width: auto;
  padding: 0 8px;
  gap: 4px;
  font-family: var(--sans);
  font-size: 11.5px;
  color: var(--accent);
  border-color: var(--accent-border);
}

.head-btn.push:hover:not(:disabled) {
  background: var(--accent-soft);
}

.push-error {
  margin: 6px 8px 0;
  padding: 6px 10px;
  border-radius: 7px;
  background: rgba(239, 68, 68, 0.1);
  border: 1px solid rgba(239, 68, 68, 0.35);
  color: #fca5a5;
  font-size: 11.5px;
  word-break: break-all;
  flex-shrink: 0;
}

.subject {
  font-size: 12.5px;
  font-weight: 500;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.meta {
  min-width: 0;
  flex: 1;
}

.sub {
  font-size: 11px;
  color: var(--text-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.count {
  font-size: 11px;
  color: var(--accent);
  background: var(--accent-soft);
  border-radius: 999px;
  padding: 0 7px;
  flex-shrink: 0;
}

/* “正在修改的文件”右侧操作 */
.actions {
  display: inline-flex;
  gap: 6px;
  flex-shrink: 0;
}

.act-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 24px;
  padding: 0 8px;
  border-radius: 7px;
  border: 1px solid var(--border);
  background: transparent;
  color: var(--text-muted);
  font-family: var(--sans);
  font-size: 11.5px;
  cursor: pointer;
  transition:
    color 150ms ease,
    border-color 150ms ease,
    background-color 150ms ease;
}

.act-btn:hover {
  color: var(--danger);
  border-color: rgba(239, 68, 68, 0.4);
  background: rgba(239, 68, 68, 0.1);
}

.act-btn.primary:hover {
  color: var(--accent);
  border-color: var(--accent-border);
  background: var(--accent-soft);
}

/* 展开的文件列表 */
.files {
  display: flex;
  flex-direction: column;
  gap: 1px;
  padding: 2px 0 6px 29px;
}

.file-row {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 26px;
  padding: 0 8px;
  border-radius: 6px;
}

.file-row:hover {
  background: var(--surface-hover);
}

.file-row.clickable {
  cursor: pointer;
}

.file-row.none {
  color: var(--text-muted);
  font-size: 11.5px;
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
  align-items: center;
  gap: 6px;
  padding: 8px 12px;
  color: var(--text-muted);
  font-size: 11.5px;
}

/* Dialog */
.overlay {
  position: fixed;
  inset: 0;
  z-index: 100;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(0, 0, 0, 0.5);
}

.dialog {
  width: min(420px, calc(100vw - 48px));
  padding: 18px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.dlg-title {
  font-size: 15px;
}

.dlg-sub {
  font-size: 12.5px;
  color: var(--text-muted);
}

.danger-text {
  color: var(--danger);
}

.dlg-input {
  resize: none;
  padding: 10px 12px;
  border-radius: 10px;
  border: 1px solid var(--border);
  background: var(--surface-hover);
  color: var(--text);
  font-family: var(--sans);
  font-size: 13px;
  line-height: 1.5;
  outline: none;
  transition: border-color 200ms ease;
}

.dlg-input:focus {
  border-color: var(--accent-border);
}

.dlg-error {
  font-size: 12px;
  color: var(--danger);
}

.dlg-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}

.btn {
  height: 32px;
  padding: 0 14px;
  border-radius: 8px;
  border: 1px solid var(--border);
  background: transparent;
  color: var(--text);
  font-family: var(--sans);
  font-size: 12.5px;
  cursor: pointer;
  transition:
    border-color 150ms ease,
    color 150ms ease,
    background-color 150ms ease,
    opacity 150ms ease;
}

.btn:hover:not(:disabled) {
  border-color: var(--accent-border);
  color: var(--accent);
}

.btn.primary {
  border: none;
  background: linear-gradient(135deg, var(--accent), var(--accent-2));
  color: #fff;
}

.btn.primary:hover:not(:disabled) {
  color: #fff;
  opacity: 0.9;
}

.btn.danger {
  border: none;
  background: var(--danger);
  color: #fff;
}

.btn.danger:hover:not(:disabled) {
  color: #fff;
  opacity: 0.9;
}

.btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
</style>
