<script setup>
import { computed, nextTick, ref, watch } from 'vue'
import {
  Send,
  Square,
  LoaderCircle,
  Bot,
  User,
  MessageSquare,
  FileText,
  Pencil,
  Terminal,
  Search,
  FolderTree,
  ListChecks,
  Check,
  X,
  ShieldAlert,
  CircleDot,
  Circle,
  Plug,
  Sparkles,
} from 'lucide-vue-next'
import MarkdownView from './MarkdownView.vue'
import { formatTime, formatTokens } from '../../utils/format.js'

const props = defineProps({
  // { id, title, messages: [{ role, content, reasoning?, toolCalls?, time, tokens? }] }
  session: { type: Object, default: null },
  sending: { type: Boolean, default: false },
  error: { type: String, default: '' },
  phase: { type: String, default: '' },
  todos: { type: Array, default: () => [] },
  contextUsage: { type: Object, default: null },
  pendingApproval: { type: Object, default: null },
  mcpServers: { type: Object, default: () => ({}) },
})
const emit = defineEmits(['send', 'cancel', 'approve'])

const draft = ref('')
const listEl = ref(null)

function submit() {
  const text = draft.value.trim()
  if (!text || !props.session) return
  emit('send', text)
  draft.value = ''
}

const PHASE_LABEL = {
  waiting_for_model: '思考中…',
  streaming_text: '正在回答…',
  streaming_reasoning: '推理中…',
  tool_execution: '执行工具…',
  compacting: '压缩上下文…',
  retrying: '重试中…',
}
const phaseLabel = computed(() => PHASE_LABEL[props.phase] ?? '运行中…')

const TOOL_ICON = {
  read_file: FileText,
  list_dir: FolderTree,
  glob: FolderTree,
  grep: Search,
  search_replace: Pencil,
  write_file: Pencil,
  run_terminal_cmd: Terminal,
  todo_write: ListChecks,
  skill: Sparkles,
}
// MCP 工具名形如 server__tool，统一给插头图标
const toolIcon = (name) => TOOL_ICON[name] ?? (name?.includes('__') ? Plug : Terminal)

const mcpSummary = computed(() => {
  const entries = Object.entries(props.mcpServers)
  if (!entries.length) return null
  const ready = entries.filter(([, v]) => v.status === 'ready')
  const failed = entries.filter(([, v]) => v.status === 'failed')
  return {
    ready: ready.length,
    failed: failed.length,
    tools: ready.reduce((n, [, v]) => n + (v.toolCount ?? 0), 0),
    failedNames: failed.map(([k]) => k).join(', '),
  }
})

const activeTodos = computed(() => props.todos.filter((t) => t.status !== 'cancelled'))
const todoProgress = computed(() => {
  const done = activeTodos.value.filter((t) => t.status === 'completed').length
  return { done, total: activeTodos.value.length }
})

// 拆分思考过程与正文：优先独立的 reasoning 字段，否则解析 <think> 标签
function splitThink(m) {
  if (m.reasoning) return { think: m.reasoning, rest: m.content ?? '' }
  const c = m.content ?? ''
  const open = c.indexOf('<think>')
  if (open === -1) return { think: '', rest: c }
  const close = c.indexOf('</think>', open)
  if (close === -1) return { think: c.slice(open + 7).trim(), rest: c.slice(0, open) }
  return {
    think: c.slice(open + 7, close).trim(),
    rest: (c.slice(0, open) + c.slice(close + 8)).trim(),
  }
}

// 流式占位消息（time 为 0）：无内容时显示"思考中…"，有内容时显示光标
function isLive(m, i) {
  const msgs = props.session?.messages ?? []
  return props.sending && i === msgs.length - 1 && m.role === 'assistant' && !m.time
}

function isEmptyMessage(m) {
  return !m.content && !m.reasoning && !m.toolCalls?.length
}

