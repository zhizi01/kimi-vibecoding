<script setup>
import { ImagePlus, Trash2 } from 'lucide-vue-next'
import { useSettings } from '../composables/useSettings.js'

const { settings, bgPreview, apply, pickImage, clearImage } = useSettings()
</script>

<template>
  <div class="section">
    <header class="section-head">
      <h2>背景</h2>
      <p class="section-desc">自定义背景图片、模糊与遮罩效果</p>
    </header>

    <div class="field">
      <label class="field-label">背景图片</label>
      <div class="bg-row">
        <div class="bg-thumb" :class="{ empty: !bgPreview }">
          <img v-if="bgPreview" :src="bgPreview" alt="背景图片预览" />
          <ImagePlus v-else :size="22" aria-hidden="true" />
        </div>
        <div class="bg-actions">
          <button class="icon-btn" @click="pickImage">
            <ImagePlus :size="15" aria-hidden="true" />
            {{ settings.bgImage ? '更换图片' : '选择图片' }}
          </button>
          <button
            v-if="settings.bgImage"
            class="icon-btn danger"
            aria-label="清除背景图片"
            @click="clearImage"
          >
            <Trash2 :size="15" aria-hidden="true" />
          </button>
        </div>
      </div>
      <p v-if="settings.bgImage" class="bg-path mono">{{ settings.bgImage }}</p>
    </div>

    <div class="field">
      <div class="field-row">
        <label class="field-label" for="blur-switch">背景模糊</label>
        <button
          id="blur-switch"
          class="switch"
          :class="{ on: settings.bgBlur }"
          role="switch"
          :aria-checked="settings.bgBlur"
          :disabled="!settings.bgImage"
          @click="apply({ bgBlur: !settings.bgBlur })"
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
          @input="apply({ bgBlurAmount: Number($event.target.value) })"
        />
        <span class="mono slider-value">{{ settings.bgBlurAmount }}px</span>
      </div>
    </div>

    <div class="field">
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
          @input="apply({ bgMaskOpacity: Number($event.target.value) / 100 })"
        />
        <span class="mono slider-value">{{ Math.round(settings.bgMaskOpacity * 100) }}%</span>
      </div>
      <p class="hint">遮罩越深，内容越清晰；调低可让背景图片更醒目</p>
    </div>

    <div class="divider" role="separator"></div>

    <div class="field">
      <div class="field-row">
        <label class="field-label" for="card-blur-switch">卡片模糊</label>
        <button
          id="card-blur-switch"
          class="switch"
          :class="{ on: settings.cardBlur }"
          role="switch"
          :aria-checked="settings.cardBlur"
          :disabled="!settings.bgImage"
          @click="apply({ cardBlur: !settings.cardBlur })"
        >
          <span class="knob"></span>
        </button>
      </div>
      <p class="hint">使用背景图片后，卡片进入半透明状态并对其后方内容模糊</p>
      <div class="slider-row" :class="{ disabled: !settings.bgImage || !settings.cardBlur }">
        <input
          type="range"
          min="0"
          max="30"
          step="1"
          :value="settings.cardBlurAmount"
          :disabled="!settings.bgImage || !settings.cardBlur"
          aria-label="卡片模糊度"
          @input="apply({ cardBlurAmount: Number($event.target.value) })"
        />
        <span class="mono slider-value">{{ settings.cardBlurAmount }}px</span>
      </div>
    </div>

    <div class="field">
      <label class="field-label">卡片透明度</label>
      <div class="slider-row" :class="{ disabled: !settings.bgImage }">
        <input
          type="range"
          min="50"
          max="100"
          step="5"
          :value="Math.round(settings.cardOpacity * 100)"
          :disabled="!settings.bgImage"
          aria-label="卡片透明度"
          @input="apply({ cardOpacity: Number($event.target.value) / 100 })"
        />
        <span class="mono slider-value">{{ Math.round(settings.cardOpacity * 100) }}%</span>
      </div>
      <p class="hint">数值越低，背景图片越能透出卡片</p>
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

.field-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  max-width: 420px;
}

.bg-row {
  display: flex;
  align-items: center;
  gap: 14px;
}

.bg-thumb {
  width: 120px;
  height: 72px;
  border-radius: 10px;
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

.bg-path {
  font-size: 12px;
  color: var(--text-muted);
  word-break: break-all;
}

.icon-btn.danger:hover:not(:disabled) {
  color: var(--danger);
  border-color: rgba(239, 68, 68, 0.45);
}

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

.slider-row {
  display: flex;
  align-items: center;
  gap: 12px;
  max-width: 420px;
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

.hint {
  font-size: 12px;
  color: var(--text-muted);
}

.divider {
  height: 1px;
  background: var(--border);
}
</style>
