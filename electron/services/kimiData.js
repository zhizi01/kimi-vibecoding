import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import readline from 'node:readline'

// Kimi Code CLI 的本地数据目录（~/.kimi-code）
const KIMI_HOME = path.join(os.homedir(), '.kimi-code')
const USAGES_URL = 'https://api.kimi.com/coding/v1/usages'
const DAY_MS = 24 * 60 * 60 * 1000

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf-8'))
  } catch {
    return null
  }
}

function sumUsage(usage) {
  if (!usage || typeof usage !== 'object') return 0
  let total = 0
  for (const v of Object.values(usage)) {
    if (typeof v === 'number' && Number.isFinite(v)) total += v
  }
  return total
}

function countLines(text) {
  if (typeof text !== 'string' || text.length === 0) return 0
  return text.split('\n').length
}

// 工具调用中实际写入的代码行数（Write 全文 / Edit 新内容）
function writtenLinesOfToolCall(event) {
  const name = event?.name
  const args = event?.args
  if (!args || typeof args !== 'object') return 0
  if (name === 'Write') return countLines(args.content)
  if (name === 'Edit') return countLines(args.new_string)
  return 0
}

function localDayKey(ms) {
  const d = new Date(ms)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

// 最近 7 天（含今天）的日期桶
function last7DayKeys() {
  const keys = []
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  for (let i = 6; i >= 0; i--) {
    keys.push(localDayKey(today.getTime() - i * DAY_MS))
  }
  return keys
}

async function scanWireFile(file, onRecord) {
  const stream = fs.createReadStream(file, { encoding: 'utf-8' })
  const rl = readline.createInterface({ input: stream, crlfDelay: Infinity })
  for await (const line of rl) {
    if (!line) continue
    let rec
    try {
      rec = JSON.parse(line)
    } catch {
      continue
    }
    onRecord(rec)
  }
}

// 扫描全部会话的 wire.jsonl，聚合项目用量与最近 7 天统计
async function scanSessions() {
  const sessionsRoot = path.join(KIMI_HOME, 'sessions')
  const projects = new Map() // workspaceId -> { totalTokens, sessionCount, lastActive }
  const dayKeys = last7DayKeys()
  const daySet = new Set(dayKeys)
  const daily = new Map(dayKeys.map((k) => [k, { tokens: 0, lines: 0 }]))

  let workspaceIds = []
  try {
    workspaceIds = fs
      .readdirSync(sessionsRoot, { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => e.name)
  } catch {
    return { projects, daily, dayKeys }
  }

  for (const wsId of workspaceIds) {
    const wsDir = path.join(sessionsRoot, wsId)
    let sessionIds = []
    try {
      sessionIds = fs
        .readdirSync(wsDir, { withFileTypes: true })
        .filter((e) => e.isDirectory() && e.name.startsWith('session_'))
        .map((e) => e.name)
    } catch {
      continue
    }

    const agg = projects.get(wsId) ?? { totalTokens: 0, sessionCount: 0, lastActive: 0 }

    for (const sessionId of sessionIds) {
      agg.sessionCount += 1
      const sessionDir = path.join(wsDir, sessionId)

      // state.json 的 updatedAt 作为活跃时间的兜底
      const state = readJson(path.join(sessionDir, 'state.json'))
      if (state?.updatedAt) {
        const t = Date.parse(state.updatedAt)
        if (!Number.isNaN(t)) agg.lastActive = Math.max(agg.lastActive, t)
      }

      const agentsDir = path.join(sessionDir, 'agents')
      let agentDirs = []
      try {
        agentDirs = fs
          .readdirSync(agentsDir, { withFileTypes: true })
          .filter((e) => e.isDirectory())
          .map((e) => path.join(agentsDir, e.name, 'wire.jsonl'))
          .filter((p) => fs.existsSync(p))
      } catch {
        continue
      }

      for (const wireFile of agentDirs) {
        try {
          await scanWireFile(wireFile, (rec) => {
            const time = typeof rec.time === 'number' ? rec.time : null
            if (rec.type === 'usage.record') {
              const tokens = sumUsage(rec.usage)
              agg.totalTokens += tokens
              if (time) {
                agg.lastActive = Math.max(agg.lastActive, time)
                const key = localDayKey(time)
                if (daySet.has(key)) daily.get(key).tokens += tokens
              }
            } else if (rec.type === 'context.append_loop_event' && rec.event?.type === 'tool.call') {
              const lines = writtenLinesOfToolCall(rec.event)
              if (lines > 0 && time) {
                const key = localDayKey(time)
                if (daySet.has(key)) daily.get(key).lines += lines
              }
            }
          })
        } catch {
          // 单个文件读取失败不影响整体
        }
      }
    }

    projects.set(wsId, agg)
  }

  return { projects, daily, dayKeys }
}

async function getProjects() {
  const workspacesFile = readJson(path.join(KIMI_HOME, 'workspaces.json'))
  const { projects } = await scanSessionsCache()
  const list = []

  const workspaces = workspacesFile?.workspaces ?? {}
  for (const [id, info] of Object.entries(workspaces)) {
    const agg = projects.get(id) ?? { totalTokens: 0, sessionCount: 0, lastActive: 0 }
    list.push({
      id,
      name: info.name ?? path.basename(info.root ?? id),
      root: info.root ?? '',
      lastOpenedAt: info.last_opened_at ?? null,
      totalTokens: agg.totalTokens,
      sessionCount: agg.sessionCount,
      lastActive: agg.lastActive || Date.parse(info.last_opened_at ?? '') || 0,
    })
  }

  list.sort((a, b) => b.lastActive - a.lastActive)
  return list
}

// 会话扫描结果在单次请求内复用（项目列表与 7 天统计各需要一次）
let scanCache = null
async function scanSessionsCache() {
  if (!scanCache) scanCache = scanSessions()
  return scanCache
}

async function getWeeklyStats() {
  const { daily, dayKeys } = await scanSessionsCache()
  return dayKeys.map((key) => ({
    date: key,
    tokens: daily.get(key).tokens,
    lines: daily.get(key).lines,
  }))
}

function parseQuotaRow(raw) {
  if (!raw || typeof raw !== 'object') return null
  const num = (v) => {
    const n = Number(v)
    return Number.isFinite(n) ? n : 0
  }
  return {
    limit: num(raw.limit),
    used: num(raw.used),
    remaining: num(raw.remaining),
    resetTime: raw.resetTime ?? null,
  }
}

async function getQuota() {
  const cred = readJson(path.join(KIMI_HOME, 'credentials', 'kimi-code.json'))
  if (!cred?.access_token) {
    return { ok: false, unsupported: true, error: '未找到登录凭证，暂不支持查询配额' }
  }

  // expires_at 兼容秒 / 毫秒两种格式
  const expiresAt = cred.expires_at > 1e12 ? cred.expires_at : cred.expires_at * 1000
  if (Number.isFinite(expiresAt) && expiresAt < Date.now()) {
    return { ok: false, unsupported: true, error: '登录凭证已过期，暂不支持查询配额' }
  }

  try {
    const res = await fetch(USAGES_URL, {
      headers: { Authorization: `Bearer ${cred.access_token}` },
      signal: AbortSignal.timeout(15000),
    })
    if (res.status === 401 || res.status === 403) {
      return { ok: false, unsupported: true, error: '当前账号 / API Key 暂无配额查询权限' }
    }
    if (!res.ok) {
      return { ok: false, error: `配额查询失败（HTTP ${res.status}）` }
    }
    const payload = await res.json()

    // 5 小时滚动窗口在 limits 数组中按窗口时长匹配（300 分钟）
    const fiveHourRaw = Array.isArray(payload.limits)
      ? payload.limits.find((l) => l?.window?.duration === 300)?.detail ?? payload.limits[0]?.detail
      : null

    return {
      ok: true,
      membership: payload.user?.membership?.level ?? null,
      fiveHour: parseQuotaRow(fiveHourRaw),
      weekly: parseQuotaRow(payload.usage),
    }
  } catch (err) {
    return { ok: false, error: `配额查询失败：${err?.message ?? '网络错误'}` }
  }
}

export async function getLaunchData() {
  scanCache = null // 每次刷新重新扫描
  const [projects, weekly, quota] = await Promise.all([getProjects(), getWeeklyStats(), getQuota()])
  return { projects, weekly, quota, generatedAt: Date.now() }
}
