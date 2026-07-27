import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { app } from 'electron'

// 统一存储目录：当前系统用户的 Documents/.kimi-vibecoding
export function storeDir() {
  const dir = path.join(os.homedir(), 'Documents', '.kimi-vibecoding')
  fs.mkdirSync(dir, { recursive: true })
  return dir
}

export function storeFile(name) {
  return path.join(storeDir(), name)
}

// 从旧的 userData 位置迁移数据文件（仅在新文件不存在时）
export function migrateFromUserData(name) {
  const target = storeFile(name)
  if (fs.existsSync(target)) return
  try {
    const legacy = path.join(app.getPath('userData'), name === 'config.json' ? 'settings.json' : name)
    if (fs.existsSync(legacy)) fs.copyFileSync(legacy, target)
  } catch {
    // 迁移失败不影响首次启动
  }
}
