import fs from 'node:fs'
import path from 'node:path'

// .gitignore 规则缓存：rootPath -> rules[]
const ruleCache = new Map()

function loadRules(rootPath) {
  if (ruleCache.has(rootPath)) return ruleCache.get(rootPath)
  let rules = []
  try {
    rules = fs
      .readFileSync(path.join(rootPath, '.gitignore'), 'utf-8')
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith('#'))
  } catch {
    // 无 .gitignore 则无规则
  }
  ruleCache.set(rootPath, rules)
  return rules
}

// glob 转正则：** 跨层，* 单层，? 单字符
function globToRegex(pattern) {
  let re = pattern
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*\*/g, '')
    .replace(/\*/g, '[^/]*')
    .replace(//g, '.*')
    .replace(/\?/g, '[^/]')
  return new RegExp(`^${re}$`)
}

function matchRule(rule, relPath, isDir) {
  let negated = rule.startsWith('!')
  let pat = negated ? rule.slice(1) : rule
  if (!pat) return null

  // 仅匹配目录的规则
  let dirOnly = pat.endsWith('/')
  if (dirOnly) pat = pat.slice(0, -1)
  if (dirOnly && !isDir) return null

  // 去前导 /（相对根目录锚定）
  const anchored = pat.startsWith('/')
  if (anchored) pat = pat.slice(1)

  let matched
  if (!anchored && !pat.includes('/')) {
    // 无斜杠：匹配任意一层的路径段
    matched = relPath.split('/').some((seg) => globToRegex(pat).test(seg))
  } else {
    matched = globToRegex(pat).test(relPath)
    // 未锚定但含斜杠：允许出现在任意子层级
    if (!matched && !anchored) {
      matched = relPath.split('/').some((_, i, arr) => globToRegex(pat).test(arr.slice(i).join('/')))
    }
  }
  return matched ? !negated : null
}

export function isIgnored(rootPath, absPath, isDir) {
  const rules = loadRules(rootPath)
  if (!rules.length) return false
  const relPath = path.relative(rootPath, absPath).split(path.sep).join('/')
  let ignored = false
  for (const rule of rules) {
    const hit = matchRule(rule, relPath, isDir)
    if (hit !== null) ignored = hit
  }
  return ignored
}

// 目录列表（单层，懒加载）：目录在前，按名称排序；附带 gitignore 标记
export function listDir(dirPath, rootPath = dirPath) {
  let entries
  try {
    entries = fs.readdirSync(dirPath, { withFileTypes: true })
  } catch {
    return []
  }
  return entries
    .filter((e) => !e.name.startsWith('.')) // 隐藏文件不进列表
    .map((e) => {
      const p = path.join(dirPath, e.name)
      const isDir = e.isDirectory()
      return {
        name: e.name,
        path: p,
        isDir,
        ignored: isIgnored(rootPath, p, isDir),
      }
    })
    .sort((a, b) => Number(b.isDir) - Number(a.isDir) || a.name.localeCompare(b.name))
}

/* ===== 文件预览：类型判定、读取与写回 ===== */

const IMAGE_MIME = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.bmp': 'image/bmp',
  '.ico': 'image/x-icon',
  '.avif': 'image/avif',
}
// 仅 Chromium 可播放的容器，其余格式不假装支持预览
const VIDEO_MIME = {
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.m4v': 'video/x-m4v',
}

export const TEXT_MAX = 2 * 1024 * 1024 // 文本预览上限 2MB
export const MEDIA_MAX = 20 * 1024 * 1024 // 图片 / 视频预览上限 20MB

export function previewKind(filePath) {
  const ext = path.extname(filePath).toLowerCase()
  if (IMAGE_MIME[ext]) return 'image'
  if (VIDEO_MIME[ext]) return 'video'
  return 'text'
}

export function mimeOf(filePath) {
  const ext = path.extname(filePath).toLowerCase()
  return IMAGE_MIME[ext] ?? VIDEO_MIME[ext] ?? 'text/plain'
}

// 前 8KB 含 NUL 视为二进制
export function isBinaryBuffer(buf) {
  const n = Math.min(buf.length, 8192)
  for (let i = 0; i < n; i++) if (buf[i] === 0) return true
  return false
}

// 解析 root 内相对路径，防越界
function resolveInside(root, relPath) {
  const base = path.resolve(root)
  const abs = path.resolve(base, relPath)
  if (abs !== base && !abs.startsWith(base + path.sep)) return null
  return abs
}

// 读取工作区文件用于预览：文本 UTF-8，图片 / 视频 data URL
export function readWorkFile(root, relPath) {
  const abs = resolveInside(root, relPath)
  if (!abs) return { ok: false, error: '非法路径' }
  let stat
  try {
    stat = fs.statSync(abs)
  } catch {
    return { ok: false, error: '文件不存在' }
  }
  if (!stat.isFile()) return { ok: false, error: '不是文件' }
  const kind = previewKind(abs)
  if (kind === 'text') {
    if (stat.size > TEXT_MAX) return { ok: false, error: '文件过大（>2MB），不支持预览' }
    const buf = fs.readFileSync(abs)
    if (isBinaryBuffer(buf)) return { ok: false, error: '二进制文件，不支持预览' }
    return { ok: true, kind, name: path.basename(abs), content: buf.toString('utf-8') }
  }
  if (stat.size > MEDIA_MAX) return { ok: false, error: '媒体文件过大（>20MB），不支持预览' }
  const buf = fs.readFileSync(abs)
  return {
    ok: true,
    kind,
    name: path.basename(abs),
    dataUrl: `data:${mimeOf(abs)};base64,${buf.toString('base64')}`,
  }
}

// 写回工作区文件（预览中的再次修改）
export function writeWorkFile(root, relPath, content) {
  const abs = resolveInside(root, relPath)
  if (!abs) return { ok: false, error: '非法路径' }
  try {
    fs.writeFileSync(abs, content ?? '', 'utf-8')
    return { ok: true }
  } catch (err) {
    return { ok: false, error: err?.message ?? '写入失败' }
  }
}
