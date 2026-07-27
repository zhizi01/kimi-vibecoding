<script setup>
import { Sun, Moon } from 'lucide-vue-next'

const props = defineProps({
  theme: { type: String, default: 'dark' },
})
const emit = defineEmits(['toggle'])
</script>

<template>
  <button
    class="icon-btn"
    :aria-label="theme === 'dark' ? '切换到亮色主题' : '切换到暗色主题'"
    :title="theme === 'dark' ? '切换到亮色主题' : '切换到暗色主题'"
    @click="emit('toggle')"
  >
    <Sun v-if="theme === 'dark'" :size="16" aria-hidden="true" />
    <Moon v-else :size="16" aria-hidden="true" />
  </button>
</template>
