import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { dialog } from 'electron'
import { storeFile, migrateFromUserData } from './storeDir.js'

// 项目注册表：本软件内打开过的项目，持久化到 ~/Documents/.kimi-vibecoding/projects.json
function registryFile() {
  migrateFromUserData('projects.json')
  return storeFile('projects.json')
}

function load() {
  try {
    const raw = JSON.parse(fs.readFileSync(registryFile(), 'utf-8'))
    return Array.isArray(raw.projects) ? raw.projects : []
  } catch {
    return []
  }
}

function save(projects) {
  try {
    fs.writeFileSync(registryFile(), JSON.stringify({ projects }, null, 2), 'utf-8')
  } catch {
    // 写入失败不阻塞界面
  }
}

export function listProjects() {
  return load()
    .sort((a, b) => (b.lastOpenedAt ?? 0) - (a.lastOpenedAt ?? 0))
    // 标记硬盘上已不存在的工程，界面置灰展示
    .map((p) => ({ ...p, missing: !fs.existsSync(p.root) }))
}

export function addProject(root) {
  if (!root) return null
  const projects = load()
  const id = crypto.createHash('sha1').update(root).digest('hex').slice(0, 12)
  const existing = projects.find((p) => p.id === id)
  const now = Date.now()
  if (existing) {
    existing.lastOpenedAt = now
  } else {
    projects.push({
      id,
      root,
      name: path.basename(root),
      createdAt: now,
      lastOpenedAt: now,
    })
  }
  save(projects)
  return id
}

export function removeProject(id) {
  save(load().filter((p) => p.id !== id))
}

// 弹出目录选择框并登记项目
export async function pickAndAddProject(win) {
  const result = await dialog.showOpenDialog(win, {
    title: '选择项目文件夹',
    properties: ['openDirectory'],
  })
  if (result.canceled || !result.filePaths.length) return null
  return addProject(result.filePaths[0])
}
