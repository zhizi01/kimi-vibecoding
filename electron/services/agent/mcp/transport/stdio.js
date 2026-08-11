// MCP stdio 传输：起一个子进程，用换行分隔的 JSON-RPC 通信。
//
// Windows 上有个必须处理的坑：npm 把 `npx` / `npm` / `pnpm` / `yarn` 装成 `.cmd`
// 批处理垫片，根本没有 `npx.exe`。直接 spawn('npx') 会 ENOENT，所以要先按
// PATHEXT 在 PATH 里把裸命令解析成真实的启动器路径。

import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const IS_WINDOWS = process.platform === 'win32'

/** 在 PATH 上按 PATHEXT 解析裸命令。找不到就原样返回，让 spawn 自己报错。 */
export function resolveCommand(command) {
  if (!IS_WINDOWS) return command
  if (command.includes(path.sep) || command.includes('/')) return command
  if (path.extname(command)) return command

  const exts = (process.env.PATHEXT ?? '.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean)
  const dirs = (process.env.PATH ?? '').split(path.delimiter).filter(Boolean)

  for (const dir of dirs) {
    for (const ext of exts) {
      const candidate = path.join(dir, command + ext)
      try {
        if (fs.statSync(candidate).isFile()) return candidate
      } catch {
        // 继续找下一个
      }
    }
  }
  return command
}

export class StdioTransport {
  #child = null
  #buffer = ''
  #onMessage = null
  #onClose = null
  #stderr = ''

  constructor(config) {
    this.config = config
  }

  get stderrLog() {
    return this.#stderr
  }

  async start({ onMessage, onClose }) {
    this.#onMessage = onMessage
    this.#onClose = onClose

    const command = resolveCommand(this.config.command)

    this.#child = spawn(command, this.config.args ?? [], {
      cwd: this.config.cwd ?? undefined,
      env: { ...process.env, ...this.config.env },
      stdio: ['pipe', 'pipe', 'pipe'],
      // .cmd 垫片必须经 shell 才能执行
      shell: IS_WINDOWS && /\.(cmd|bat)$/i.test(command),
      windowsHide: true,
    })

    this.#child.on('error', (err) => {
      this.#onClose?.(new Error(`Failed to spawn MCP server '${this.config.name}': ${err.message}`))
    })

    this.#child.stdout.on('data', (chunk) => this.#ingest(chunk))

    this.#child.stderr.on('data', (chunk) => {
      // 只留尾部：MCP 服务器的 stderr 常有大量启动日志，但排错只看最后一段
      this.#stderr = (this.#stderr + chunk.toString('utf8')).slice(-8000)
    })

    this.#child.on('close', (code) => {
      const detail = this.#stderr.trim() ? `\n${this.#stderr.trim().slice(-800)}` : ''
      this.#onClose?.(new Error(`MCP server '${this.config.name}' exited (code ${code})${detail}`))
    })
  }

  #ingest(chunk) {
    this.#buffer += chunk.toString('utf8')
    let index
    while ((index = this.#buffer.indexOf('\n')) !== -1) {
      const line = this.#buffer.slice(0, index).trim()
      this.#buffer = this.#buffer.slice(index + 1)
      if (!line) continue
      try {
        this.#onMessage?.(JSON.parse(line))
      } catch {
        // 有些服务器会往 stdout 打非协议日志，忽略而不是崩掉连接
      }
    }
  }

  send(message) {
    if (!this.#child?.stdin.writable) {
      throw new Error(`MCP server '${this.config.name}' is not running`)
    }
    this.#child.stdin.write(`${JSON.stringify(message)}\n`)
  }

  close() {
    if (!this.#child) return
    this.#onClose = null
    try {
      this.#child.stdin.end()
    } catch {
      // 已关闭
    }
    this.#child.kill()
    this.#child = null
  }
}
