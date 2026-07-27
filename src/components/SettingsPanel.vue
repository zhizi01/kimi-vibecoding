<script setup>
import { ImagePlus, Trash2, X, Sun, Moon } from 'lucide-vue-next'

const props = defineProps({
  settings: { type: Object, required: true }, // { theme, bgImage, bgBlur, bgBlurAmount, bgMaskOpacity }
  bgPreview: { type: String, default: '' }, // 背景图 data URL
})
const emit = defineEmits(['change', 'pick-image', 'clear-image', 'close'])

function update(patch) {
  emit('change', patch)
}
</script>

<template>
  <div class="overlay" role="dialog" aria-modal="true" aria-label="外观设置" @click.self="emit('close')">
    <div class="card panel">
      <header class="panel-head">
        <h2>外观设置</h2>
        <button class="close-btn" aria-label="关闭设置" @click="emit('close')">
          <X :size="18" />
        </button>
      </header>

      <!-- 主题 -->
      <section class="field">
        <label class="field-label">主题</label>
        <div class="segmented" role="radiogroup" aria-label="主题">
          <button
            class="seg-btn"
            :class="{ active: settings.theme === 'dark' }"
            role="radio"
            :aria-checked="settings.theme === 'dark'"
            @click="update({ theme: 'dark' })"
          >
            <Moon :size="14" aria-hidden="true" /> 暗色
          </button>
          <button
            class="seg-btn"
            :class="{ active: settings.theme === 'light' }"
            role="radio"
            :aria-checked="settings.theme === 'light'"
            @click="update({ theme: 'light' })"
          >
            <Sun :size="14" aria-hidden="true" /> 亮色
          </button>
        </div>
      </section>

      <!-- 背景图片 -->
      <section class="field">
        <label class="field-label">背景图片</label>
        <div class="bg-row">
          <div class="bg-thumb" :class="{ empty: !bgPreview }">
            <img v-if="bgPreview" :src="bgPreview" alt="背景图片预览" />
            <ImagePlus v-else :size="20" aria-hidden="true" />
          </div>
          <div class="bg-actions">
            <button class="icon-btn" @click="emit('pick-image')">
              <ImagePlus :size="15" aria-hidden="true" />
              {{ settings.bgImage ? '更换图片' : '选择图片' }}
            </button>
            <button
              v-if="settings.bgImage"
              class="icon-btn danger"
              aria-label="清除背景图片"
              @click="emit('clear-image')"
            >
              <Trash2 :size="15" aria-hidden="true" />
            </button>
          </div>
        </div>
      </section>

      <!-- 模糊 -->
      <section class="field">
        <div class="field-row">
          <label class="field-label" for="blur-switch">背景模糊</label>
          <button
            id="blur-switch"
            class="switch"
            :class="{ on: settings.bgBlur }"
            role="switch"
            :aria-checked="settings.bgBlur"
            :disabled="!settings.bgImage"
            @click="update({ bgBlur: !settings.bgBlur })"
          >
            <span class="knob"></span>
          </button>
        </div>
        <div class="slider-row" :class="{ disabled: !settings.bgBlur || !settings.bgImage }">
          <input
            type="range"
            min="0"
            max="30"
            step="1"
            :value="settings.bgBlurAmount"
            :disabled="!settings.bgBlur || !settings.bgImage"
            aria-label="模糊度"
            @input="update({ bgBlurAmount: Number($event.target.value) })"
          />
          <span class="mono slider-value">{{ settings.bgBlurAmount }}px</span>
        </div>
      </section>

      <!-- 遮罩度 -->
      <section class="field">
        <label class="field-label">图片遮罩度</label>
        <div class="slider-row" :class="{ disabled: !settings.bgImage }">
          <input
            type="range"
            min="0"
            max="95"
            step="5"
            :value="Math.round(settings.bgMaskOpacity * 100)"
            :disabled="!settings.bgImage"
            aria-label="遮罩度"
            @input="update({ bgMaskOpacity: Number($event.target.value) / 100 })"
          />
          <span class="mono slider-value">{{ Math.round(settings.bgMaskOpacity * 100) }}%</span>
        </div>
      </section>
    </div>
  </div>
</template>

<style scoped>
.overlay {
  position: fixed;
  inset: 0;
  z-index: 50;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(2, 6, 23, 0.55);
  backdrop-filter: blur(3px);
}

.panel {
  width: 420px;
  max-width: calc(100vw - 48px);
  max-height: calc(100vh - 64px);
  overflow-y: auto;
  padding: 22px 24px;
  display: flex;
  flex-direction: column;
  gap: 20px;
}

.panel-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.panel-head h2 {
  font-size: 17px;
}

.close-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  border: none;
  border-radius: 8px;
  background: transparent;
  color: var(--text-muted);
  cursor: pointer;
  transition:
    background-color 200ms ease,
    color 200ms ease;
}

.close-btn:hover {
  background: var(--surface-hover);
  color: var(--text);
}

.field {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.field-label {
  font-size: 13px;
  font-weight: 600;
  color: var(--text-muted);
}

.field-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.segmented {
  display: flex;
  gap: 8px;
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

.bg-row {
  display: flex;
  align-items: center;
  gap: 14px;
}

.bg-thumb {
  width: 96px;
  height: 60px;
  border-radius: 8px;
  border: 1px solid var(--border);
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--text-muted);
  background: var(--surface-hover);
  flex-shrink: 0;
}

.bg-thumb img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.bg-actions {
  display: flex;
  gap: 8px;
}

.icon-btn.danger:hover:not(:disabled) {
  color: var(--danger);
  border-color: rgba(239, 68, 68, 0.45);
}

/* 开关 */
.switch {
  position: relative;
  width: 44px;
  height: 24px;
  border-radius: 999px;
  border: 1px solid var(--border);
  background: var(--surface-hover);
  cursor: pointer;
  transition: background-color 200ms ease;
}

.switch:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.switch .knob {
  position: absolute;
  top: 2px;
  left: 2px;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: var(--text-muted);
  transition:
    left 200ms ease,
    background-color 200ms ease;
}

.switch.on {
  background: var(--accent-soft);
  border-color: var(--accent-border);
}

.switch.on .knob {
  left: 22px;
  background: var(--accent);
}

/* 滑杆 */
.slider-row {
  display: flex;
  align-items: center;
  gap: 12px;
}

.slider-row.disabled {
  opacity: 0.45;
}

.slider-row input[type='range'] {
  flex: 1;
  accent-color: var(--accent);
  height: 24px;
  cursor: pointer;
}

.slider-row input[type='range']:disabled {
  cursor: not-allowed;
}

.slider-value {
  width: 48px;
  text-align: right;
  font-size: 12px;
  color: var(--text-muted);
}
</style>
