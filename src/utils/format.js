// 数字与时间的展示格式化
export function formatTokens(n) {
  if (!Number.isFinite(n) || n <= 0) return '0'
  if (n >= 1e6) return `${(n / 1e6).toFixed(2)}M`
  if (n >= 1e3) return `${(n / 1e3).toFixed(1)}K`
  return String(Math.round(n))
}

export function formatNumber(n) {
  if (!Number.isFinite(n)) return '0'
  return n.toLocaleString('en-US')
}

export function formatRelative(ms) {
  if (!ms) return '—'
  const diff = Date.now() - ms
  if (diff < 60e3) return '刚刚'
  if (diff < 3600e3) return `${Math.floor(diff / 60e3)} 分钟前`
  if (diff < 86400e3) return `${Math.floor(diff / 3600e3)} 小时前`
  const days = Math.floor(diff / 86400e3)
  if (days < 30) return `${days} 天前`
  const d = new Date(ms)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

// 消息发送时间：当天显示 HH:MM，跨天显示 MM-DD HH:MM
export function formatTime(ms) {
  if (!ms) return ''
  const d = new Date(ms)
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  if (d.toDateString() === new Date().toDateString()) return hm
  return `${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${hm}`
}

// 粗略估算 token：CJK 约 1 字 1 token，其余约 4 字符 1 token（仅用于界面展示）
export function estimateTokens(text) {
  if (!text) return 0
  const cjk = (text.match(/[一-鿿＀-￿　-〿]/g) ?? []).length
  return Math.max(1, Math.round(cjk + (text.length - cjk) / 4))
}

// 配额重置倒计时
export function formatResetIn(iso) {
  if (!iso) return '—'
  const t = Date.parse(iso)
  if (Number.isNaN(t)) return '—'
  const diff = t - Date.now()
  if (diff <= 0) return '即将重置'
  const hours = Math.floor(diff / 3600e3)
  const minutes = Math.floor((diff % 3600e3) / 60e3)
  if (hours >= 24) {
    const days = Math.floor(hours / 24)
    return `${days} 天 ${hours % 24} 小时后重置`
  }
  if (hours >= 1) return `${hours} 小时 ${minutes} 分钟后重置`
  return `${minutes} 分钟后重置`
}

export function shortDate(dateKey) {
  // '2026-07-27' -> '07-27'
  return dateKey.slice(5)
}
