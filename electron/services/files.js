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
