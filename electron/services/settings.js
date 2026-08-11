import fs from 'node:fs'
import path from 'node:path'
import { dialog } from 'electron'
import { storeFile, migrateFromUserData } from './storeDir.js'

// 外观与授权设置，持久化到 ~/Documents/.kimi-vibecoding/config.json
const DEFAULTS = {
  theme: 'dark', // 'dark' | 'light'
  scheme: 'emerald', // 'emerald' | 'indigo' | 'ocean' | 'sunset'
  bgImage: '', // 背景图片文件路径，空为无
  bgBlur: false, // 是否模糊
  bgBlurAmount: 12, // 模糊度 px
  bgMaskOpacity: 0.55, // 遮罩不透明度 0-1
  cardBlur: true, // 卡片背景模糊（使用背景图片时）
  cardBlurAmount: 10, // 卡片模糊度 px
  cardOpacity: 0.8, // 卡片不透明度 0.5-1（使用背景图片时）
  // API 授权：本工具独立持有，与 Kimi CLI 无关
  apiBaseUrl: 'https://api.kimi.com/coding/v1',
  apiKey: '',
  model: 'k3-256k', // 对话模型
  approvalMode: 'smart', // 审批方式：'manual' 手动 | 'smart' 智能 | 'none' 无需
  // Agent 扩展能力：技能从 .kimi-ai/skills 发现，MCP 从 .kimi-ai/mcp.json 读取
  skillsEnabled: true,
  mcpEnabled: true,
}

function configFile() {
  migrateFromUserData('config.json')
  return storeFile('config.json')
}

export function getSettings() {
  try {
    const raw = JSON.parse(fs.readFileSync(configFile(), 'utf-8'))
    return { ...DEFAULTS, ...raw }
  } catch {
    return { ...DEFAULTS }
  }
}

export function saveSettings(patch) {
  const next = { ...getSettings(), ...patch }
  // storeFile 已确保目录存在；写失败时抛出，避免“看似保存成功”
  fs.writeFileSync(configFile(), JSON.stringify(next, null, 2), 'utf-8')
  return next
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
