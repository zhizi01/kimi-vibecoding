<script setup>
import { computed } from 'vue'
import { ShieldAlert } from 'lucide-vue-next'
import { formatResetIn } from '../utils/format.js'

const props = defineProps({
  title: { type: String, required: true },
  subtitle: { type: String, default: '' },
  quota: { type: Object, default: null }, // { limit, used, remaining, resetTime }
  loading: { type: Boolean, default: false },
  unsupported: { type: Boolean, default: false }, // 无权限等导致的“暂不支持”
  error: { type: String, default: '' },
})

const usedPercent = computed(() => {
  if (!props.quota || props.quota.limit <= 0) return 0
  return Math.min(100, Math.round((props.quota.used / props.quota.limit) * 100))
})

const remainingPercent = computed(() => 100 - usedPercent.value)

// 剩余量水位颜色：>50% 绿，20-50% 黄，<20% 红
const levelClass = computed(() => {
  if (remainingPercent.value > 50) return 'level-ok'
  if (remainingPercent.value > 20) return 'level-warn'
  return 'level-danger'
})
</script>

<template>
  <section class="card quota-card" :aria-label="title">
    <header class="quota-head">
      <div class="quota-title">
        <span class="quota-icon" aria-hidden="true"><slot name="icon" /></span>
        <div>
          <h3>{{ title }}</h3>
          <p class="subtitle">{{ subtitle }}</p>
        </div>
      </div>
      <span v-if="quota" class="reset mono">{{ formatResetIn(quota.resetTime) }}</span>
    </header>

    <div v-if="loading" class="quota-skeleton" aria-busy="true">
      <div class="sk sk-number"></div>
      <div class="sk sk-bar"></div>
    </div>

    <div v-else-if="unsupported" class="quota-unsupported" role="status">
      <div class="unsupported-head">
        <ShieldAlert :size="18" aria-hidden="true" />
        <span class="unsupported-badge">暂不支持</span>
      </div>
      <p class="unsupported-detail">{{ error || '当前账号 / API Key 暂无配额查询权限' }}</p>
    </div>

    <div v-else-if="error" class="quota-error" role="alert">
      <p>{{ error }}</p>
    </div>

    <template v-else-if="quota">
      <div class="quota-numbers" :class="levelClass">
        <span class="remaining mono">{{ quota.remaining }}</span>
        <span class="of mono">/ {{ quota.limit }} 剩余</span>
      </div>
      <div
        class="progress"
        role="progressbar"
        :aria-valuenow="usedPercent"
        aria-valuemin="0"
        aria-valuemax="100"
        :aria-label="`${title}已使用 ${usedPercent}%`"
      >
        <div class="progress-fill" :class="levelClass" :style="{ width: usedPercent + '%' }"></div>
      </div>
      <p class="used-label">已使用 {{ quota.used }}（{{ usedPercent }}%）</p>
    </template>
  </section>
</template>

<style scoped>
.quota-card {
  padding: 20px 22px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.quota-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}

.quota-title {
  display: flex;
  align-items: center;
  gap: 12px;
}

.quota-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: 40px;
  border-radius: 10px;
  background: var(--accent-soft);
  color: var(--accent);
}

.quota-title h3 {
  font-size: 15px;
}

.subtitle {
  font-size: 12px;
  color: var(--text-muted);
}

.reset {
  font-size: 12px;
  color: var(--text-muted);
  white-space: nowrap;
  padding-top: 4px;
}

.quota-numbers {
  display: flex;
  align-items: baseline;
  gap: 10px;
}

.remaining {
  font-size: 40px;
  font-weight: 700;
  line-height: 1;
  background: linear-gradient(120deg, var(--accent), var(--accent-2));
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
}

.level-warn .remaining {
  background: none;
  color: var(--warning);
}

.level-danger .remaining {
  background: none;
  color: var(--danger);
}

.of {
  font-size: 13px;
  color: var(--text-muted);
}

.progress {
  height: 8px;
  border-radius: 4px;
  background: rgba(148, 163, 184, 0.15);
  overflow: hidden;
}

.progress-fill {
  height: 100%;
  border-radius: 4px;
  transition: width 300ms ease;
}

.progress-fill.level-ok {
  background: linear-gradient(90deg, var(--accent-2), var(--accent));
}

.progress-fill.level-warn {
  background: var(--warning);
}

.progress-fill.level-danger {
  background: var(--danger);
}

.used-label {
  font-size: 12px;
  color: var(--text-muted);
}

.quota-error {
  padding: 12px;
  border-radius: 8px;
  background: rgba(239, 68, 68, 0.1);
  border: 1px solid rgba(239, 68, 68, 0.35);
  color: #fca5a5;
  font-size: 13px;
}

/* “暂不支持”警告态：琥珀色虚线边框，弱化但可见 */
.quota-unsupported {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 14px 16px;
  border-radius: 10px;
  border: 1px dashed rgba(245, 158, 11, 0.55);
  background: rgba(245, 158, 11, 0.08);
}

.unsupported-head {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--warning);
}

.unsupported-badge {
  font-size: 13px;
  font-weight: 600;
  letter-spacing: 0.02em;
}

.unsupported-detail {
  font-size: 12px;
  color: var(--text-muted);
}

.quota-skeleton {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.sk {
  border-radius: 8px;
  background: linear-gradient(90deg, var(--border) 25%, var(--surface-hover) 50%, var(--border) 75%);
  background-size: 200% 100%;
  animation: shimmer 1.4s infinite;
}

.sk-number {
  width: 140px;
  height: 40px;
}

.sk-bar {
  height: 8px;
}

@keyframes shimmer {
  to {
    background-position: -200% 0;
  }
}
</style>
