// Markdown 渲染与消毒策略。
//
// 单独成模块而不是写在组件里，有两个原因：安全策略应该有一处权威定义，
// 而且这样能脱离浏览器直接测试（见 scripts/test-markdown.mjs）。
//
// 威胁模型不是理论上的：渲染的是模型输出，而模型会把它读到的文件内容照抄出来。
// 一个仓库里的恶意 README 就能变成 payload，并且渲染进程挂着 window.kimiAPI，
// 里面有 writeWorkFile 这类能力。所以这里必须白名单，不能黑名单。

import { marked } from 'marked'
import DOMPurify from 'dompurify'

/** markdown 能产生的标签，此外一律丢弃。 */
export const ALLOWED_TAGS = [
  'p', 'br', 'hr', 'strong', 'em', 'del', 's', 'code', 'pre', 'blockquote',
  'ul', 'ol', 'li', 'a', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'table', 'thead', 'tbody', 'tr', 'th', 'td', 'img',
]

/** 事件处理器属性（onerror 等）不在表里，因此会被丢弃。 */
export const ALLOWED_ATTR = ['href', 'title', 'src', 'alt', 'class', 'start']

/** 只放行这几种协议，挡住 javascript: 与 data: 。 */
export const ALLOWED_URI_REGEXP = /^(?:https?|mailto|file):/i

// chat 场景下单个换行就该断行：模型写短句和列表时不会刻意留空行
marked.setOptions({ gfm: true, breaks: true })

/**
 * 把 markdown 渲染成可安全插入 DOM 的 HTML。
 * @param {string} source
 * @returns {string}
 */
export function renderMarkdown(source) {
  if (!source) return ''
  const raw = marked.parse(source, { async: false })
  return DOMPurify.sanitize(raw, {
    ALLOWED_TAGS,
    ALLOWED_ATTR,
    ALLOWED_URI_REGEXP,
  })
}
