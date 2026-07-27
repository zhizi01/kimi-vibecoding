<script setup>
import { ref } from 'vue'
import { KeyRound, Globe, LoaderCircle, CircleCheck, CircleX } from 'lucide-vue-next'
import { useSettings } from '../composables/useSettings.js'

const { settings, apply } = useSettings()

const testing = ref(false)
const testResult = ref(null) // { ok, message }

async function test() {
  testing.value = true
  testResult.value = null
  // 先确保持久化落盘，再测试
  apply({})
  await new Promise((r) => setTimeout(r, 350))
  try {
    const res = await window.kimiAPI.testAuth()
    testResult.value = res.ok
      ? { ok: true, message: `连接成功${res.membership ? `，会员等级 ${res.membership.replace('LEVEL_', '')}` : ''}` }
      : { ok: false, message: res.error ?? '连接失败' }
  } catch (err) {
    testResult.value = { ok: false, message: `连接失败：${err?.message ?? err}` }
  } finally {
    testing.value = false
  }
}
</script>

<template>
  <div class="section">
    <header class="section-head">
      <h2>授权</h2>
      <p class="section-desc">本工具独立配置的 API 授权，与 Kimi CLI 无关。</p>
    </header>

    <div class="field">
      <label class="field-label" for="api-base-url">
        <Globe :size="13" aria-hidden="true" /> API 端点
      </label>
      <input
        id="api-base-url"
        class="text-input mono"
        type="url"
        :value="settings.apiBaseUrl"
        placeholder="https://api.kimi.com/coding/v1"
        spellcheck="false"
        @input="apply({ apiBaseUrl: $event.target.value })"
      />
    </div>

    <div class="field">
      <label class="field-label" for="api-key">
        <KeyRound :size="13" aria-hidden="true" /> API Key
      </label>
      <input
        id="api-key"
        class="text-input mono"
        type="password"
        :value="settings.apiKey"
        placeholder="sk-..."
        autocomplete="off"
        spellcheck="false"
        @input="apply({ apiKey: $event.target.value })"
      />
      <p class="hint">Key 仅保存在本机 Documents/.kimi-vibecoding/config.json，不会上传到任何第三方，但不能保证不会被银狐木马窃取。</p>
    </div>

    <div class="field">
      <div class="test-row">
        <button class="icon-btn primary" :disabled="testing || !settings.apiKey" @click="test">
          <LoaderCircle v-if="testing" :size="15" class="spin" aria-hidden="true" />
          <KeyRound v-else :size="15" aria-hidden="true" />
          测试连接
        </button>
        <p v-if="testResult" class="test-result" :class="testResult.ok ? 'ok' : 'fail'" role="status">
          <CircleCheck v-if="testResult.ok" :size="14" aria-hidden="true" />
          <CircleX v-else :size="14" aria-hidden="true" />
          {{ testResult.message }}
        </p>
      </div>
    </div>
  </div>
</template>

<style scoped>
.section {
  display: flex;
  flex-direction: column;
  gap: 26px;
}

.section-head h2 {
  font-size: 18px;
}

.section-desc {
  font-size: 13px;
  color: var(--text-muted);
  margin-top: 4px;
}

.field {
  display: flex;
  flex-direction: column;
  gap: 10px;
  max-width: 520px;
}

.field-label {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  font-weight: 600;
  color: var(--text-muted);
}

.text-input {
  width: 100%;
  padding: 10px 12px;
  border-radius: 10px;
  border: 1px solid var(--border);
  background: var(--surface-hover);
  color: var(--text);
  font-size: 13px;
  outline: none;
  transition: border-color 200ms ease;
}

.text-input:focus {
  border-color: var(--accent-border);
}

.text-input::placeholder {
  color: var(--text-muted);
  opacity: 0.6;
}

.hint {
  font-size: 12px;
  color: var(--text-muted);
}

.test-row {
  display: flex;
  align-items: center;
  gap: 14px;
  flex-wrap: wrap;
}

.icon-btn.primary {
  color: var(--accent);
  border-color: var(--accent-border);
  background: var(--accent-soft);
}

.test-result {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
}

.test-result.ok {
  color: var(--accent);
}

.test-result.fail {
  color: var(--danger);
}

.spin {
  animation: spin 900ms linear infinite;
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}
</style>