function tokensLabel(m) {
  if (!m.tokens) return ''
  return m.role === 'user' ? `≈ ${formatTokens(m.tokens)} tokens` : `${formatTokens(m.tokens)} tokens`
}

function durationLabel(ms) {
  if (!ms && ms !== 0) return ''
  return ms < 1000 ? `${ms}ms` : `${(ms / 1000).toFixed(1)}s`
}

async function scrollToBottom() {
  await nextTick()
  if (listEl.value) listEl.value.scrollTop = listEl.value.scrollHeight
}

watch(
  () => {
    const msgs = props.session?.messages
    const last = msgs?.[msgs.length - 1]
    return [
      props.session?.id,
      msgs?.length,
      last?.content?.length,
      last?.reasoning?.length,
      last?.toolCalls?.length,
    ]
  },
  () => scrollToBottom()
)
</script>

<template>
  <div class="chat-panel">
    <!-- 顶部：会话名 + 上下文占用 -->
    <header class="chat-head">
      <h2 class="session-title">{{ session?.title ?? '未选择会话' }}</h2>
      <span
        v-if="mcpSummary"
        class="ctx mcp"
        :class="{ warn: mcpSummary.failed }"
        :title="
          mcpSummary.failed
            ? `连接失败：${mcpSummary.failedNames}`
            : `${mcpSummary.tools} 个 MCP 工具可用`
        "
      >
        <Plug :size="11" aria-hidden="true" />
        MCP {{ mcpSummary.ready }}<template v-if="mcpSummary.failed">
          / {{ mcpSummary.ready + mcpSummary.failed }}</template
        >
      </span>
      <span
        v-if="contextUsage"
        class="ctx"
        :class="{ warn: contextUsage.percentage >= 80 }"
        :title="`已用 ${formatTokens(contextUsage.contextUsed)} / ${formatTokens(contextUsage.contextWindow)} tokens`"
      >
        上下文 {{ contextUsage.percentage }}%
      </span>
    </header>

    <!-- 待办清单：Agent 通过 todo_write 实时维护 -->
    <section v-if="activeTodos.length" class="todos">
      <div class="todos-head">
        <ListChecks :size="13" aria-hidden="true" />
        <span>任务清单 {{ todoProgress.done }}/{{ todoProgress.total }}</span>
      </div>
      <ul>
        <li v-for="t in activeTodos" :key="t.id" :class="t.status">
          <Check v-if="t.status === 'completed'" :size="12" aria-hidden="true" />
          <CircleDot v-else-if="t.status === 'in_progress'" :size="12" aria-hidden="true" />
          <Circle v-else :size="12" aria-hidden="true" />
          <span>{{ t.content }}</span>
        </li>
      </ul>
    </section>

    <!-- 消息区 -->
    <div ref="listEl" class="messages">
      <div v-if="!session" class="placeholder">
        <MessageSquare :size="28" aria-hidden="true" />
        <p>从左侧选择或新建一个会话开始</p>
      </div>
      <div v-else-if="!session.messages.length" class="placeholder">
        <Bot :size="28" aria-hidden="true" />
        <p>在下方描述任务，Agent 会读代码、改文件、跑命令来完成它</p>
      </div>

      <div v-for="(m, i) in session?.messages ?? []" :key="i" class="msg" :class="m.role">
        <span class="avatar" aria-hidden="true">
          <User v-if="m.role === 'user'" :size="14" />
          <Bot v-else :size="14" />
        </span>
        <div class="body">
          <div v-if="!isEmptyMessage(m) || isLive(m, i)" class="bubble">
            <!-- 思考过程：默认折叠，流式期间也实时更新 -->
            <details v-if="splitThink(m).think" class="reasoning">
              <summary>思考过程</summary>
              <p class="reasoning-text">{{ splitThink(m).think }}</p>
            </details>
            <!-- 用户输入按原样显示；模型输出渲染 markdown（系统提示词就是这么
                 承诺的，不渲染的话表格和代码块会糊成一片纯文本） -->
            <p v-if="m.role === 'user'" class="content">{{ splitThink(m).rest }}</p>
            <div v-else-if="splitThink(m).rest" class="answer">
              <MarkdownView :source="splitThink(m).rest" />
              <span v-if="isLive(m, i)" class="caret" aria-hidden="true"></span>
            </div>
            <div v-if="isLive(m, i) && !splitThink(m).rest && !m.toolCalls?.length" class="thinking">
              <LoaderCircle :size="14" class="spin" aria-hidden="true" />
              <span>{{ phaseLabel }}</span>
            </div>
          </div>

          <!-- 工具调用卡片 -->
          <div v-if="m.toolCalls?.length" class="tools">
            <details v-for="tc in m.toolCalls" :key="tc.id" class="tool" :class="tc.status">
              <summary>
                <component :is="toolIcon(tc.name)" :size="12" aria-hidden="true" />
                <span class="tool-title">{{ tc.title ?? tc.name }}</span>
                <LoaderCircle
                  v-if="tc.status === 'running'"
                  :size="12"
                  class="spin"
                  aria-hidden="true"
                />
                <X v-else-if="tc.status === 'failed'" :size="12" aria-hidden="true" />
                <Check v-else :size="12" aria-hidden="true" />
                <span v-if="tc.durationMs != null" class="tool-time">{{
                  durationLabel(tc.durationMs)
                }}</span>
              </summary>
              <pre v-if="tc.output" class="tool-output">{{ tc.output }}</pre>
            </details>
          </div>

          <!-- 消息元信息：发送时间 + 消耗 tokens -->
          <div class="meta">
            <span v-if="m.time">{{ formatTime(m.time) }}</span>
            <span v-else-if="isLive(m, i)">生成中…</span>
            <span v-if="tokensLabel(m)">{{ tokensLabel(m) }}</span>
          </div>
        </div>
      </div>
    </div>

    <!-- 工具审批：模型要做有风险的事，必须用户点头 -->
    <div v-if="pendingApproval" class="approval" role="alertdialog">
      <div class="approval-head">
        <ShieldAlert :size="15" aria-hidden="true" />
        <span>需要你确认</span>
        <span v-if="pendingApproval.risk === 'dangerous'" class="risk">高风险</span>
      </div>
      <p class="approval-title">{{ pendingApproval.title }}</p>
      <pre v-if="pendingApproval.detail" class="approval-detail">{{ pendingApproval.detail }}</pre>
      <div class="approval-actions">
        <button class="btn-approve" @click="emit('approve', 'allow')">允许一次</button>
        <button class="btn-approve ghost" @click="emit('approve', 'allow_session')">
          本会话都允许
        </button>
        <button class="btn-deny" @click="emit('approve', 'deny')">拒绝</button>
      </div>
    </div>

    <p v-if="error" class="error" role="alert">{{ error }}</p>

    <!-- 底部：任务发送区 -->
    <div class="composer panel-bg">
      <textarea
        v-model="draft"
        class="input"
        rows="3"
        :placeholder="
          sending ? '任务进行中，可继续输入以插话' : '描述任务，Enter 发送，Shift+Enter 换行'
        "
        :disabled="!session"
        aria-label="任务输入框"
        @keydown.enter.exact.prevent="submit"
      ></textarea>
      <button
        v-if="sending"
        class="stop-btn"
        aria-label="停止"
        title="停止当前任务"
        @click="emit('cancel')"
      >
        <Square :size="14" aria-hidden="true" />
      </button>
      <button
        v-else
        class="send-btn"
        :disabled="!session || !draft.trim()"
        aria-label="发送"
        title="发送"
        @click="submit"
      >
        <Send :size="16" aria-hidden="true" />
      </button>
    </div>
  </div>
