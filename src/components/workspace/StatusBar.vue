<script setup>
import { Coins, Code2, Zap, CalendarDays } from 'lucide-vue-next'
import { formatTokens, formatNumber } from '../../utils/format.js'

// 底部状态栏：左侧项目 Tokens/Lines 统计，右侧 5H / 7Days 配额
defineProps({
  stats: { type: Object, default: () => ({ totalTokens: 0, totalLines: 0 }) },
  quota: { type: Object, default: null }, // getQuota 返回值
})
</script>

<template>
  <div class="status-bar panel-bg">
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

    <div class="group right">
      <template v-if="quota?.ok">
        <span class="item" title="5 小时滚动窗口剩余">
          <Zap :size="13" aria-hidden="true" />
          <span class="label">5H</span>
          <span class="mono value accent">{{ quota.fiveHour?.remaining ?? '—' }}</span>
          <span class="label">/ {{ quota.fiveHour?.limit ?? '—' }}</span>
        </span>
        <span class="divider" aria-hidden="true"></span>
        <span class="item" title="每周配额剩余">
          <CalendarDays :size="13" aria-hidden="true" />
          <span class="label">7D</span>
          <span class="mono value accent">{{ quota.weekly?.remaining ?? '—' }}</span>
          <span class="label">/ {{ quota.weekly?.limit ?? '—' }}</span>
        </span>
      </template>
      <span v-else class="item muted" title="未配置 API 授权或暂无权限">
        <Zap :size="13" aria-hidden="true" />
        <span class="label">配额暂不支持</span>
      </span>
    </div>
  </div>
</template>

<style scoped>
/* 状态栏：齐平铺底，背景 / 模糊由 .panel-bg 提供 */
.status-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 18px;
  height: 40px;
  border-top: 1px solid var(--border);
  flex-shrink: 0;
}

.group {
  display: flex;
  align-items: center;
  gap: 14px;
}

.item {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--text-muted);
  font-size: 12px;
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
}

.muted {
  opacity: 0.7;
}
</style>
