// 动作停滞检测。
//
// 比"最多迭代 N 次"聪明得多的防死循环手段：只有当模型**反复发出完全相同的
// 工具调用**时才干预。正常工作的 agent 每轮参数都在变，跑 50 轮也不该被打断；
// 卡住的 agent 会一遍遍发同一个调用，8 次就该提醒、16 次必须停。
//
// 真正的空转（比如反复读同一个文件却什么都不改）收紧到 4 次。

export const MAX_CONSECUTIVE_IDENTICAL_TOOL_CALLS = 16
export const NUDGE_AFTER_IDENTICAL_TOOL_CALLS = 8
export const MAX_CONSECUTIVE_TRUE_NOOPS = 4

/** 用 ASCII 控制符拼接整批调用，避免参数里的字符造成签名歧义。 */
export function signatureOf(toolCalls) {
  return toolCalls.map((tc) => `${tc.name}\u001f${tc.arguments}`).join('\u001e')
}

export class IdenticalToolCallRun {
  #signature = null
  #nudgePending = false

  runLength = 0
  toolName = ''
  isTrueNoopRun = false

  observe(signature, toolName, isTrueNoop) {
    if (signature === this.#signature) {
      this.runLength++
      this.isTrueNoopRun = this.isTrueNoopRun && isTrueNoop
    } else {
      this.#signature = signature
      this.runLength = 1
      this.isTrueNoopRun = isTrueNoop
    }
    this.toolName = toolName
    if (this.runLength === NUDGE_AFTER_IDENTICAL_TOOL_CALLS) this.#nudgePending = true
  }

  hardStopThreshold() {
    return this.isTrueNoopRun ? MAX_CONSECUTIVE_TRUE_NOOPS : MAX_CONSECUTIVE_IDENTICAL_TOOL_CALLS
  }

  shouldHardStop() {
    return this.runLength >= this.hardStopThreshold()
  }

  /** 取走待发的提醒（只发一次）。 */
  takeNudge() {
    const pending = this.#nudgePending
    this.#nudgePending = false
    return pending
  }

  nudgeText() {
    return `You have called \`${this.toolName}\` with identical arguments ${this.runLength} times in a row. This is not making progress. Stop repeating the call: either change the approach, or explain to the user what is blocking you and what you need from them.`
  }
}
