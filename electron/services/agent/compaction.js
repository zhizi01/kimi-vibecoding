// 会话压缩（compaction）。
//
// 上下文快满时，让模型自己把前面的对话写成一份结构化摘要，然后用
// [system, 项目指令, 摘要, 最近若干轮] 重建历史。这是长会话能一直跑下去的
// 关键机制。
//
// 摘要 prompt 逐字取自 grok-build 的 full_replace_summary_prompt.txt —— 那 9 个
// 小节是反复调过的，尤其"第 6 节列出所有用户消息"和"第 9 节附上原话引用"，
// 少了它们摘要之后模型很容易跑偏。

import { Item, SyntheticReason, toApiMessages } from './conversation.js'
import { estimateItems } from './tokens.js'

/** 摘要短于这个长度就认为退化了，当作瞬时失败处理。 */
const MIN_SUMMARY_SEED_CHARS = 500

/** 压缩后保留的最近条目数（成对的 assistant/tool_result 会一起保留）。 */
const KEEP_RECENT_ITEMS = 6

export const SUMMARY_PROMPT = `Your task is to produce a faithful, concise summary of the conversation so far so that a successor assistant can continue the work seamlessly after the earlier turns are discarded. The successor will see the user's original query plus this summary. Capture what is needed to continue — the user's explicit requests, your most recent actions, key technical details, file paths, commands, configuration, and architectural decisions — but be economical: prefer tight prose and short references over long verbatim dumps, and do not pad. A focused summary that fits is far more useful than an exhaustive one that gets cut off, so aim for at most a few thousand words.

CRITICAL: If earlier turns include a prior compaction summary (marked with <conversation_summary> tags or a "This session is being continued" preamble), treat it as authoritative for the early history and carry its still-relevant information forward into your new summary so nothing important is lost across successive compactions.

Think through the conversation before writing. Output the final summary inside a single <summary>...</summary> block, organized into the following numbered sections. Include every section heading even if a section is empty (write "None" in that case):

1. Primary Request and Intent: All of the user's explicit requests and their underlying intent, in detail. Preserve nuance and any constraints, scope boundaries, or stated preferences.
2. Key Technical Concepts: All important technologies, languages, frameworks, libraries, tools, and patterns discussed or relied upon.
3. Files and Code Sections: Every file examined, created, or modified. For each, give the full path, why it matters, and the relevant code — include full snippets of any code you wrote or changed (with the most recent edits in full), not just descriptions.
4. Errors and Fixes: Every error, failed command, or test/build failure encountered, the root cause, and exactly how it was fixed. Note any fix that came from user feedback verbatim.
5. Problem Solving: Problems already solved and any in-progress diagnosis or troubleshooting, including hypotheses still being evaluated.
6. All User Messages: List ALL messages from the user that are not tool results, in order. These are critical for understanding intent and how it evolved. IMPORTANT: Do NOT include this summarization instruction itself — it is a system-generated compaction prompt, not a real user message.
7. Pending Tasks: Tasks the user has explicitly asked for that are not yet complete. Do not invent tasks the user never requested.
8. Current Work: Precisely what you were doing immediately before this summary request, with the most recent file names, code, commands, and state. Be specific enough that work can resume mid-stream.
9. Optional Next Step: The single next step that directly continues the most recent work, strictly in line with the user's latest explicit request. If the prior task was finished, only propose a next step if it is clearly part of the user's stated goal — otherwise state that you should confirm with the user before proceeding. When a next step exists, include a direct verbatim quote from the most recent messages showing exactly what you were doing and where you left off, so the task is interpreted without drift.

IMPORTANT: Do NOT call or use any tools. Respond with ONLY the <summary>...</summary> block as your text output, and nothing after the closing </summary> tag.`

/** `/compact <text>` 时插入的用户补充说明。 */
export function userContextSection(context) {
  if (!context?.trim()) return ''
  return `\n\n**User-provided context for this compaction:**\n${context.trim()}\n\nPlease incorporate this context into your summary, ensuring it is prominently addressed in the relevant sections.\n`
}

const CONTINUATION_PREAMBLE =
  'This session is being continued from a previous conversation that ran out of context. The summary below covers the earlier portion of the conversation.'

const RESUME_INSTRUCTION =
  'Continue the conversation from where it left off without asking the user any further questions. Resume directly — do not acknowledge the summary, do not recap what was happening, do not preface with "I\'ll continue" or similar. Pick up the last task as if the break never happened.'

function extractSummary(text) {
  const match = /<summary>([\s\S]*?)<\/summary>/i.exec(text ?? '')
  const body = (match ? match[1] : text ?? '').trim()
  return body
}

/**
 * 找一个安全的切割点：不能把 assistant 的 tool_calls 和它的 tool_result 拆开，
 * 否则请求会因为"有 tool_call 没有对应结果"被 API 拒绝。
 */
function safeRecentSlice(items, keepCount) {
  let start = Math.max(0, items.length - keepCount)
  while (start > 0 && start < items.length && items[start].type === 'tool_result') start--
  // 落在带工具调用的 assistant 上时，往前挪一格把它整个包含进来
  if (start > 0 && items[start]?.type === 'tool_result') start = items.length
  return items.slice(start).filter((it) => it.type !== 'system')
}

/**
 * 执行一次压缩。
 *
 * @param {object} opts
 * @param {object[]} opts.items       当前完整历史
 * @param {import('./sampler/index.js').Sampler} opts.sampler
 * @param {AbortSignal} opts.signal
 * @param {string} [opts.userContext] `/compact` 附带的说明
 * @returns {Promise<{ items:object[], summary:string }>}
 */
export async function compactHistory({ items, sampler, signal, userContext = '' }) {
  const systemItem = items.find((it) => it.type === 'system')
  const projectInstructions = items.find(
    (it) => it.syntheticReason === SyntheticReason.PROJECT_INSTRUCTIONS
  )
  const firstUserQuery = items.find((it) => it.type === 'user' && !it.syntheticReason)

  const prompt = SUMMARY_PROMPT + userContextSection(userContext)
  const messages = [...toApiMessages(items), { role: 'user', content: prompt }]

  const { text } = await sampler.complete(messages, { signal })
  const summary = extractSummary(text)

  if (summary.length < MIN_SUMMARY_SEED_CHARS) {
    throw new Error(`compaction produced a degenerate summary (${summary.length} chars)`)
  }

  const recent = safeRecentSlice(items, KEEP_RECENT_ITEMS)

  // 装配顺序固定：system → 项目指令 → 首个用户请求 → 摘要 → 最近若干轮 → 续接指令。
  // 前缀越稳定，服务端 KV-cache 命中率越高。
  const rebuilt = []
  if (systemItem) rebuilt.push(systemItem)
  if (projectInstructions) rebuilt.push(projectInstructions)
  if (firstUserQuery && !recent.includes(firstUserQuery)) rebuilt.push(firstUserQuery)

  rebuilt.push(
    Item.systemReminder(
      `${CONTINUATION_PREAMBLE}\n\n<conversation_summary>\n${summary}\n</conversation_summary>`,
      SyntheticReason.COMPACTION_META
    )
  )
  rebuilt.push(...recent)
  rebuilt.push(Item.systemReminder(RESUME_INSTRUCTION, SyntheticReason.AUTO_CONTINUE))

  return { items: rebuilt, summary, savedTokens: estimateItems(items) - estimateItems(rebuilt) }
}
