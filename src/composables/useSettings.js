import { computed, reactive, ref, watch } from 'vue'

// 外观设置单例：主进程 userData/settings.json 持久化，跨页面共享
const settings = reactive({
  theme: 'dark',
  scheme: 'emerald',
  bgImage: '',
  bgBlur: false,
  bgBlurAmount: 12,
  bgMaskOpacity: 0.55,
  cardBlur: true,
  cardBlurAmount: 10,
  cardOpacity: 0.8,
  apiBaseUrl: 'https://api.kimi.com/coding/v1',
  apiKey: '',
  model: 'k3-256k',
  approvalMode: 'smart',
})

const bgPreview = ref('')
let loaded = false
let saveTimer = null

function persist() {
  clearTimeout(saveTimer)
  saveTimer = setTimeout(() => {
    window.kimiAPI.saveSettings({ ...settings })
  }, 300)
}

// 页面卸载时立即冲刷未落盘的修改，防止防抖窗口内丢配置
window.addEventListener('beforeunload', () => {
  if (!saveTimer) return
  clearTimeout(saveTimer)
  saveTimer = null
  window.kimiAPI.saveSettingsNow({ ...settings })
})

async function refreshBgPreview() {
  bgPreview.value = settings.bgImage
    ? (await window.kimiAPI.getBackgroundImageData(settings.bgImage)) ?? ''
    : ''
}

// 主题 / 配色 / 背景状态同步到根元素，驱动 CSS 变量
watch(
  () => settings.theme,
  (v) => {
    document.documentElement.dataset.theme = v
  },
  { immediate: true }
)
watch(
  () => settings.scheme,
  (v) => {
    document.documentElement.dataset.scheme = v
  },
  { immediate: true }
)
watch(
  bgPreview,
  (v) => {
    document.documentElement.dataset.bg = v ? 'true' : 'false'
  },
  { immediate: true }
)
// 卡片模糊开关与不透明度同步到根元素
watch(
  () => settings.cardBlur,
  (v) => {
    document.documentElement.dataset.cardBlur = v ? 'true' : 'false'
  },
  { immediate: true }
)
watch(
  () => settings.cardOpacity,
  (v) => {
    document.documentElement.style.setProperty('--card-opacity', String(v))
  },
  { immediate: true }
)
watch(
  () => settings.cardBlurAmount,
  (v) => {
    document.documentElement.style.setProperty('--card-blur-px', `${v}px`)
  },
  { immediate: true }
)

export function useSettings() {
  async function load() {
    if (loaded) return
    loaded = true
    const saved = await window.kimiAPI.getSettings()
    Object.assign(settings, saved)
    await refreshBgPreview()
  }

  function apply(patch) {
    Object.assign(settings, patch)
    persist()
  }

  async function pickImage() {
    const filePath = await window.kimiAPI.pickBackgroundImage()
    if (!filePath) return
    apply({ bgImage: filePath })
    await refreshBgPreview()
  }

  function clearImage() {
    apply({ bgImage: '', bgBlur: false })
    bgPreview.value = ''
  }

  const bgBlurStyle = computed(() =>
    settings.bgBlur ? { filter: `blur(${settings.bgBlurAmount}px)` } : {}
  )

  return {
    settings,
    bgPreview,
    bgBlurStyle,
    load,
    apply,
    pickImage,
    clearImage,
  }
}
