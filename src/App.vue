<script setup>
import { onMounted } from 'vue'
import { useSettings } from './composables/useSettings.js'

const { settings, bgPreview, bgBlurStyle, load } = useSettings()

onMounted(() => load())
</script>

<template>
  <!-- 自定义背景图层 -->
  <div v-if="bgPreview" class="bg-layer" aria-hidden="true">
    <img :src="bgPreview" :style="bgBlurStyle" alt="" />
  </div>
  <div
    v-if="bgPreview"
    class="bg-mask"
    :style="{ opacity: settings.bgMaskOpacity }"
    aria-hidden="true"
  ></div>

  <router-view />
</template>
