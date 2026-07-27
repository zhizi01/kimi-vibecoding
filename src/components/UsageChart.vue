<script setup>
import { onMounted, onBeforeUnmount, nextTick, ref, watch } from 'vue'
import * as echarts from 'echarts'
import { formatTokens, formatNumber, shortDate } from '../utils/format.js'

const props = defineProps({
  data: { type: Array, default: () => [] }, // [{ date, tokens, lines }]
  loading: { type: Boolean, default: false },
  theme: { type: String, default: 'dark' }, // 主题与配色变化时重绘
  scheme: { type: String, default: 'emerald' },
})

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
    axis: cssVar('--text-muted') || '#8b9bb4',
    axisLine: cssVar('--border') || '#22304a',
    splitLine: hexToRgba(cssVar('--border') || '#22304a', 0.55),
    tooltipBg: cssVar('--surface') || '#121a2b',
    tooltipBorder: cssVar('--border') || '#22304a',
    tooltipText: cssVar('--text') || '#f1f5f9',
    bar: hexToRgba(info, 0.5),
    barHover: hexToRgba(info, 0.8),
    line: accent,
    area: hexToRgba(accent, 0.18),
  }
}

const chartEl = ref(null)
let chart = null
let resizeObserver = null

function buildOption(data) {
  const c = currentPalette()
  const dates = data.map((d) => shortDate(d.date))
  const tokens = data.map((d) => d.tokens)
  const lines = data.map((d) => d.lines)

  return {
    backgroundColor: 'transparent',
    grid: { left: 56, right: 52, top: 42, bottom: 30 },
    legend: {
      top: 4,
      right: 0,
      textStyle: { color: c.axis, fontSize: 12 },
      itemWidth: 14,
      itemHeight: 8,
      data: ['Tokens', '代码行数'],
    },
    tooltip: {
      trigger: 'axis',
      backgroundColor: c.tooltipBg,
      borderColor: c.tooltipBorder,
      textStyle: { color: c.tooltipText, fontSize: 12, fontFamily: 'Fira Code, monospace' },
      formatter(params) {
        const lines = [params[0]?.axisValue ?? '']
        for (const p of params) {
          const v = p.seriesName === 'Tokens' ? formatTokens(p.value) : formatNumber(p.value)
          lines.push(`${p.marker} ${p.seriesName}：${v}`)
        }
        return lines.join('<br/>')
      },
    },
    xAxis: {
      type: 'category',
      data: dates,
      boundaryGap: true,
      axisLine: { lineStyle: { color: c.axisLine } },
      axisTick: { show: false },
      axisLabel: { color: c.axis, fontSize: 11, fontFamily: 'Fira Code, monospace' },
    },
    yAxis: [
      {
        type: 'value',
        name: 'Tokens',
        nameTextStyle: { color: c.axis, fontSize: 11 },
        axisLabel: {
          color: c.axis,
          fontSize: 11,
          fontFamily: 'Fira Code, monospace',
          formatter: (v) => formatTokens(v),
        },
        splitLine: { lineStyle: { color: c.splitLine } },
      },
      {
        type: 'value',
        name: '行数',
        nameTextStyle: { color: c.axis, fontSize: 11 },
        axisLabel: { color: c.axis, fontSize: 11, fontFamily: 'Fira Code, monospace' },
        splitLine: { show: false },
      },
    ],
    series: [
      {
        name: '代码行数',
        type: 'bar',
        yAxisIndex: 1,
        data: lines,
        barWidth: '42%',
        itemStyle: { color: c.bar, borderRadius: [4, 4, 0, 0] },
        emphasis: { itemStyle: { color: c.barHover } },
      },
      {
        name: 'Tokens',
        type: 'line',
        smooth: true,
        data: tokens,
        symbol: 'circle',
        symbolSize: 7,
        lineStyle: { width: 2.5, color: c.line },
        itemStyle: { color: c.line, borderColor: c.tooltipBg, borderWidth: 2 },
        // 趋势图填充 20% 透明度（ui-ux-pro-max 图表规范）
        areaStyle: { color: c.area },
        emphasis: { scale: 1.4 },
      },
    ],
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

watch([() => props.data, () => props.loading, () => props.theme, () => props.scheme], () => render(), {
  deep: true,
})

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
      <p class="hint">Tokens 消耗与代码行数</p>
    </header>
    <div v-if="loading" class="sk-chart" aria-busy="true"></div>
    <div v-else ref="chartEl" class="chart" role="img" aria-label="最近七天 Tokens 趋势与代码行数柱状图"></div>
  </section>
</template>

<style scoped>
.chart-panel {
  padding: 20px 22px;
  display: flex;
  flex-direction: column;
  min-height: 0;
}

.panel-head {
  display: flex;
  align-items: baseline;
  gap: 10px;
  margin-bottom: 8px;
}

.panel-head h2 {
  font-size: 16px;
}

.hint {
  font-size: 12px;
  color: var(--text-muted);
}

.chart {
  flex: 1;
  min-height: 280px;
}

.sk-chart {
  flex: 1;
  min-height: 280px;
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
