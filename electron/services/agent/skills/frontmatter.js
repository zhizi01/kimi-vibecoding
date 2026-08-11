// SKILL.md 的 YAML frontmatter 解析。
//
// 只支持技能声明实际会用到的 YAML 子集：标量、引号字符串、单层列表、单层嵌套
// 映射。不引第三方 YAML 库是有意的 —— frontmatter 来自用户目录，全功能 YAML
// 解析器的攻击面（锚点、自定义标签、别名炸弹）远大于这里的收益。

/** frontmatter 超过这个大小就不解析，避免正文被误当成 frontmatter。 */
export const MAX_FRONTMATTER_BYTES = 4096

function stripQuotes(value) {
  const v = value.trim()
  if (v.length >= 2 && ((v[0] === '"' && v.at(-1) === '"') || (v[0] === "'" && v.at(-1) === "'"))) {
    return v.slice(1, -1).replace(/\\"/g, '"')
  }
  return v
}

function coerce(value) {
  const v = stripQuotes(value)
  if (v === 'true') return true
  if (v === 'false') return false
  if (v === '' || v === '~' || v === 'null') return null
  return v
}

/** 逗号或空格分隔的字符串转数组，但保留括号内的分隔符（`Bash(git diff:*)` 不能被拆开）。 */
export function splitToolList(raw) {
  if (Array.isArray(raw)) return raw.map((s) => String(s).trim()).filter(Boolean)
  if (typeof raw !== 'string') return []

  const out = []
  let current = ''
  let depth = 0
  for (const ch of raw) {
    if (ch === '(' || ch === '[') depth++
    else if (ch === ')' || ch === ']') depth = Math.max(0, depth - 1)

    if (depth === 0 && (ch === ',' || ch === ' ')) {
      if (current.trim()) out.push(current.trim())
      current = ''
    } else {
      current += ch
    }
  }
  if (current.trim()) out.push(current.trim())
  return out
}

/**
 * 拆出 frontmatter 与正文。
 * @returns {{ data:object, body:string }}
 */
export function parseFrontmatter(text) {
  const normalized = text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n')

  if (!normalized.startsWith('---\n')) return { data: {}, body: normalized }

  const end = normalized.indexOf('\n---', 3)
  if (end === -1) return { data: {}, body: normalized }

  const raw = normalized.slice(4, end)
  if (Buffer.byteLength(raw, 'utf8') > MAX_FRONTMATTER_BYTES) {
    return { data: {}, body: normalized }
  }

  // 结束标记后跳过该行剩余部分与换行
  const afterMarker = normalized.indexOf('\n', end + 1)
  const body = afterMarker === -1 ? '' : normalized.slice(afterMarker + 1)

  return { data: parseBlock(raw), body }
}

function parseBlock(raw) {
  const data = {}
  const lines = raw.split('\n')

  let currentKey = null
  let listBuffer = null
  let mapBuffer = null

  const flush = () => {
    if (currentKey && listBuffer) data[currentKey] = listBuffer
    if (currentKey && mapBuffer) data[currentKey] = mapBuffer
    listBuffer = null
    mapBuffer = null
  }

  for (const line of lines) {
    if (!line.trim() || line.trim().startsWith('#')) continue

    const indented = /^\s/.test(line)

    // 列表项
    if (indented && /^\s*-\s+/.test(line)) {
      listBuffer = listBuffer ?? []
      listBuffer.push(coerce(line.replace(/^\s*-\s+/, '')))
      continue
    }

    // 嵌套映射项
    if (indented && line.includes(':')) {
      const idx = line.indexOf(':')
      mapBuffer = mapBuffer ?? {}
      mapBuffer[line.slice(0, idx).trim()] = coerce(line.slice(idx + 1))
      continue
    }

    // 顶层 key
    const idx = line.indexOf(':')
    if (idx === -1) continue

    flush()
    currentKey = line.slice(0, idx).trim()
    const rest = line.slice(idx + 1).trim()

    if (rest === '') {
      // 值在后续缩进行里
      continue
    }

    // 行内数组
    if (rest.startsWith('[') && rest.endsWith(']')) {
      data[currentKey] = rest
        .slice(1, -1)
        .split(',')
        .map((s) => coerce(s))
        .filter((s) => s !== null && s !== '')
      currentKey = null
      continue
    }

    data[currentKey] = coerce(rest)
    currentKey = null
  }

  flush()
  return data
}