</template>

<style scoped>
.chat-panel {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
}

/* 会话头部与消息区视为背景：平面、无卡片边框，背景图透过来 */
.chat-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 6px 8px 12px;
}

.session-title {
  font-size: 15px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.ctx {
  flex-shrink: 0;
  font-size: 11px;
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--surface-hover);
  color: var(--text-muted);
}

.ctx.warn {
  background: rgba(245, 158, 11, 0.15);
  color: #fbbf24;
}

.ctx.mcp {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

/* 待办清单 */
.todos {
  margin: 0 8px 10px;
  padding: 9px 12px;
  border-radius: 10px;
  background: var(--surface-hover);
  border: 1px solid var(--border);
}

.todos-head {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 11.5px;
  color: var(--text-muted);
  margin-bottom: 6px;
}

.todos ul {
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.todos li {
  display: flex;
  align-items: center;
  gap: 7px;
  font-size: 12.5px;
  color: var(--text-muted);
}

.todos li.in_progress {
  color: var(--accent);
}

.todos li.completed {
  opacity: 0.5;
  text-decoration: line-through;
}

.messages {
  flex: 1;
  overflow-y: auto;
  padding: 16px 18px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.placeholder {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  color: var(--text-muted);
  font-size: 13px;
  text-align: center;
}

.msg {
  display: flex;
  gap: 10px;
  align-items: flex-start;
}

.msg.user {
  flex-direction: row-reverse;
}

.avatar {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border-radius: 8px;
  flex-shrink: 0;
  background: var(--surface-hover);
  color: var(--text-muted);
}

.msg.user .avatar {
  background: var(--accent-soft);
  color: var(--accent);
}

.body {
  display: flex;
  flex-direction: column;
  gap: 4px;
  max-width: 78%;
  min-width: 0;
}

/* 模型回答里有表格和代码块，78% 会挤到频繁横向滚动 */
.msg.assistant .body {
  max-width: 92%;
}

.msg.user .body {
  align-items: flex-end;
}

.bubble {
  max-width: 100%;
  padding: 10px 13px;
  border-radius: 12px;
  background: var(--surface-hover);
  border: 1px solid var(--border);
}

.msg.user .bubble {
  background: var(--accent-soft);
  border-color: var(--accent-border);
}

.content {
  font-size: 13.5px;
  line-height: 1.65;
  white-space: pre-wrap;
  word-break: break-word;
}

/* markdown 容器与流式光标同一行 */
.answer {
  min-width: 0;
}

.answer .caret {
  margin-top: -2px;
}

/* 思考过程折叠块：默认收起 */
.reasoning {
  margin-bottom: 6px;
  font-size: 12px;
  color: var(--text-muted);
}

.reasoning summary {
  cursor: pointer;
  user-select: none;
  font-size: 11.5px;
  opacity: 0.85;
}

.reasoning summary:hover {
  color: var(--accent);
}

.reasoning-text {
  margin-top: 6px;
  padding-left: 8px;
  border-left: 2px solid var(--border);
  line-height: 1.6;
  white-space: pre-wrap;
  word-break: break-word;
}

/* 工具调用卡片 */
.tools {
  display: flex;
  flex-direction: column;
  gap: 4px;
  width: 100%;
}

.tool {
  border-radius: 8px;
  border: 1px solid var(--border);
  background: var(--surface-hover);
  overflow: hidden;
}

.tool.failed {
  border-color: rgba(239, 68, 68, 0.4);
}

.tool summary {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 6px 10px;
  cursor: pointer;
  user-select: none;
  font-size: 12px;
  color: var(--text-muted);
}

.tool summary:hover {
  color: var(--text);
}

.tool.running summary {
  color: var(--accent);
}

.tool-title {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-family: var(--mono, monospace);
}

.tool-time {
  font-size: 10.5px;
  opacity: 0.7;
}

.tool-output {
  margin: 0;
  padding: 8px 10px;
  border-top: 1px solid var(--border);
  max-height: 260px;
  overflow: auto;
  font-family: var(--mono, monospace);
  font-size: 11.5px;
  line-height: 1.55;
  white-space: pre-wrap;
  word-break: break-word;
  color: var(--text-muted);
}

/* 消息元信息：时间 + tokens */
.meta {
  display: flex;
  gap: 8px;
  padding: 0 2px;
  font-size: 11px;
  color: var(--text-muted);
}

/* 流式输出光标 */
.caret {
  display: inline-block;
  width: 7px;
  height: 14px;
  margin-left: 2px;
  vertical-align: -2px;
  background: var(--accent);
  animation: blink 1s steps(2) infinite;
}

@keyframes blink {
  50% {
    opacity: 0;
  }
}

.thinking {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--text-muted);
  font-size: 13px;
}

.spin {
  animation: spin 900ms linear infinite;
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}

/* 工具审批 */
.approval {
  margin: 0 18px 10px;
  padding: 12px 14px;
  border-radius: 10px;
  background: rgba(245, 158, 11, 0.08);
  border: 1px solid rgba(245, 158, 11, 0.4);
}

.approval-head {
  display: flex;
  align-items: center;
  gap: 7px;
  font-size: 12.5px;
  color: #fbbf24;
  margin-bottom: 7px;
}

.risk {
  padding: 1px 7px;
  border-radius: 999px;
  background: rgba(239, 68, 68, 0.2);
  color: #fca5a5;
  font-size: 10.5px;
}

.approval-title {
  font-size: 13px;
  margin-bottom: 6px;
}

.approval-detail {
  margin: 0 0 10px;
  padding: 7px 9px;
  border-radius: 6px;
  background: var(--surface-hover);
  font-family: var(--mono, monospace);
  font-size: 11.5px;
  max-height: 140px;
  overflow: auto;
  white-space: pre-wrap;
  word-break: break-word;
}

.approval-actions {
  display: flex;
  gap: 8px;
}

.btn-approve,
.btn-deny {
  padding: 6px 13px;
  border-radius: 7px;
  border: 1px solid transparent;
  font-size: 12.5px;
  cursor: pointer;
  transition: opacity 200ms ease;
}

.btn-approve {
  background: var(--accent);
  color: #fff;
}

.btn-approve.ghost {
  background: transparent;
  border-color: var(--accent-border);
  color: var(--accent);
}

.btn-deny {
  background: transparent;
  border-color: var(--border);
  color: var(--text-muted);
}

.btn-approve:hover,
.btn-deny:hover {
  opacity: 0.85;
}

.error {
  margin: 0 18px 8px;
  padding: 9px 12px;
  border-radius: 8px;
  background: rgba(239, 68, 68, 0.1);
  border: 1px solid rgba(239, 68, 68, 0.35);
  color: #fca5a5;
  font-size: 12.5px;
}

/* 发送区：齐平铺底，背景 / 模糊由 .panel-bg 提供 */
.composer {
  display: flex;
  align-items: flex-end;
  gap: 10px;
  padding: 12px 14px;
  border-top: 1px solid var(--border);
  flex-shrink: 0;
}

.input {
  flex: 1;
  resize: none;
  padding: 10px 12px;
  border-radius: 10px;
  border: 1px solid var(--border);
  background: var(--surface-hover);
  color: var(--text);
  font-family: var(--sans);
  font-size: 13.5px;
  line-height: 1.5;
  outline: none;
  transition: border-color 200ms ease;
}

.input:focus {
  border-color: var(--accent-border);
}

.input:disabled {
  opacity: 0.55;
}

.send-btn,
.stop-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: 40px;
  border: none;
  border-radius: 9px;
  color: #fff;
  cursor: pointer;
  flex-shrink: 0;
  transition: opacity 200ms ease;
}

.send-btn {
  background: linear-gradient(135deg, var(--accent), var(--accent-2));
}

.stop-btn {
  background: rgba(239, 68, 68, 0.85);
}

.send-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
</style>
