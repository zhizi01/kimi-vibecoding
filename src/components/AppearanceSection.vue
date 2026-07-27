<script setup>
import { Sun, Moon, Check } from 'lucide-vue-next'
import { useSettings } from '../composables/useSettings.js'

const { settings, apply } = useSettings()

// 配色方案预览色（固定值，仅用于色板展示；实际效果由 CSS 变量驱动）
const schemes = [
  { id: 'emerald', name: '森绿', desc: '代码与生长', from: '#22c55e', to: '#10b981' },
  { id: 'indigo', name: '靛紫', desc: '沉静与专业', from: '#818cf8', to: '#6366f1' },
  { id: 'ocean', name: '海蓝', desc: '清晰与信任', from: '#38bdf8', to: '#2563eb' },
  { id: 'sunset', name: '暖橙', desc: '活力与温度', from: '#fbbf24', to: '#f97316' },
]
</script>

<template>
  <div class="section">
    <header class="section-head">
      <h2>外观</h2>
      <p class="section-desc">主题模式与全局配色方案</p>
    </header>

    <div class="field">
      <label class="field-label">主题模式</label>
      <div class="segmented" role="radiogroup" aria-label="主题模式">
        <button
          class="seg-btn"
          :class="{ active: settings.theme === 'dark' }"
          role="radio"
          :aria-checked="settings.theme === 'dark'"
          @click="apply({ theme: 'dark' })"
        >
          <Moon :size="15" aria-hidden="true" /> 暗色
        </button>
        <button
          class="seg-btn"
          :class="{ active: settings.theme === 'light' }"
          role="radio"
          :aria-checked="settings.theme === 'light'"
          @click="apply({ theme: 'light' })"
        >
          <Sun :size="15" aria-hidden="true" /> 亮色
        </button>
      </div>
    </div>

    <div class="field">
      <label class="field-label">配色方案</label>
      <div class="scheme-grid" role="radiogroup" aria-label="配色方案">
        <button
          v-for="s in schemes"
          :key="s.id"
          class="scheme-card clickable"
          :class="{ active: settings.scheme === s.id }"
          role="radio"
          :aria-checked="settings.scheme === s.id"
          @click="apply({ scheme: s.id })"
        >
          <span class="swatch" :style="{ background: `linear-gradient(135deg, ${s.from}, ${s.to})` }">
            <Check v-if="settings.scheme === s.id" :size="16" aria-hidden="true" />
          </span>
          <span class="scheme-name">{{ s.name }}</span>
          <span class="scheme-desc">{{ s.desc }}</span>
        </button>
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
  gap: 12px;
}

.field-label {
  font-size: 13px;
  font-weight: 600;
  color: var(--text-muted);
}

.segmented {
  display: flex;
  gap: 10px;
  max-width: 340px;
}

.seg-btn {
  flex: 1;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 44px;
  border-radius: 10px;
  border: 1px solid var(--border);
  background: transparent;
  color: var(--text-muted);
  font-family: var(--sans);
  font-size: 14px;
  cursor: pointer;
  transition:
    border-color 200ms ease,
    color 200ms ease,
    background-color 200ms ease;
}

.seg-btn:hover {
  border-color: var(--accent-border);
}

.seg-btn.active {
  color: var(--accent);
  border-color: var(--accent-border);
  background: var(--accent-soft);
}

.scheme-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(130px, 1fr));
  gap: 12px;
}

.scheme-card {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 6px;
  padding: 14px;
  border: 1px solid var(--border);
  border-radius: 12px;
  background: transparent;
  color: var(--text);
  font-family: var(--sans);
  text-align: left;
}

.scheme-card.active {
  border-color: var(--accent-border);
  background: var(--accent-soft);
}

.swatch {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  border-radius: 10px;
  color: #fff;
  margin-bottom: 2px;
}

.scheme-name {
  font-size: 14px;
  font-weight: 600;
}

.scheme-desc {
  font-size: 12px;
  color: var(--text-muted);
}
</style>
