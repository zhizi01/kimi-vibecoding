// Markdown 渲染与消毒的测试。
//
// 消毒这件事不能靠"我配了白名单所以应该安全"，得真的喂攻击载荷进去看输出。
// 用 jsdom 提供 DOM，让 DOMPurify 跑在与浏览器一致的实现上。
//
// 运行：node scripts/test-markdown.mjs

import assert from 'node:assert/strict'
import { JSDOM } from 'jsdom'

// DOMPurify 在导入时就要拿到 window，所以必须先建好全局环境。
// Node 24 起 globalThis.navigator 是只读的 getter，得用 defineProperty 覆盖。
const dom = new JSDOM('')
for (const key of ['window', 'document', 'navigator', 'Node', 'Element', 'HTMLElement', 'DocumentFragment']) {
  Object.defineProperty(globalThis, key, {
    value: key === 'window' ? dom.window : dom.window[key],
    writable: true,
    configurable: true,
  })
}

const { renderMarkdown } = await import('../src/utils/markdown.js')

let passed = 0
let failed = 0

function test(name, fn) {
  try {
    fn()
    passed++
    console.log(`  ok  ${name}`)
  } catch (err) {
    failed++
    console.error(`FAIL  ${name}`)
    console.error(`      ${err.message}`)
  }
}

function section(title) {
  console.log(`\n── ${title} ──`)
}

// ─────────────────────────────────────────────────────────────
section('基本渲染')

test('标题', () => {
  assert.match(renderMarkdown('## 游戏功能'), /<h2[^>]*>游戏功能<\/h2>/)
})

test('加粗与行内代码', () => {
  const html = renderMarkdown('保存在 `snake_game.py`，**无需依赖**')
  assert.match(html, /<code>snake_game\.py<\/code>/)
  assert.match(html, /<strong>无需依赖<\/strong>/)
})

test('围栏代码块保留语言标记', () => {
  const html = renderMarkdown('```powershell\npython snake_game.py\n```')
  assert.match(html, /<pre><code class="language-powershell">/)
  assert.match(html, /python snake_game\.py/)
})

test('GFM 表格', () => {
  const html = renderMarkdown('| 按键 | 功能 |\n|------|------|\n| 空格 | 暂停 |')
  assert.match(html, /<table>/)
  assert.match(html, /<th>按键<\/th>/)
  assert.match(html, /<td>空格<\/td>/)
})

test('无序列表', () => {
  const html = renderMarkdown('- 经典玩法\n- 逐渐加速')
  assert.match(html, /<ul>/)
  assert.equal((html.match(/<li>/g) ?? []).length, 2)
})

test('单换行断行（breaks 已开）', () => {
  assert.match(renderMarkdown('第一行\n第二行'), /<br\s*\/?>/)
})

test('空输入返回空串', () => {
  assert.equal(renderMarkdown(''), '')
  assert.equal(renderMarkdown(null), '')
})

// 用户实际收到的那条回复，整体过一遍
test('真实回复：贪吃蛇消息完整渲染', () => {
  const source = [
    '贪吃蛇游戏已编写完成，保存在 `snake_game.py`，语法检查通过。',
    '',
    '```powershell',
    'python snake_game.py',
    '```',
    '',
    '## 游戏功能',
    '',
    '- **经典玩法**：控制小蛇吃食物',
    '- **逐渐加速**：难度递增',
    '',
    '## 操作说明',
    '',
    '| 按键 | 功能 |',
    '|------|------|',
    '| 方向键 / WASD | 控制移动方向 |',
    '| 空格 | 暂停 / 继续 |',
  ].join('\n')

  const html = renderMarkdown(source)
  assert.match(html, /<h2[^>]*>游戏功能<\/h2>/)
  assert.match(html, /<h2[^>]*>操作说明<\/h2>/)
  assert.match(html, /<pre><code class="language-powershell">/)
  assert.match(html, /<table>/)
  assert.match(html, /<strong>经典玩法<\/strong>/)
  // 原始 markdown 记号不该漏到输出里
  assert.doesNotMatch(html, /\|------\|/)
  assert.doesNotMatch(html, /^## /m)
})

// ─────────────────────────────────────────────────────────────
section('XSS 防护')

// 威胁模型：模型会把它读到的文件内容照抄出来，所以仓库里的恶意文本
// 可以经模型之口进入这里。渲染进程挂着 window.kimiAPI（含写文件能力）。

test('script 标签被移除', () => {
  const html = renderMarkdown('正常文本 <script>window.kimiAPI.writeWorkFile("/", "x", "pwned")</script>')
  assert.doesNotMatch(html, /<script/i)
  assert.doesNotMatch(html, /writeWorkFile/)
})

test('img onerror 事件处理器被移除', () => {
  const html = renderMarkdown('<img src=x onerror="alert(1)">')
  assert.doesNotMatch(html, /onerror/i)
  assert.doesNotMatch(html, /alert\(1\)/)
})

test('javascript: 伪协议被拦下', () => {
  const html = renderMarkdown('[点我](javascript:alert(1))')
  assert.doesNotMatch(html, /javascript:/i)
})

test('markdown 图片里的 javascript: 也被拦下', () => {
  const html = renderMarkdown('![x](javascript:alert(1))')
  assert.doesNotMatch(html, /javascript:/i)
})

test('data: URI 被拦下（可承载脚本）', () => {
  const html = renderMarkdown('[x](data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==)')
  assert.doesNotMatch(html, /data:text\/html/i)
})

test('iframe / object / embed 被移除', () => {
  for (const tag of ['iframe', 'object', 'embed']) {
    const html = renderMarkdown(`<${tag} src="https://evil.example"></${tag}>`)
    assert.doesNotMatch(html, new RegExp(`<${tag}`, 'i'), `${tag} 应被移除`)
  }
})

test('form 与 input 被移除（防钓鱼取凭据）', () => {
  const html = renderMarkdown('<form action="https://evil.example"><input name="key"></form>')
  assert.doesNotMatch(html, /<form/i)
  assert.doesNotMatch(html, /<input/i)
})

test('style 标签与 style 属性被移除', () => {
  const html = renderMarkdown('<style>body{display:none}</style><p style="position:fixed">x</p>')
  assert.doesNotMatch(html, /<style/i)
  assert.doesNotMatch(html, /style=/i)
})

test('svg 载体被移除', () => {
  const html = renderMarkdown('<svg><script>alert(1)</script></svg>')
  assert.doesNotMatch(html, /<svg/i)
  assert.doesNotMatch(html, /<script/i)
})

test('大小写与空白混淆绕不过去', () => {
  const html = renderMarkdown('<ScRiPt>alert(1)</ScRiPt><a href="JaVaScRiPt&#58;alert(1)">x</a>')
  assert.doesNotMatch(html, /<script/i)
  assert.doesNotMatch(html, /javascript/i)
})

test('正常链接与图片保留', () => {
  const link = renderMarkdown('[文档](https://example.com/docs)')
  assert.match(link, /<a href="https:\/\/example\.com\/docs">文档<\/a>/)
  const img = renderMarkdown('![图](https://example.com/a.png)')
  assert.match(img, /<img[^>]+src="https:\/\/example\.com\/a\.png"/)
})

test('代码块里的 HTML 被转义而不是执行', () => {
  const html = renderMarkdown('```html\n<script>alert(1)</script>\n```')
  assert.match(html, /&lt;script&gt;/)
  assert.doesNotMatch(html, /<script>/)
})

// ─────────────────────────────────────────────────────────────
console.log(`\n${passed} passed, ${failed} failed`)
process.exit(failed ? 1 : 0)
