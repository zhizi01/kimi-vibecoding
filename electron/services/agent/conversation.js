// 会话条目模型与 OpenAI 兼容请求的序列化。
//
// 设计取自 grok-build 的 ConversationItem：条目是结构化的，"这条消息是谁塞进来的"
// 由 syntheticReason 字段承载，而不是靠解析文本内容去猜。

/**
 * @typedef {{type:'text', text:string} | {type:'image', url:string}} ContentPart
 * @typedef {'system_reminder'|'project_instructions'|'compaction_meta'
 *          |'auto_continue'|'tool_denied'} SyntheticReason
 * @typedef {{ id:string, name:string, arguments:string }} ToolCall
 */

/** 合成消息的来源标记。ProjectInstructions 一旦放置就永不移动，以稳定 KV-cache 前缀。 */
export const SyntheticReason = {
  SYSTEM_REMINDER: 'system_reminder',
  PROJECT_INSTRUCTIONS: 'project_instructions',
  COMPACTION_META: 'compaction_meta',
  AUTO_CONTINUE: 'auto_continue',
  TOOL_DENIED: 'tool_denied',
}

export const Item = {
  system: (content) => ({ type: 'system', content }),

  user: (text) => ({ type: 'user', content: [{ type: 'text', text }] }),

  userWithImages: (text, urls = []) => ({
    type: 'user',
    content: [{ type: 'text', text }, ...urls.map((url) => ({ type: 'image', url }))],
  }),

  /** `<system-reminder>` 包裹的自动上下文，模型看得到但不是用户说的。 */
  systemReminder: (body, reason = SyntheticReason.SYSTEM_REMINDER) => ({
    type: 'user',
    content: [{ type: 'text', text: `<system-reminder>\n${body}\n</system-reminder>` }],
    syntheticReason: reason,
  }),

  assistant: (content, toolCalls = []) => ({ type: 'assistant', content, toolCalls }),

  toolResult: (toolCallId, content) => ({ type: 'tool_result', toolCallId, content }),
}

/** `<user_query>` 包裹，与 system prompt 里的措辞对应。 */
export function wrapUserQuery(text) {
  return `<user_query>\n${text}\n</user_query>`
}

/**
 * 把内部条目序列化成 OpenAI 兼容的 messages 数组。
 *
 * 纯文本的 user 消息塌缩成字符串（而不是单元素数组），少一层结构能提高服务端
 * 前缀缓存命中率。
 *
 * 思考内容不回传：绝大多数 OpenAI 兼容端点不接受 assistant 侧的
 * reasoning_content 回填，回传反而会 400。所以它只作为 assistant 条目上的
 * 展示字段存在，不参与请求组装。
 */
export function toApiMessages(items) {
  const messages = []
  for (const item of items) {
    switch (item.type) {
      case 'system':
        messages.push({ role: 'system', content: item.content })
        break

      case 'user': {
        const parts = item.content ?? []
        const hasImage = parts.some((p) => p.type === 'image')
        if (!hasImage) {
          messages.push({
            role: 'user',
            content: parts.map((p) => p.text ?? '').join(''),
          })
        } else {
          messages.push({
            role: 'user',
            content: parts.map((p) =>
              p.type === 'image'
                ? { type: 'image_url', image_url: { url: p.url } }
                : { type: 'text', text: p.text }
            ),
          })
        }
        break
      }

      case 'assistant': {
        // 既没说话也没调工具的 assistant 消息是非法的，多数端点会 400。
        // 这种条目本身没有信息量，直接跳过而不是发出去。
        const hasToolCalls = Boolean(item.toolCalls?.length)
        if (!item.content && !hasToolCalls) break

        const msg = { role: 'assistant', content: item.content || null }
        if (hasToolCalls) {
          msg.tool_calls = item.toolCalls.map((tc) => ({
            id: tc.id,
            type: 'function',
            function: { name: tc.name, arguments: tc.arguments || '{}' },
          }))
        }
        messages.push(msg)
        break
      }

      case 'tool_result':
        messages.push({
          role: 'tool',
          tool_call_id: item.toolCallId,
          content: item.content ?? '',
        })
        break

      default:
        break
    }
  }
  return messages
}

/**
 * 把内部条目投影成 UI / 落盘用的扁平消息。
 * 工具调用折叠进 assistant 消息的 toolCalls 字段，tool_result 不单独成条。
 */
export function toDisplayMessages(items) {
  const out = []
  const resultsById = new Map()
  for (const item of items) {
    if (item.type === 'tool_result') resultsById.set(item.toolCallId, item.content)
  }

  for (const item of items) {
    if (item.type === 'system' || item.type === 'tool_result') continue

    if (item.type === 'user') {
      // 合成消息不进聊天记录：它们是给模型的上下文，不是用户说的话
      if (item.syntheticReason) continue
      const msg = {
        role: 'user',
        // displayText 是去掉 <user_query> 包裹的原文；包裹只对模型有意义
        content: item.displayText ?? (item.content ?? []).map((p) => p.text ?? '').join(''),
        time: item.time ?? Date.now(),
      }
      if (item.tokens) msg.tokens = item.tokens
      out.push(msg)
    } else if (item.type === 'assistant') {
      const msg = { role: 'assistant', content: item.content ?? '', time: item.time ?? Date.now() }
      if (item.reasoning) msg.reasoning = item.reasoning
      if (item.tokens) msg.tokens = item.tokens
      if (item.toolCalls?.length) {
        msg.toolCalls = item.toolCalls.map((tc) => ({
          id: tc.id,
          name: tc.name,
          arguments: tc.arguments,
          result: resultsById.get(tc.id) ?? '',
        }))
      }
      out.push(msg)
    }
  }
  return out
}
