<script setup>
import { computed, onMounted, onBeforeUnmount, ref } from 'vue'
import { Coins, Code2, Zap, CalendarDays } from 'lucide-vue-next'
import { formatTokens, formatNumber, formatResetIn } from '../../utils/format.js'

// 底部 CODING 条（两行）：上行 审批方式 + 模型选择，下行 项目 Tokens/Lines + 5H/7D 配额与重置倒计时进度条
const props = defineProps({
  stats: { type: Object, default: () => ({ totalTokens: 0, totalLines: 0 }) },
  quota: { type: Object, default: null }, // getQuota 返回值（含 resetTime）
  approval: { type: String, default: 'smart' }, // 'manual' | 'smart' | 'none'
  model: { type: String, default: 'k3-256k' },
  models: { type: Array, default: () => [] },
})
const emit = defineEmits(['update:approval', 'update:model'])

// 审批方式三选（暂为持久化偏好，供后续工具执行流使用）
const approvalOptions = [
  { key: 'manual', label: '手动审批' },
  { key: 'smart', label: '智能审批' },
  { key: 'none', label: '无需审批' },
]

// 倒计时每秒跳动，驱动重置进度条与文案
const now = ref(Date.now())
let timer = null
onMounted(() => {
  timer = setInterval(() => {
    now.value = Date.now()
  }, 1000)
})
onBeforeUnmount(() => clearInterval(timer))

const WINDOWS = { fiveHour: 5 * 3600e3, weekly: 7 * 86400e3 }

// 距离重置的剩余时间占比（1 → 刚重置，0 → 即将重置）；无 resetTime 返回 null
function resetProgress(row, windowMs) {
  const t = Date.parse(row?.resetTime ?? '')
  if (Number.isNaN(t)) return null
  return Math.min(1, Math.max(0, (t - now.value) / windowMs))
}

const p5 = computed(() => resetProgress(props.quota?.fiveHour, WINDOWS.fiveHour))
const p7 = computed(() => resetProgress(props.quota?.weekly, WINDOWS.weekly))
</script>

<template>
  <div class="status-bar panel-bg">
    <!-- 上行：左 审批方式，右 模型选择 -->
    <div class="line controls">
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
      <select
        class="model-select"
        :value="model"
        aria-label="模型选择"
        @change="emit('update:model', $event.target.value)"
      >
        <option v-for="m in models" :key="m" :value="m">{{ m }}</option>
      </select>
    </div>

    <!-- 下行：左 项目统计，右 配额与重置倒计时 -->
    <div class="line">
      <div class="group">
        <span class="item" title="本项目累计 Tokens">
          <Coins :size="13" aria-hidden="true" />
          <span class="mono value">{{ formatTokens(stats.totalTokens) }}</span>
          <span class="label">Tokens</span>
        </span>
        <span class="divider" aria-hidden="true"></span>
        <span class="item" title="本项目累计代码行数">
          <Code2 :size="13" aria-hidden="true" />
          <span class="mono value">{{ formatNumber(stats.totalLines) }}</span>
          <span class="label">Lines</span>
        </span>
      </div>

      <div class="group">
        <template v-if="quota?.ok">
          <span class="item" title="5 小时滚动窗口剩余与重置倒计时">
            <Zap :size="13" aria-hidden="true" />
            <span class="label">5H</span>
            <span class="mono value accent">{{ quota.fiveHour?.remaining ?? '—' }}</span>
            <span class="label">/ {{ quota.fiveHour?.limit ?? '—' }}</span>
            <template v-if="p5 !== null">
              <span
                class="reset-bar"
                role="progressbar"
                aria-label="5 小时窗口重置倒计时"
                :aria-valuenow="Math.round(p5 * 100)"
                aria-valuemin="0"
                aria-valuemax="100"
              >
                <span class="fill" :style="{ width: `${p5 * 100}%` }"></span>
              </span>
              <span class="label countdown">{{ formatResetIn(quota.fiveHour?.resetTime) }}</span>
            </template>
          </span>
          <span class="divider" aria-hidden="true"></span>
          <span class="item" title="每周配额剩余与重置倒计时">
            <CalendarDays :size="13" aria-hidden="true" />
            <span class="label">7D</span>
            <span class="mono value accent">{{ quota.weekly?.remaining ?? '—' }}</span>
            <span class="label">/ {{ quota.weekly?.limit ?? '—' }}</span>
            <template v-if="p7 !== null">
              <span
                class="reset-bar"
                role="progressbar"
                aria-label="每周配额重置倒计时"
                :aria-valuenow="Math.round(p7 * 100)"
                aria-valuemin="0"
                aria-valuemax="100"
              >
                <span class="fill" :style="{ width: `${p7 * 100}%` }"></span>
              </span>
              <span class="label countdown">{{ formatResetIn(quota.weekly?.resetTime) }}</span>
            </template>
          </span>
        </template>
        <span v-else class="item muted" title="未配置 API 授权或暂无权限">
          <Zap :size="13" aria-hidden="true" />
          <span class="label">配额暂不支持</span>
        </span>
      </div>
    </div>
  </div>
</template>

<style scoped>
/* 状态栏：齐平铺底两行结构，背景 / 模糊由 .panel-bg 提供 */
.status-bar {
  display: flex;
  flex-direction: column;
  border-top: 1px solid var(--border);
  flex-shrink: 0;
}

.line {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  min-height: 32px;
  padding: 4px 14px;
}

/* 上下行之间细分隔线 */
.line + .line {
  border-top: 1px solid var(--border);
}

.group {
  display: flex;
  align-items: center;
  gap: 14px;
  min-width: 0;
}

.item {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--text-muted);
  font-size: 12px;
  white-space: nowrap;
}

.value {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--text);
}

.value.accent {
  color: var(--accent);
}

.label {
  font-size: 11.5px;
}

.divider {
  width: 1px;
  height: 14px;
  background: var(--border);
  flex-shrink: 0;
}

.muted {
  opacity: 0.7;
}

/* 重置倒计时进度条：随剩余时间缩短 */
.reset-bar {
  width: 56px;
  height: 4px;
  border-radius: 999px;
  background: var(--border);
  overflow: hidden;
  flex-shrink: 0;
}

.fill {
  display: block;
  height: 100%;
  border-radius: 999px;
  background: linear-gradient(90deg, var(--accent-2), var(--accent));
  transition: width 1s linear;
}

.countdown {
  font-size: 11px;
  opacity: 0.85;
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
  padding: 3px 9px;
  border: none;
  border-radius: 7px;
  background: transparent;
  color: var(--text-muted);
  font-family: var(--sans);
  font-size: 11.5px;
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

.model-select {
  height: 26px;
  padding: 0 8px;
  border-radius: 8px;
  border: 1px solid var(--border);
  background: var(--surface-hover);
  color: var(--text);
  font-family: var(--mono);
  font-size: 11.5px;
  outline: none;
  cursor: pointer;
  transition: border-color 200ms ease;
}

.model-select:focus {
  border-color: var(--accent-border);
}

@media (max-width: 1100px) {
  .countdown {
    display: none;
  }
}
</style>
