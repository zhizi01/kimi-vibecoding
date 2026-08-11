// 命令安全分类与审批模型。
//
// 设计原则来自 grok-build 的 permission 层，其中两条是不可妥协的：
//
//   1. **Fail closed**。凡是分析不了的结构（命令替换 `$()`、反引号、子 shell、
//      管道进 shell）一律当作危险，宁可多问一次也不放行。
//   2. **词边界匹配**。前缀匹配必须要求后面跟空格或结束（CWE-183），否则
//      白名单里的 `tr` 会放行 `truncate`、`git` 会放行 `gitleaks`。
//
// 分类结果只有三档：safe（自动执行）/ prompt（问用户）/ dangerous（永远问，
// 即使用户把它加进了白名单）。

/** 只读、永不询问的命令。 */
const SAFE_COMMANDS = [
  'ls',
  'cat',
  'pwd',
  'date',
  'whoami',
  'hostname',
  'uptime',
  'ps',
  'grep',
  'rg',
  'head',
  'tail',
  'wc',
  'sort',
  'uniq',
  'tr',
  'cut',
  'find',
  'which',
  'where',
  'echo',
  'node --version',
  'npm --version',
  'npm ls',
  'npm view',
  'python --version',
  'python3 --version',
  'go version',
  'cargo --version',
  'kubectl get',
  'kubectl logs',
  'kubectl describe',
  // PowerShell 只读 cmdlet
  'Get-ChildItem',
  'Get-Content',
  'Get-Location',
  'Get-Date',
  'Get-Process',
  'Select-String',
  'Measure-Object',
]

/**
 * 永远需要确认的命令，用户白名单也压不住。
 * 注意 sudo / curl|sh 不在这里：它们由"不在安全表里"这条默认规则天然拦下。
 */
const DANGEROUS_COMMANDS = [
  'rm',
  'rmdir',
  'del',
  'Remove-Item',
  'chmod',
  'chown',
  'chgrp',
  'chattr',
  'pkill',
  'kill',
  'killall',
  'Stop-Process',
  'shutdown',
  'reboot',
  'mkfs',
  'dd',
  'sudo',
  'doas',
  'su',
  'git push',
  'git reset --hard',
  'git clean',
  'npm publish',
  'yarn publish',
  'pnpm publish',
  'docker rm',
  'docker rmi',
  'docker system prune',
]

/** git 的只读子命令。单一真相表，所有 git 放行判断都走它。 */
const SAFE_GIT_SUBCOMMANDS = new Set([
  'status',
  'branch',
  'log',
  'diff',
  'ls-files',
  'show',
  'rev-parse',
  'blame',
  'grep',
  'describe',
  'merge-base',
  'check-ignore',
  'check-attr',
  'cat-file',
  'ls-tree',
  'show-ref',
  'for-each-ref',
  'rev-list',
  'name-rev',
  'count-objects',
  'shortlog',
])

/** 让只读 git 子命令变得能执行任意程序 / 写任意路径的选项。 */
const GIT_QUERY_UNSAFE_OPTIONS = [
  '--filters',
  '--textconv',
  '--output',
  '--ext-diff',
  '--open-files-in-pager',
]

/** git 子命令之前出现这些全局选项，就可能改配置 / 换仓库，一律拒绝。 */
const GIT_EXEC_RISK_GLOBALS = ['-c', '--config-env', '--git-dir', '--work-tree', '--exec-path']

/** 词边界前缀匹配。`tr` 不能匹配 `truncate`。 */
function matchesCommandPrefix(cmd, pattern) {
  if (cmd === pattern) return true
  return cmd.startsWith(pattern) && cmd[pattern.length] === ' '
}

/**
 * 命令里是否存在无法静态分析的结构。命中即 fail closed。
 * 覆盖：命令替换、进程替换、子 shell、管道进解释器、重定向写文件。
 */
