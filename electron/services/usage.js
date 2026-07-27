import fs from 'node:fs'
import { storeFile, migrateFromUserData } from './storeDir.js'

// 用量账本：本软件内每一次 API 调用的实际消耗，
// JSONL 追加写入 ~/Documents/.kimi-vibecoding/usage.jsonl
// 记录格式: { time, projectId, model, input, output, lines }
const DAY_MS = 24 * 60 * 60 * 1000

function ledgerFile() {
  migrateFromUserData('usage.jsonl')
  return storeFile('usage.jsonl')
}

// 供后续聊天/编辑功能调用：记录一次 API 实际用量
export function recordUsage(entry) {
  if (!entry || typeof entry !== 'object') return
  const rec = {
    time: entry.time ?? Date.now(),
    projectId: entry.projectId ?? '',
    model: entry.model ?? '',
    input: Number(entry.input) || 0,
    output: Number(entry.output) || 0,
    lines: Number(entry.lines) || 0,
  }
  try {
    fs.appendFileSync(ledgerFile(), JSON.stringify(rec) + '\n', 'utf-8')
  } catch {
    // 账本写入失败不阻塞功能
  }
}

export function readUsageEntries() {
  try {
    return fs
      .readFileSync(ledgerFile(), 'utf-8')
      .split('\n')
      .filter(Boolean)
      .map((line) => {
        try {
          return JSON.parse(line)
        } catch {
          return null
        }
      })
      .filter(Boolean)
  } catch {
    return []
  }
}

function localDayKey(ms) {
  const d = new Date(ms)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function last7DayKeys() {
  const keys = []
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  for (let i = 6; i >= 0; i--) keys.push(localDayKey(today.getTime() - i * DAY_MS))
  return keys
}

// 聚合：项目维度总 tokens + 最近 7 天 tokens/代码行数
export function aggregateUsage() {
  const entries = readUsageEntries()
  const byProject = new Map() // projectId -> { totalTokens, totalLines, lastActive }
  const dayKeys = last7DayKeys()
  const daySet = new Set(dayKeys)
  const daily = new Map(dayKeys.map((k) => [k, { tokens: 0, lines: 0 }]))

  for (const e of entries) {
    const tokens = (Number(e.input) || 0) + (Number(e.output) || 0)
    const lines = Number(e.lines) || 0
    const agg = byProject.get(e.projectId) ?? { totalTokens: 0, totalLines: 0, lastActive: 0 }
    agg.totalTokens += tokens
    agg.totalLines += lines
    if (e.time) agg.lastActive = Math.max(agg.lastActive, e.time)
    byProject.set(e.projectId, agg)

    if (e.time) {
      const key = localDayKey(e.time)
      if (daySet.has(key)) {
        daily.get(key).tokens += tokens
        daily.get(key).lines += lines
      }
    }
  }

  return {
    byProject,
    weekly: dayKeys.map((key) => ({
      date: key,
      tokens: daily.get(key).tokens,
      lines: daily.get(key).lines,
    })),
  }
}
