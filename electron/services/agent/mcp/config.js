// MCP 服务器配置的读取与归一化。
//
// 用社区标准的 `.mcp.json` 格式（`{ "mcpServers": { ... } }`），这样从 Claude
// Desktop / Cursor 的配置里可以直接复制粘贴。
//
// 来源与优先级（同名服务器整体替换，字段不合并）：
//   1. <workspace>/.kimi-ai/mcp.json     项目级
//   2. ~/Documents/.kimi-vibecoding/mcp.json  用户级

import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'

export const DEFAULT_STARTUP_TIMEOUT_MS = 30000
export const DEFAULT_TOOL_TIMEOUT_MS = 120000

/** MCP 工具结果的字节上限，超出部分截断。 */
export const MAX_MCP_OUTPUT_BYTES = 20000

/** `${VAR}` 与 `${VAR:-default}` 插值。未定义且无默认值时替换为空串。 */
export function interpolateEnv(value, env = process.env) {
  if (typeof value !== 'string') return value
  return value.replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)(?::-([^}]*))?\}/g, (_m, name, fallback) => {
    const found = env[name]
    if (found != null && found !== '') return found
    return fallback ?? ''
  })
}

function interpolateDeep(value, env) {
  if (typeof value === 'string') return interpolateEnv(value, env)
  if (Array.isArray(value)) return value.map((v) => interpolateDeep(v, env))
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, interpolateDeep(v, env)]))
  }
  return value
}

async function readJson(filePath) {
  try {
    return JSON.parse(await fs.readFile(filePath, 'utf8'))
  } catch (err) {
    if (err.code === 'ENOENT') return null
    // 配置写坏了要让用户知道，而不是静默当作没有 MCP
    throw new Error(`MCP config ${filePath} is invalid: ${err.message}`)
  }
}

/**
 * 把一条原始配置归一化成内部形态。
 * @returns {object|null} 缺少 command 与 url 时返回 null
 */
function normalizeServer(name, raw, env) {
  const cfg = interpolateDeep(raw ?? {}, env)
  if (cfg.enabled === false) return null

  const base = {
    name,
    enabled: true,
    startupTimeoutMs: Number(cfg.startup_timeout_sec ?? cfg.startupTimeoutSec) * 1000 || DEFAULT_STARTUP_TIMEOUT_MS,
    toolTimeoutMs: Number(cfg.tool_timeout_sec ?? cfg.toolTimeoutSec) * 1000 || DEFAULT_TOOL_TIMEOUT_MS,
    disabledTools: Array.isArray(cfg.disabled_tools ?? cfg.disabledTools)
      ? (cfg.disabled_tools ?? cfg.disabledTools).map(String)
      : [],
  }

  if (cfg.command) {
    return {
      ...base,
      transport: 'stdio',
      command: String(cfg.command),
      args: Array.isArray(cfg.args) ? cfg.args.map(String) : [],
      env: cfg.env && typeof cfg.env === 'object' ? cfg.env : {},
      cwd: cfg.cwd ? String(cfg.cwd) : null,
    }
  }

  if (cfg.url) {
    return {
      ...base,
      transport: 'http',
      url: String(cfg.url),
      headers: cfg.headers && typeof cfg.headers === 'object' ? cfg.headers : {},
    }
  }

  return null
}

export function configPaths(workspaceRoot) {
  return {
    project: path.join(workspaceRoot, '.kimi-ai', 'mcp.json'),
    user: path.join(os.homedir(), 'Documents', '.kimi-vibecoding', 'mcp.json'),
  }
}

/**
 * 读取并合并 MCP 配置。
 * @returns {Promise<{ servers:object[], errors:string[] }>}
 */
export async function loadMcpConfig(workspaceRoot, env = process.env) {
  const paths = configPaths(workspaceRoot)
  const errors = []
  const merged = new Map()

  // 先用户级，后项目级，让项目级覆盖同名服务器
  for (const filePath of [paths.user, paths.project]) {
    let doc
    try {
      doc = await readJson(filePath)
    } catch (err) {
      errors.push(err.message)
      continue
    }
    if (!doc) continue

    const servers = doc.mcpServers ?? doc.servers ?? {}
    for (const [name, raw] of Object.entries(servers)) {
      const normalized = normalizeServer(name, raw, env)
      if (normalized) merged.set(name, normalized)
      else merged.delete(name)
    }
  }

  return { servers: [...merged.values()], errors }
}
