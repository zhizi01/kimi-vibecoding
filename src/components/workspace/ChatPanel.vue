<script setup>
import { nextTick, ref, watch } from 'vue'
import { Send, LoaderCircle, Bot, User, MessageSquare } from 'lucide-vue-next'

const props = defineProps({
  session: { type: Object, default: null }, // { id, title, messages }
  sending: { type: Boolean, default: false },
  error: { type: String, default: '' },
  approval: { type: String, default: 'smart' }, // 'manual' | 'smart' | 'none'
  model: { type: String, default: 'k3-256k' },
  models: { type: Array, default: () => [] },
})
const emit = defineEmits(['send', 'update:approval', 'update:model'])

// 审批方式三选（暂为持久化偏好，供后续工具执行流使用）
const approvalOptions = [
  { key: 'manual', label: '手动审批' },
  { key: 'smart', label: '智能审批' },
  { key: 'none', label: '无需审批' },
]

const draft = ref('')
const listEl = ref(null)

function submit() {
  const text = draft.value.trim()
  if (!text || props.sending || !props.session) return
  emit('send', text)
  draft.value = ''
}

async function scrollToBottom() {
  await nextTick()
  if (listEl.value) listEl.value.scrollTop = listEl.value.scrollHeight
}

watch(
  () => [props.session?.id, props.session?.messages?.length],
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
        <div class="bubble">
          <p class="content">{{ m.content }}</p>
        </div>
      </div>

      <div v-if="sending" class="msg assistant">
        <span class="avatar" aria-hidden="true"><Bot :size="14" /></span>
        <div class="bubble thinking">
          <LoaderCircle :size="14" class="spin" aria-hidden="true" />
          <span>思考中…</span>
        </div>
      </div>
    </div>

    <p v-if="error" class="error" role="alert">{{ error }}</p>

    <!-- 底部：任务发送区，输入框拉满，下方工具条左审批右模型+发送 -->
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
      <div class="composer-bar">
        <div class="approval" role="radiogroup" aria-label="审批方式">
          <button
            v-for="o in approvalOptions"
            :key="o.key"
            class="ap-btn"
            :class="{ active: approval === o.key }"
            role="radio"
            :aria-checked="approval === o.key"
            @click="emit('update:approval', o.key)"
          >
            {{ o.label }}
          </button>
        </div>
        <div class="tools">
          <select
            class="model-select"
            :value="model"
            aria-label="模型选择"
            @change="emit('update:model', $event.target.value)"
          >
            <option v-for="m in models" :key="m" :value="m">{{ m }}</option>
          </select>
          <button
            class="send-btn"
            :disabled="!session || sending || !draft.trim()"
            aria-label="发送"
            title="发送"
            @click="submit"
          >
            <Send :size="15" aria-hidden="true" />
          </button>
        </div>
      </div>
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

.bubble {
  max-width: 78%;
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

.bubble.thinking {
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
  flex-direction: column;
  gap: 10px;
  padding: 12px 14px 10px;
  border-top: 1px solid var(--border);
  flex-shrink: 0;
}

.composer-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

/* 审批方式三选：分段控件 */
.approval {
  display: inline-flex;
  gap: 2px;
  padding: 2px;
  border: 1px solid var(--border);
  border-radius: 9px;
  background: var(--surface-hover);
}

.ap-btn {
  padding: 4px 10px;
  border: none;
  border-radius: 7px;
  background: transparent;
  color: var(--text-muted);
  font-family: var(--sans);
  font-size: 12px;
  cursor: pointer;
  transition:
    background-color 150ms ease,
    color 150ms ease;
}

.ap-btn:hover {
  color: var(--text);
}

.ap-btn.active {
  background: var(--accent-soft);
  color: var(--accent);
}

.tools {
  display: flex;
  align-items: center;
  gap: 10px;
}

.model-select {
  height: 30px;
  padding: 0 8px;
  border-radius: 8px;
  border: 1px solid var(--border);
  background: var(--surface-hover);
  color: var(--text);
  font-family: var(--mono);
  font-size: 12px;
  outline: none;
  cursor: pointer;
  transition: border-color 200ms ease;
}

.model-select:focus {
  border-color: var(--accent-border);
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
  width: 34px;
  height: 34px;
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
