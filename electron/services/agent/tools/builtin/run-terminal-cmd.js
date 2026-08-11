// run_terminal_cmd —— 执行 shell 命令。
//
// 输出格式沿用 grok-build：首行 `exit: {code}`，之后是命令输出。模型只要看第一行
// 就知道成败，不用去猜。超时后 Windows 走 taskkill /T 连带杀掉整棵进程树，POSIX
// 杀进程组（SIGTERM，1 秒后升级 SIGKILL），避免留下孤儿进程。

import { spawn } from 'node:child_process'
import { truncateMiddle } from '../truncate.js'

export const DEFAULT_TIMEOUT_MS = 120000
export const MAX_TIMEOUT_MS = 300000
const MAX_OUTPUT_BYTES = 30000
const SIGKILL_GRACE_MS = 1000

const IS_WINDOWS = process.platform === 'win32'

function shellFor(command) {
  if (IS_WINDOWS) {
    // -NoProfile 让行为可预测，不受用户 profile 影响
    return { file: 'powershell.exe', args: ['-NoProfile', '-NonInteractive', '-Command', command] }
  }
  return { file: process.env.SHELL || '/bin/bash', args: ['-lc', command] }
}

/** trim 后以裸 `&` 结尾（排除 `&&` 和 `>&`）。 */
function hasTrailingBackgroundOperator(command) {
  const t = command.trimEnd()
  if (!t.endsWith('&')) return false
  if (t.endsWith('&&')) return false
  if (t.length >= 2 && t[t.length - 2] === '>') return false
  return true
}

function killTree(child) {
  if (child.killed || child.exitCode !== null) return
  if (IS_WINDOWS) {
    try {
      spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
    } catch {
      child.kill()
    }
    return
  }
  try {
    process.kill(-child.pid, 'SIGTERM')
  } catch {
    child.kill('SIGTERM')
  }
  setTimeout(() => {
    try {
      process.kill(-child.pid, 'SIGKILL')
    } catch {
      // 已退出
    }
  }, SIGKILL_GRACE_MS).unref?.()
}

export const runTerminalCmdTool = {
  name: 'run_terminal_cmd',
  kind: 'execute',
  readOnly: false,
  description: `Run a ${IS_WINDOWS ? 'PowerShell' : 'bash'} command in the workspace and return its output.

Usage notes:
- You can specify an optional timeout in milliseconds (max ${MAX_TIMEOUT_MS}). If not specified, commands time out after ${DEFAULT_TIMEOUT_MS}ms.
- When the timeout fires, the whole process tree is killed.
- If the output exceeds ${MAX_OUTPUT_BYTES} characters, the middle is truncated — you keep the beginning and the end.
- The command runs in the workspace root. Use \`cd\` within the command if you need a different directory.
- Do NOT use this for file operations: use \`read_file\`, \`search_replace\`, \`glob\`, and \`grep\` instead — they are faster and give better output.
- Never use \`echo\` to communicate with the user. Put your message in your response text.
- Do not end the command with '&'. Background execution is not supported here.${
    IS_WINDOWS
      ? "\n- This is PowerShell: use PowerShell syntax. Unix utilities like `sed`, `awk`, and `find` may not be available."
      : ''
  }`,
  parameters: {
    type: 'object',
    properties: {
      command: { type: 'string', description: `The ${IS_WINDOWS ? 'PowerShell' : 'bash'} command to run.` },
      description: {
        type: 'string',
        description:
          'One sentence explanation as to why this command needs to be run and how it contributes to the goal.',
      },
      timeout: {
        type: 'integer',
        description: `Optional timeout in milliseconds (max ${MAX_TIMEOUT_MS}). Default: ${DEFAULT_TIMEOUT_MS}.`,
      },
    },
    required: ['command', 'description'],
  },

  title: (input) => input?.command ?? 'Run command',

  async execute(input, ctx) {
    const command = String(input?.command ?? '').trim()
    if (!command) return 'Error: command must be a non-empty string.'

    if (hasTrailingBackgroundOperator(command)) {
      return "Command must not end with '&' because background execution is disabled. Remove the '&' and run the command in the foreground."
    }

    const timeout = Math.min(Number(input.timeout) || DEFAULT_TIMEOUT_MS, MAX_TIMEOUT_MS)
    const { file, args } = shellFor(command)

    return new Promise((resolve) => {
      let child
      try {
        child = spawn(file, args, {
          cwd: ctx.workspaceRoot,
          shell: false,
          detached: !IS_WINDOWS,
          env: { ...process.env, GIT_PAGER: 'cat', PAGER: 'cat', NO_COLOR: '1' },
        })
      } catch (err) {
        resolve(`exit: failed to start\nCould not launch shell: ${err.message}`)
        return
      }

      let output = ''
      let killReason = null
      let settled = false

      const append = (chunk) => {
        output += chunk.toString('utf8')
        // 边界保护：极端刷屏时不要把内存吃光，留够两端截断所需的量
        if (output.length > MAX_OUTPUT_BYTES * 4) {
          output = `${output.slice(0, MAX_OUTPUT_BYTES * 2)}\n...\n${output.slice(-MAX_OUTPUT_BYTES * 2)}`
        }
        ctx.emit?.('tool:progress', { toolCallId: ctx.toolCallId, chunk: chunk.toString('utf8') })
      }

      child.stdout?.on('data', append)
      child.stderr?.on('data', append)

      const timer = setTimeout(() => {
        killReason = 'timeout'
        killTree(child)
      }, timeout)

      const onAbort = () => {
        killReason = 'cancelled'
        killTree(child)
      }
      ctx.signal?.addEventListener('abort', onAbort, { once: true })

      const finish = (code, signal) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        ctx.signal?.removeEventListener('abort', onAbort)

        const { text, truncated, totalBytes } = truncateMiddle(
          output.trimEnd(),
          MAX_OUTPUT_BYTES,
          'Re-run with a narrower command or pipe through a filter to see more.'
        )

        let header
        if (killReason === 'timeout') header = `exit: killed (timeout after ${timeout}ms)`
        else if (killReason === 'cancelled') header = 'exit: killed (cancelled)'
        else if (signal) header = `exit: killed (signal ${signal})`
        else header = `exit: ${code}`

        resolve({
          content: text ? `${header}\n${text}` : `${header}\n(no output)`,
          detail: { exitCode: code, killReason, truncated, totalBytes, command },
        })
      }

      child.on('error', (err) => {
        output += `\n${err.message}`
        finish(-1, null)
      })
      child.on('close', (code, signal) => finish(code, signal))
    })
  },
}
