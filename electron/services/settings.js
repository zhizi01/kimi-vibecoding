import fs from 'node:fs'
import path from 'node:path'
import { app, dialog } from 'electron'

// 启动页外观设置，持久化到 userData/settings.json
const DEFAULTS = {
  theme: 'dark', // 'dark' | 'light'
  scheme: 'emerald', // 'emerald' | 'indigo' | 'ocean' | 'sunset'
  bgImage: '', // 背景图片文件路径，空为无
  bgBlur: false, // 是否模糊
  bgBlurAmount: 12, // 模糊度 px
  bgMaskOpacity: 0.55, // 遮罩不透明度 0-1
  // API 授权：本工具独立持有，与 Kimi CLI 无关
  apiBaseUrl: 'https://api.kimi.com/coding/v1',
  apiKey: '',
}

const MAX_IMAGE_BYTES = 20 * 1024 * 1024
const IMAGE_MIME = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.bmp': 'image/bmp',
}

function settingsFile() {
  return path.join(app.getPath('userData'), 'settings.json')
}

export function getSettings() {
  try {
    const raw = JSON.parse(fs.readFileSync(settingsFile(), 'utf-8'))
    return { ...DEFAULTS, ...raw }
  } catch {
    return { ...DEFAULTS }
  }
}

export function saveSettings(patch) {
  const next = { ...getSettings(), ...patch }
  try {
    fs.writeFileSync(settingsFile(), JSON.stringify(next, null, 2), 'utf-8')
  } catch {
    // 写入失败不阻塞界面，设置仅在本次会话生效
  }
  return next
}

export async function pickBackgroundImage(win) {
  const result = await dialog.showOpenDialog(win, {
    title: '选择背景图片',
    properties: ['openFile'],
    filters: [{ name: '图片', extensions: Object.keys(IMAGE_MIME).map((e) => e.slice(1)) }],
  })
  if (result.canceled || !result.filePaths.length) return null
  return result.filePaths[0]
}

// 读取背景图片为 data URL，供渲染进程展示本地文件
export function getBackgroundImageData(filePath) {
  if (!filePath) return null
  const mime = IMAGE_MIME[path.extname(filePath).toLowerCase()]
  if (!mime) return null
  try {
    const stat = fs.statSync(filePath)
    if (stat.size > MAX_IMAGE_BYTES) return null
    const base64 = fs.readFileSync(filePath).toString('base64')
    return `data:${mime};base64,${base64}`
  } catch {
    return null
  }
}