export function hasOpaqueConstructs(command) {
  const reasons = []
  if (/\$\(|`/.test(command)) reasons.push('command substitution')
  if (/<\(|>\(/.test(command)) reasons.push('process substitution')
  if (/\|\s*(ba)?sh\b|\|\s*zsh\b|\|\s*python3?\b|\|\s*node\b|\|\s*iex\b/i.test(command)) {
    reasons.push('piping into an interpreter')
  }
  if (/(^|\s)(eval|source)\s/.test(command)) reasons.push('eval/source')
  if (/>\s*\/dev\/(sd|nvme)/.test(command)) reasons.push('raw device write')
  return reasons
}

/** 按 `&&` `||` `;` `|` 拆成独立段，逐段判定。 */
function splitSegments(command) {
  return command
    .split(/\s*(?:&&|\|\||;|\|)\s*/)
    .map((s) => s.trim())
    .filter(Boolean)
}

/** 剥掉 timeout/env/nice 这类透明包装，露出真正要跑的命令。 */
function unwrapWrappers(segment) {
  const WRAPPERS = ['timeout', 'nice', 'ionice', 'stdbuf', 'chrt', 'env', 'command', 'exec', 'builtin']
  let words = segment.split(/\s+/).filter(Boolean)
  for (let depth = 0; depth < 8; depth++) {
    if (!words.length) break
    if (!WRAPPERS.includes(words[0])) break
    words = words.slice(1)
    // 跳过包装器自己的选项与参数（timeout 10s、env FOO=bar）
    while (words.length && (words[0].startsWith('-') || /^[A-Za-z_][\w]*=/.test(words[0]) || /^\d+[smh]?$/.test(words[0]))) {
      words = words.slice(1)
    }
  }
  return words
}

/** git 段是否是纯只读查询。任何不认识的前置选项都 fail closed。 */
function isReadOnlyGitQuery(words) {
  let i = 1
  while (i < words.length) {
    const w = words[i]
    if (!w.startsWith('-')) break
    // 只放行已建模的良性全局选项
    if (w === '-C' || w === '--no-pager' || w === '-P') {
      if (w === '-C') i++
      i++
      continue
    }
    if (w.startsWith('-C') && w.length > 2) {
      i++
      continue
    }
    if (GIT_EXEC_RISK_GLOBALS.some((g) => w === g || w.startsWith(`${g}=`) || (g === '-c' && w.startsWith('-c')))) {
      return false
    }
    return false
  }

  const verb = words[i]
  if (!verb || !SAFE_GIT_SUBCOMMANDS.has(verb)) return false

  for (const opt of words.slice(i + 1)) {
    if (!opt.startsWith('--')) {
      // `git grep -O<cmd>` 会执行 pager 程序
      if (/^-O./.test(opt)) return false
      continue
    }
    const name = opt.split('=')[0]
    // git 接受唯一可辨识的长选项缩写，所以任何 >=3 字符的前缀都要 fail closed
    if (name.length >= 3 && GIT_QUERY_UNSAFE_OPTIONS.some((u) => u.startsWith(name))) return false
  }
  return true
}

/**
 * 对一条命令做安全分类。
 * @returns {{ level:'safe'|'prompt'|'dangerous', reason:string }}
 */
export function classifyCommand(command) {
  const cmd = String(command ?? '').trim()
  if (!cmd) return { level: 'dangerous', reason: 'empty command' }

  const opaque = hasOpaqueConstructs(cmd)
  if (opaque.length) {
    return { level: 'dangerous', reason: `contains ${opaque.join(', ')}` }
  }

  const segments = splitSegments(cmd)
  let verdict = 'safe'

  for (const segment of segments) {
    const words = unwrapWrappers(segment)
    if (!words.length) return { level: 'dangerous', reason: 'unparseable command segment' }

    const joined = words.join(' ')

    if (DANGEROUS_COMMANDS.some((d) => matchesCommandPrefix(joined, d))) {
      return { level: 'dangerous', reason: `\`${words[0]}\` can destroy work or affect shared state` }
    }

    if (words[0] === 'git') {
      if (!isReadOnlyGitQuery(words)) verdict = worst(verdict, 'prompt')
      continue
    }

    // 重定向写文件绕过了编辑工具的路径管控，必须问
    if (/(^|\s)>{1,2}\s*\S/.test(segment)) {
      verdict = worst(verdict, 'prompt')
      continue
    }

    if (SAFE_COMMANDS.some((s) => matchesCommandPrefix(joined, s))) continue

    verdict = worst(verdict, 'prompt')
  }

  return {
    level: verdict,
    reason: verdict === 'safe' ? 'read-only command' : 'command may modify state',
  }
}

function worst(a, b) {
  const order = { safe: 0, prompt: 1, dangerous: 2 }
  return order[a] >= order[b] ? a : b
}

/**
 * 审批等待上限。没有它，用户忽略弹窗（或渲染进程崩了）会让回合永久挂起，
 * 而会话槽位也永远不释放 —— 那个会话从此再也发不了消息，只能重启应用。
 */
export const APPROVAL_TIMEOUT_MS = 10 * 60 * 1000

