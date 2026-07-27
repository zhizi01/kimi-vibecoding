import { getSettings } from './settings.js'
import { listProjects } from './projects.js'
import { aggregateUsage } from './usage.js'

// 配额查询：走工具内单独配置的 API 授权（设置页维护），与 Kimi CLI 无关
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

export async function getQuota() {
  const { apiBaseUrl, apiKey } = getSettings()
  if (!apiKey) {
    return { ok: false, unsupported: true, error: '尚未配置 API 授权，请前往设置页填写 API Key' }
  }

  const url = `${(apiBaseUrl || '').replace(/\/+$/, '')}/usages`
  try {
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(15000),
    })
    if (res.status === 401 || res.status === 403) {
      return { ok: false, unsupported: true, error: '当前 API Key 暂无配额查询权限，请在设置页检查授权' }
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

// 测试授权连通性（设置页“测试连接”）
export async function testAuth() {
  const result = await getQuota()
  if (result.ok) return { ok: true, membership: result.membership }
  return { ok: false, error: result.error }
}

function getProjects() {
  const { byProject } = aggregateUsage()
  return listProjects().map((p) => {
    const agg = byProject.get(p.id) ?? { totalTokens: 0, lastActive: 0 }
    return {
      id: p.id,
      name: p.name,
      root: p.root,
      totalTokens: agg.totalTokens,
      lastActive: Math.max(agg.lastActive, p.lastOpenedAt ?? 0),
    }
  })
}

export async function getLaunchData() {
  const { weekly } = aggregateUsage()
  const [projects, quota] = await Promise.all([Promise.resolve(getProjects()), getQuota()])
  return { projects, weekly, quota, generatedAt: Date.now() }
}
