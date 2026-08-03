<script setup>
import { computed, nextTick, onMounted, onBeforeUnmount, ref } from 'vue'
import * as monaco from 'monaco-editor'
import editorWorker from 'monaco-editor/editor/editor.worker.js?worker'
import { X, Pin, Save, LoaderCircle } from 'lucide-vue-next'
import { useSettings } from '../../composables/useSettings.js'

// Monaco worker（基础编辑功能），仅需注册一次
self.MonacoEnvironment = self.MonacoEnvironment ?? { getWorker: () => new editorWorker() }

// 文件预览浮窗：Monaco 代码预览（未提交文件可编辑保存），图片 / 视频直接预览；可拖动、固定、缩放
const props = defineProps({
  root: { type: String, required: true },
  source: { type: Object, required: true }, // { type: 'worktree'|'commit', path, hash?, shortHash? }
})
const emit = defineEmits(['close', 'saved'])

const { settings } = useSettings()

const loading = ref(true)
const loadError = ref('')
const saveError = ref('')
const file = ref(null) // { kind: 'text'|'image'|'video', name, content?|dataUrl? }
const dirty = ref(false)
const saving = ref(false)
const pinned = ref(false)

const editorEl = ref(null)
let editor = null
let model = null

// 未提交的文本文件可再次编辑
const editable = computed(() => props.source.type === 'worktree' && file.value?.kind === 'text')

// 扩展名 → Monaco 语言（从其内置语言表动态匹配）
function langOf(name) {
  const m = /\.[^./\\]+$/.exec(name ?? '')
  if (!m) return 'plaintext'
  const ext = m[0].toLowerCase()
  for (const l of monaco.languages.getLanguages()) {
    if (l.extensions?.includes(ext)) return l.id
  }
  return 'plaintext'
}

function disposeEditor() {
  editor?.dispose()
  model?.dispose()
  editor = null
  model = null
}

function createEditor(content) {
  disposeEditor()
  if (!editorEl.value) return
  model = monaco.editor.createModel(content, langOf(props.source.path))
  editor = monaco.editor.create(editorEl.value, {
    model,
    readOnly: !editable.value,
    theme: settings.theme === 'dark' ? 'vs-dark' : 'vs',
    automaticLayout: true,
    minimap: { enabled: false },
    fontSize: 12.5,
    scrollBeyondLastLine: false,
    padding: { top: 8 },
  })
  if (editable.value) {
    model.onDidChangeContent(() => {
      dirty.value = true
    })
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, save)
  }
}

async function load() {
  loading.value = true
  loadError.value = ''
  const res =
    props.source.type === 'worktree'
      ? await window.kimiAPI.readWorkFile(props.root, props.source.path)
      : await window.kimiAPI.showCommittedFile(props.root, props.source.hash, props.source.path)
  loading.value = false
  if (!res?.ok) {
    loadError.value = res?.error ?? '读取失败'
    return
  }
  file.value = res
  if (res.kind === 'text') {
    await nextTick()
    createEditor(res.content)
  }
}

async function save() {
  if (!editable.value || saving.value || !editor) return
  saving.value = true
  saveError.value = ''
  const res = await window.kimiAPI.writeWorkFile(props.root, props.source.path, editor.getValue())
  saving.value = false
  if (!res?.ok) {
    saveError.value = res?.error ?? '保存失败'
    return
  }
  dirty.value = false
  emit('saved')
}

/* ===== 浮窗：拖动 / 缩放 / 固定 ===== */
const clamp = (v, min, max) => Math.min(max, Math.max(min, v))
const W0 = clamp(Math.round(window.innerWidth * 0.62), 480, 860)
const H0 = clamp(Math.round(window.innerHeight * 0.68), 360, 640)
const pos = ref({ x: Math.round((window.innerWidth - W0) / 2), y: Math.round((window.innerHeight - H0) / 2) })
const size = ref({ w: W0, h: H0 })

function trackPointer(onMove) {
  const up = () => {
    window.removeEventListener('pointermove', onMove)
    window.removeEventListener('pointerup', up)
  }
  window.addEventListener('pointermove', onMove)
  window.addEventListener('pointerup', up)
}

function startDrag(e) {
  if (e.button !== 0 || e.target.closest('button')) return
  const off = { x: e.clientX - pos.value.x, y: e.clientY - pos.value.y }
  trackPointer((ev) => {
    pos.value = {
      x: clamp(ev.clientX - off.x, -size.value.w + 120, window.innerWidth - 80),
      y: clamp(ev.clientY - off.y, 0, window.innerHeight - 42),
    }
  })
}

function startResize(e) {
  if (e.button !== 0) return
  const start = { x: e.clientX, y: e.clientY, w: size.value.w, h: size.value.h }
  trackPointer((ev) => {
    size.value = {
      w: clamp(start.w + ev.clientX - start.x, 400, window.innerWidth - 16),
      h: clamp(start.h + ev.clientY - start.y, 280, window.innerHeight - 16),
    }
  })
}

function onKey(e) {
  if (e.key === 'Escape') emit('close')
}

onMounted(() => {
  load()
  window.addEventListener('keydown', onKey)
})
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKey)
  disposeEditor()
})
</script>