/**
 * 待审批项的登记簿，带超时兜底。
 * 独立成类是为了能用短超时直接测到超时路径，而不用等十分钟。
 */
export class PendingApprovals {
  #pending = new Map()
  #timeoutMs

  constructor(timeoutMs = APPROVAL_TIMEOUT_MS) {
    this.#timeoutMs = timeoutMs
  }

  get size() {
    return this.#pending.size
  }

  /**
   * 登记一项，返回等待决定的 Promise。超时按 'timeout' 结算。
   *
   * 定时器**不能** unref：它是这个 Promise 唯一的兜底，unref 掉之后若进程再无
   * 其他活计，事件循环会直接退出，Promise 永远悬着。有待审批项本身就意味着
   * 还有未完成的工作。
   */
  await(requestId) {
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        if (this.#pending.delete(requestId)) resolve('timeout')
      }, this.#timeoutMs)
      this.#pending.set(requestId, { resolve, timer })
    })
  }

  settle(requestId, decision) {
    const entry = this.#pending.get(requestId)
    if (!entry) return false
    this.#pending.delete(requestId)
    clearTimeout(entry.timer)
    entry.resolve(decision)
    return true
  }

  /** 全部按拒绝结清，用于回合取消。 */
  denyAll() {
    for (const id of [...this.#pending.keys()]) this.settle(id, 'deny')
  }
}

/**
 * 审批管理器。持有会话级的"本次会话都允许"决定。
 *
 * 三种模式：
 *   manual —— 所有写操作都问
 *   smart  —— 只读自动放行；写操作放行；危险命令与越界操作要问（默认）
 *   none   —— 除 dangerous 外全部自动放行
 */
export class ApprovalManager {
  #mode
  #sessionAllows = new Set()
  #request

  /**
   * @param {'manual'|'smart'|'none'} mode
   * @param {(req:object)=>Promise<'allow'|'allow_session'|'deny'>} requestFn 向 UI 发起审批
   */
  constructor(mode, requestFn) {
    this.#mode = mode ?? 'smart'
    this.#request = requestFn
  }

  get mode() {
    return this.#mode
  }

  /** 同一签名在本会话里批准过就不再问。 */
  #key(toolName, signature) {
    return `${toolName}\u001f${signature}`
  }

  /**
   * 判定一次工具调用要不要审批，必要时向 UI 发起请求。
   * @returns {Promise<{ allowed:boolean, reason?:string }>}
   */
  async check({ tool, input, toolCallId, workspaceRoot = '', emit }) {
    if (tool.readOnly) return { allowed: true }

    let risk = 'prompt'
    let signature = tool.name
    let detail = tool.title?.(input) ?? tool.name

    // MCP 工具触达工作区之外的系统（发消息、建 issue、改远端状态），
    // 本地文件编辑那套"smart 模式直接放行"的理由在这里不成立：
    // 影响范围不可预测，撤销成本也不由我们控制。每个 server__tool 首次
    // 调用都要问，之后靠"本会话都允许"消化重复。
    const isExternal = tool.isMcp === true

    if (tool.kind === 'execute') {
      const verdict = classifyCommand(input?.command)
      risk = verdict.level
      signature = String(input?.command ?? '').trim()
      detail = signature
      if (risk === 'safe') return { allowed: true }
    } else if (tool.kind === 'plan') {
      // 待办清单只改会话状态，不碰外部世界
      return { allowed: true }
    } else if (isExternal) {
      signature = tool.name
      detail = `${tool.name}\n${JSON.stringify(input ?? {}, null, 2).slice(0, 600)}`
    } else {
      signature = tool.writePath?.(input, { workspaceRoot }) ?? tool.name
    }

    if (this.#mode === 'none' && risk !== 'dangerous') return { allowed: true }
    if (this.#mode === 'smart' && risk !== 'dangerous' && !isExternal) return { allowed: true }

    if (this.#sessionAllows.has(this.#key(tool.name, signature))) return { allowed: true }

    if (!this.#request) {
      return { allowed: false, reason: 'no approval channel is available' }
    }

    const decision = await this.#request({
      toolCallId,
      name: tool.name,
      title: tool.title?.(input) ?? tool.name,
      detail,
      risk,
      input,
    })

    if (decision === 'allow_session') {
      this.#sessionAllows.add(this.#key(tool.name, signature))
      return { allowed: true }
    }
    if (decision === 'allow') return { allowed: true }
    if (decision === 'timeout') {
      return { allowed: false, reason: 'the approval request timed out with no response' }
    }
    return { allowed: false, reason: 'the user rejected this action' }
  }
}
