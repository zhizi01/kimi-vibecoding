<script setup>
import { nextTick, ref, watch } from 'vue'
import { Send, LoaderCircle, Bot, User, MessageSquare } from 'lucide-vue-next'
import { formatTime, formatTokens } from '../../utils/format.js'

const props = defineProps({
  session: { type: Object, default: null }, // { id, title, messages: [{ role, content, reasoning?, time, tokens? }] }
  sending: { type: Boolean, default: false },
  error: { type: String, default: '' },
})
const emit = defineEmits(['send'])

const draft = ref('')
const listEl = ref(null)

function submit() {
  const text = draft.value.trim()
  if (!text || props.sending || !props.session) return
  emit('send', text)
  draft.value = ''
}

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

// 流式占位消息（time 为 0）：无内容时显示“思考中…”，有内容时显示光标
function isLive(m, i) {
  const msgs = props.session?.messages ?? []
  return props.sending && i === msgs.length - 1 && m.role === 'assistant' && !m.time
}

function tokensLabel(m) {
  if (!m.tokens) return ''
  // 用户消息为本地估算，AI 消息为 API 返回的 completion tokens
  return m.role === 'user' ? `≈ ${formatTokens(m.tokens)} tokens` : `${formatTokens(m.tokens)} tokens`
}

async function scrollToBottom() {
  await nextTick()
  if (listEl.value) listEl.value.scrollTop = listEl.value.scrollHeight
}

watch(
  () => {
    const msgs = props.session?.messages
    const last = msgs?.[msgs.length - 1]
    return [props.session?.id, msgs?.length, last?.content?.length, last?.reasoning?.length]
  },
  () => scrollToBottom()
)
</script>

<template>
  <div class="chat-panel">
    <!-- 顶部：会话名 -->
    <header class="chat-head">
      <h2 class="session-title">{{ session?.title ?? '未选择会话' }}</h2>
    </header>

    <!-- 消息区 -->
    <div ref="listEl" class="messages">
      <div v-if="!session" class="placeholder">
        <MessageSquare :size="28" aria-hidden="true" />
        <p>从左侧选择或新建一个会话开始</p>
      </div>
      <div v-else-if="!session.messages.length" class="placeholder">
        <Bot :size="28" aria-hidden="true" />
        <p>在下方输入任务，回车发送</p>
      </div>

      <div
        v-for="(m, i) in session?.messages ?? []"
        :key="i"
        class="msg"
        :class="m.role"
      >
        <span class="avatar" aria-hidden="true">
          <User v-if="m.role === 'user'" :size="14" />
          <Bot v-else :size="14" />
        </span>
        <div class="body">
          <div class="bubble">
            <!-- 思考过程：默认折叠，流式期间也实时更新 -->
            <details v-if="splitThink(m).think" class="reasoning">
              <summary>思考过程</summary>
              <p class="reasoning-text">{{ splitThink(m).think }}</p>
            </details>
            <p v-if="splitThink(m).rest" class="content">
              {{ splitThink(m).rest
              }}<span v-if="isLive(m, i)" class="caret" aria-hidden="true"></span>
            </p>
            <div v-if="isLive(m, i) && !splitThink(m).rest" class="thinking">
              <LoaderCircle :size="14" class="spin" aria-hidden="true" />
              <span>思考中…</span>
            </div>
          </div>
          <!-- 消息元信息：发送时间 + 消耗 tokens -->
          <div class="meta">
            <span v-if="m.time">{{ formatTime(m.time) }}</span>
            <span v-else-if="isLive(m, i)">生成中…</span>
            <span
              v-if="tokensLabel(m)"
              :title="m.role === 'user' ? '按字符数本地估算' : 'API 返回的 completion tokens'"
              >{{ tokensLabel(m) }}</span
            >
          </div>
        </div>
      </div>
    </div>

    <p v-if="error" class="error" role="alert">{{ error }}</p>

    <!-- 底部：任务发送区，输入框拉满，发送按钮随行 -->
    <div class="composer panel-bg">
      <textarea
        v-model="draft"
        class="input"
        rows="3"
        placeholder="输入任务，Enter 发送，Shift+Enter 换行"
        :disabled="!session || sending"
        aria-label="任务输入框"
        @keydown.enter.exact.prevent="submit"
      ></textarea>
      <button
        class="send-btn"
        :disabled="!session || sending || !draft.trim()"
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
  padding: 6px 8px 12px;
}

.session-title {
  font-size: 15px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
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

.send-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: 40px;
  border: none;
  border-radius: 9px;
  background: linear-gradient(135deg, var(--accent), var(--accent-2));
  color: #fff;
  cursor: pointer;
  flex-shrink: 0;
  transition: opacity 200ms ease;
}

.send-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
</style>
