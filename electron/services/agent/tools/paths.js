// 工作区边界与路径解析。
//
// 这是整个 agent 最重要的安全边界：模型给出的任何路径，都必须在这里被收敛到
// 工作区内部。防御目标是 `../` 穿越、绝对路径逃逸、以及指向工作区外的符号链接。

import fs from 'node:fs/promises'
import path from 'node:path'

/** 永不允许 agent 读写的目录名。 */
const DENIED_SEGMENTS = new Set(['.git', 'node_modules', '.kimi-ai'])

export class PathEscapeError extends Error {
  constructor(displayPath) {
    super(`Error: ${displayPath} resolves outside the workspace and cannot be accessed.`)
    this.name = 'PathEscapeError'
  }
}

/** 大小写不敏感的文件系统上也能正确判断包含关系。 */
function isInside(root, target) {
  const rel = path.relative(root, target)
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))
}

/**
 * 把模型给的路径解析成工作区内的绝对路径。
 *
 * @param {string} workspaceRoot 已 canonicalize 的工作区根
 * @param {string} input         模型给的相对或绝对路径
 * @returns {string} 绝对路径
 * @throws {PathEscapeError} 越界时抛出
 */
export function resolveInWorkspace(workspaceRoot, input) {
  if (typeof input !== 'string' || !input.trim()) {
    throw new Error('Error: path must be a non-empty string.')
  }
  const raw = input.trim().replace(/^["']|["']$/g, '')
  const resolved = path.resolve(workspaceRoot, raw)
  if (!isInside(workspaceRoot, resolved)) throw new PathEscapeError(raw)
  return resolved
}

/**
 * 在 resolveInWorkspace 基础上再做一次 realpath 校验，挡住符号链接逃逸。
 * 文件不存在时校验其最近的已存在祖先（用于创建新文件的场景）。
 */
export async function resolveInWorkspaceSafe(workspaceRoot, input) {
  const resolved = resolveInWorkspace(workspaceRoot, input)

  let probe = resolved
  for (;;) {
    try {
      const real = await fs.realpath(probe)
      if (!isInside(workspaceRoot, real)) throw new PathEscapeError(input)
      break
    } catch (err) {
      if (err instanceof PathEscapeError) throw err
      const parent = path.dirname(probe)
      if (parent === probe) break
      probe = parent
    }
  }
  return resolved
}

/** 路径中是否命中禁止目录段。 */
export function isDeniedPath(workspaceRoot, absPath) {
  const rel = path.relative(workspaceRoot, absPath)
  if (!rel) return false
  return rel.split(path.sep).some((seg) => DENIED_SEGMENTS.has(seg))
}

/** 转成给模型看的相对路径，统一用正斜杠。 */
export function displayPath(workspaceRoot, absPath) {
  const rel = path.relative(workspaceRoot, absPath)
  if (!rel) return '.'
  if (rel.startsWith('..')) return absPath
  return rel.split(path.sep).join('/')
}

/** 校验每段文件名长度，提前给出比 ENAMETOOLONG 更有用的报错。 */
export function validatePathLength(absPath) {
  for (const seg of absPath.split(path.sep)) {
    if (Buffer.byteLength(seg, 'utf8') > 255) {
      throw new Error(
        `Error: file name exceeds the 255-character limit (${seg.length} characters). Please use a shorter file name.`
      )
    }
  }
}
