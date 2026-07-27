<script setup>
import { onMounted, onBeforeUnmount, nextTick, ref, watch } from 'vue'
import * as echarts from 'echarts'
import { Coins, Code2 } from 'lucide-vue-next'
import { formatTokens, formatNumber, shortDate } from '../utils/format.js'

const props = defineProps({
  data: { type: Array, default: () => [] }, // [{ date, tokens, lines }]
  loading: { type: Boolean, default: false },
  theme: { type: String, default: 'dark' }, // 主题与配色变化时重绘
  scheme: { type: String, default: 'emerald' },
})

// 统计指标切换：tokens | lines
const metric = ref('tokens')

const chartEl = ref(null)
let chart = null
let resizeObserver = null

// 图表颜色直接读取当前 CSS 变量，与主题/配色保持单一数据源
function cssVar(name) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim()
}

function hexToRgba(hex, alpha) {
  const m = /^#([0-9a-f]{6})$/i.exec(hex)
  if (!m) return hex
  const n = parseInt(m[1], 16)
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`
}

function currentPalette() {
  const accent = cssVar('--accent') || '#22c55e'
  const info = cssVar('--info') || '#38bdf8'
  return {
    axis: cssVar('--text-muted') || '#8e8e99',
    axisLine: cssVar('--border') || '#27272e',
    splitLine: hexToRgba(cssVar('--border') || '#27272e', 0.55),
    tooltipBg: cssVar('--surface') || '#141416',
    tooltipBorder: cssVar('--border') || '#27272e',
    tooltipText: cssVar('--text') || '#f4f4f5',
    accent,
    accentArea: hexToRgba(accent, 0.18),
    info,
    infoBar: hexToRgba(info, 0.55),
    infoBarHover: hexToRgba(info, 0.85),
  }
}

function buildOption(data) {
  const c = currentPalette()
  const dates = data.map((d) => shortDate(d.date))
  const isTokens = metric.value === 'tokens'
  const values = data.map((d) => (isTokens ? d.tokens : d.lines))
  const name = isTokens ? 'Tokens' : '代码行数'

  const series = isTokens
    ? {
        name,
        type: 'line',
        smooth: true,
        data: values,
        symbol: 'circle',
        symbolSize: 7,
        lineStyle: { width: 2.5, color: c.accent },
        itemStyle: { color: c.accent, borderColor: c.tooltipBg, borderWidth: 2 },
        // 趋势图填充 20% 透明度（ui-ux-pro-max 图表规范）
        areaStyle: { color: c.accentArea },
        emphasis: { scale: 1.4 },
      }
    : {
        name,
        type: 'bar',
        data: values,
        barWidth: '46%',
        itemStyle: { color: c.infoBar, borderRadius: [5, 5, 0, 0] },
        emphasis: { itemStyle: { color: c.infoBarHover } },
      }

  return {
    backgroundColor: 'transparent',
    grid: { left: 64, right: 24, top: 24, bottom: 32 },
    tooltip: {
      trigger: 'axis',
      backgroundColor: c.tooltipBg,
      borderColor: c.tooltipBorder,
      textStyle: { color: c.tooltipText, fontSize: 12, fontFamily: 'Fira Code, monospace' },
      formatter(params) {
        const p = params[0]
        if (!p) return ''
        const v = isTokens ? formatTokens(p.value) : formatNumber(p.value)
        return `${p.axisValue}<br/>${p.marker} ${name}：${v}`
      },
    },
    xAxis: {
      type: 'category',
      data: dates,
      boundaryGap: !isTokens,
      axisLine: { lineStyle: { color: c.axisLine } },
      axisTick: { show: false },
      axisLabel: { color: c.axis, fontSize: 11, fontFamily: 'Fira Code, monospace' },
    },
    yAxis: {
      type: 'value',
      axisLabel: {
        color: c.axis,
        fontSize: 11,
        fontFamily: 'Fira Code, monospace',
        formatter: (v) => (isTokens ? formatTokens(v) : formatNumber(v)),
      },
      splitLine: { lineStyle: { color: c.splitLine } },
    },
    series: [series],
  }
}

async function render() {
  // loading 时图表容器未挂载，等待 DOM 更新后再初始化
  await nextTick()
  if (!chartEl.value) return
  if (!chart) {
    chart = echarts.init(chartEl.value)
    resizeObserver = new ResizeObserver(() => chart?.resize())
    resizeObserver.observe(chartEl.value)
  }
  chart.setOption(buildOption(props.data), true)
}

onMounted(() => render())

watch(
  [() => props.data, () => props.loading, () => props.theme, () => props.scheme, metric],
  () => render(),
  { deep: true }
)

onBeforeUnmount(() => {
  resizeObserver?.disconnect()
  chart?.dispose()
  chart = null
})
</script>

<template>
  <section class="card chart-panel" aria-label="最近七天用量统计">
    <header class="panel-head">
      <h2>最近 7 天</h2>
      <div class="metric-switch" role="radiogroup" aria-label="统计指标">
        <button
          class="metric-btn"
          :class="{ active: metric === 'tokens' }"
          role="radio"
          :aria-checked="metric === 'tokens'"
          @click="metric = 'tokens'"
        >
          <Coins :size="13" aria-hidden="true" /> Tokens
        </button>
        <button
          class="metric-btn"
          :class="{ active: metric === 'lines' }"
          role="radio"
          :aria-checked="metric === 'lines'"
          @click="metric = 'lines'"
        >
          <Code2 :size="13" aria-hidden="true" /> Lines
        </button>
      </div>
    </header>
    <div v-if="loading" class="sk-chart" aria-busy="true"></div>
    <div
      v-else
      ref="chartEl"
      class="chart"
      role="img"
      :aria-label="metric === 'tokens' ? '最近七天 Tokens 消耗趋势图' : '最近七天代码行数柱状图'"
    ></div>
  </section>
</template>

<style scoped>
.chart-panel {
  padding: 20px 22px;
  display: flex;
  flex-direction: column;
  height: 380px; /* 高度固定 */
}

.panel-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8px;
}

.panel-head h2 {
  font-size: 16px;
}

.metric-switch {
  display: flex;
  gap: 4px;
  padding: 3px;
  border: 1px solid var(--border);
  border-radius: 9px;
  background: var(--surface-hover);
}

.metric-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-height: 28px;
  padding: 0 12px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--text-muted);
  font-family: var(--sans);
  font-size: 12px;
  cursor: pointer;
  transition:
    background-color 200ms ease,
    color 200ms ease;
}

.metric-btn:hover {
  color: var(--text);
}

.metric-btn.active {
  background: var(--accent-soft);
  color: var(--accent);
}

.chart {
  flex: 1;
  min-height: 0;
}

.sk-chart {
  flex: 1;
  border-radius: 10px;
  background: linear-gradient(90deg, var(--border) 25%, var(--surface-hover) 50%, var(--border) 75%);
  background-size: 200% 100%;
  animation: shimmer 1.4s infinite;
}

@keyframes shimmer {
  to {
    background-position: -200% 0;
  }
}
</style>
