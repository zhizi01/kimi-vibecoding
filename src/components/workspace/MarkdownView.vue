<script setup>
import { computed } from 'vue'
import { renderMarkdown } from '../../utils/markdown.js'

const props = defineProps({
  source: { type: String, default: '' },
})

// 渲染与消毒策略在 utils/markdown.js 里统一定义并单独测试
const html = computed(() => renderMarkdown(props.source))

/**
 * 链接交给系统浏览器。不拦的话点一下会把整个应用导航走，
 * 而 Electron 里没有后退按钮，等于把工作区弄丢。
 */
function onClick(event) {
  const anchor = event.target.closest('a')
  if (!anchor) return
  event.preventDefault()
  const href = anchor.getAttribute('href')
  if (href && /^https?:/i.test(href)) window.kimiAPI?.openExternal(href)
}
</script>

<template>
  <!-- eslint-disable-next-line vue/no-v-html -- 已经过 DOMPurify 白名单消毒 -->
  <div class="markdown" @click="onClick" v-html="html"></div>
</template>

<style scoped>
.markdown {
  font-size: 13.5px;
  line-height: 1.7;
  word-break: break-word;
}

.markdown :deep(> *:first-child) {
  margin-top: 0;
}

.markdown :deep(> *:last-child) {
  margin-bottom: 0;
}

.markdown :deep(p) {
  margin: 0 0 8px;
}

.markdown :deep(h1),
.markdown :deep(h2),
.markdown :deep(h3),
.markdown :deep(h4) {
  margin: 14px 0 7px;
  line-height: 1.35;
  font-weight: 600;
}

.markdown :deep(h1) {
  font-size: 17px;
}
.markdown :deep(h2) {
  font-size: 15.5px;
}
.markdown :deep(h3) {
  font-size: 14.5px;
}
.markdown :deep(h4) {
  font-size: 13.5px;
}

.markdown :deep(ul),
.markdown :deep(ol) {
  margin: 0 0 8px;
  padding-left: 20px;
}

.markdown :deep(li) {
  margin: 3px 0;
}

.markdown :deep(li > p) {
  margin: 0;
}

/* 行内代码：与正文区分但不喧宾夺主 */
.markdown :deep(code) {
  padding: 1.5px 5px;
  border-radius: 4px;
  background: var(--surface-hover);
  border: 1px solid var(--border);
  font-family: var(--mono, ui-monospace, monospace);
  font-size: 0.9em;
}

.markdown :deep(pre) {
  margin: 0 0 10px;
  padding: 10px 12px;
  border-radius: 8px;
  background: var(--surface-hover);
  border: 1px solid var(--border);
  overflow-x: auto;
}

/* 代码块里的 code 不再叠加行内样式 */
.markdown :deep(pre code) {
  padding: 0;
  border: none;
  background: none;
  font-size: 12px;
  line-height: 1.6;
  white-space: pre;
}

.markdown :deep(blockquote) {
  margin: 0 0 8px;
  padding: 2px 0 2px 10px;
  border-left: 3px solid var(--border);
  color: var(--text-muted);
}

.markdown :deep(table) {
  margin: 0 0 10px;
  border-collapse: collapse;
  display: block;
  overflow-x: auto;
  max-width: 100%;
  font-size: 12.5px;
}

.markdown :deep(th),
.markdown :deep(td) {
  padding: 5px 10px;
  border: 1px solid var(--border);
  text-align: left;
}

.markdown :deep(th) {
  background: var(--surface-hover);
  font-weight: 600;
  white-space: nowrap;
}

.markdown :deep(a) {
  color: var(--accent);
  text-decoration: none;
}

.markdown :deep(a:hover) {
  text-decoration: underline;
}

.markdown :deep(hr) {
  margin: 12px 0;
  border: none;
  border-top: 1px solid var(--border);
}

.markdown :deep(img) {
  max-width: 100%;
  border-radius: 6px;
}
</style>