<template>
  <Teleport to="body">
    <!-- 固定后遮罩消失且不再拦截点击，可操作背后的界面 -->
    <div class="preview-overlay" :class="{ pinned }" @click.self="!pinned && emit('close')">
      <div
        class="preview card"
        :style="{ left: pos.x + 'px', top: pos.y + 'px', width: size.w + 'px', height: size.h + 'px' }"
      >
        <header class="pv-head" @pointerdown="startDrag">
          <span class="pv-badge" :class="source.type">
            {{ source.type === 'worktree' ? '未提交' : source.shortHash }}
          </span>
          <span class="pv-name" :title="source.path">{{ file?.name ?? source.path }}</span>
          <span v-if="editable && dirty" class="pv-dirty" title="有未保存的修改"></span>
          <span class="pv-actions" @pointerdown.stop>
            <span v-if="saveError" class="pv-save-err">{{ saveError }}</span>
            <button
              v-if="editable"
              class="pv-btn save"
              :disabled="!dirty || saving"
              title="保存修改（Ctrl+S）"
              @click="save"
            >
              <Save :size="13" aria-hidden="true" /> {{ saving ? '保存中' : '保存' }}
            </button>
            <button
              class="pv-btn"
              :class="{ on: pinned }"
              :title="pinned ? '取消固定' : '固定窗口（点击外部不关闭）'"
              :aria-pressed="pinned"
              @click="pinned = !pinned"
            >
              <Pin :size="14" aria-hidden="true" />
            </button>
            <button class="pv-btn" title="关闭（Esc）" aria-label="关闭预览" @click="emit('close')">
              <X :size="14" aria-hidden="true" />
            </button>
          </span>
        </header>

        <div class="pv-body">
          <div v-if="loading" class="pv-state">
            <LoaderCircle :size="18" class="spin" aria-hidden="true" />
            <span>加载中…</span>
          </div>
          <div v-else-if="loadError" class="pv-state err">{{ loadError }}</div>
          <template v-else-if="file">
            <div v-if="file.kind === 'text'" ref="editorEl" class="pv-editor"></div>
            <img v-else-if="file.kind === 'image'" class="pv-media" :src="file.dataUrl" :alt="file.name" />
            <video
              v-else-if="file.kind === 'video'"
              class="pv-media"
              :src="file.dataUrl"
              controls
            ></video>
          </template>
        </div>

        <span class="pv-resize" aria-hidden="true" @pointerdown.stop.prevent="startResize"></span>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.preview-overlay {
  position: fixed;
  inset: 0;
  z-index: 120;
  background: rgba(0, 0, 0, 0.45);
}

/* 固定：遮罩退场且不拦截指针，浮窗保持在最前 */
.preview-overlay.pinned {
  background: transparent;
  pointer-events: none;
}

.preview {
  position: absolute;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  pointer-events: auto;
}

/* 头部拖动区 */
.pv-head {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 10px;
  border-bottom: 1px solid var(--border);
  cursor: move;
  user-select: none;
  flex-shrink: 0;
}

.pv-badge {
  flex-shrink: 0;
  font-size: 10.5px;
  font-weight: 600;
  padding: 1px 7px;
  border-radius: 999px;
}

.pv-badge.worktree {
  color: var(--warning);
  background: rgba(245, 158, 11, 0.12);
  border: 1px solid rgba(245, 158, 11, 0.35);
}

.pv-badge.commit {
  font-family: var(--mono);
  color: var(--text-muted);
  background: var(--surface-hover);
  border: 1px solid var(--border);
}

.pv-name {
  min-width: 0;
  flex: 1;
  font-size: 12.5px;
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* 未保存标记点 */
.pv-dirty {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--warning);
  flex-shrink: 0;
}

.pv-actions {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

.pv-save-err {
  font-size: 11px;
  color: var(--danger);
  max-width: 200px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.pv-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  min-width: 26px;
  height: 26px;
  padding: 0 6px;
  border: 1px solid var(--border);
  border-radius: 7px;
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

.pv-btn:hover:not(:disabled) {
  color: var(--accent);
  border-color: var(--accent-border);
}

.pv-btn.on {
  color: var(--accent);
  background: var(--accent-soft);
  border-color: var(--accent-border);
}

.pv-btn.save {
  color: var(--accent);
  border-color: var(--accent-border);
}

.pv-btn.save:hover:not(:disabled) {
  background: var(--accent-soft);
}

.pv-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.pv-body {
  flex: 1;
  min-height: 0;
  position: relative;
  display: flex;
}

.pv-editor {
  position: absolute;
  inset: 0;
}

.pv-media {
  margin: auto;
  max-width: 100%;
  max-height: 100%;
  object-fit: contain;
}

.pv-state {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  color: var(--text-muted);
  font-size: 12.5px;
}

.pv-state.err {
  color: var(--danger);
  padding: 0 20px;
  text-align: center;
}

.spin {
  animation: spin 900ms linear infinite;
}

/* 右下角缩放手柄 */
.pv-resize {
  position: absolute;
  right: 0;
  bottom: 0;
  width: 16px;
  height: 16px;
  cursor: nwse-resize;
  background: linear-gradient(135deg, transparent 50%, var(--border) 50%);
  border-bottom-right-radius: inherit;
}
</style>
