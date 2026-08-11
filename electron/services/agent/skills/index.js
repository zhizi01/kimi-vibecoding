// 技能（Skills）发现与注册。
//
// 核心是**渐进披露**：系统提示词里只放 `name + description` 一行摘要，正文要等
// 模型调用 `skill` 工具才加载。这点不能省 —— 一个技能正文动辄几百行，全量注入
// 几个技能就把上下文吃光了，而摘要只要几十 token。
//
// 发现路径（优先级从高到低）：
//   1. <workspace>/.kimi-ai/skills/<name>/SKILL.md   项目级
//   2. ~/.kimi-ai/skills/<name>/SKILL.md             用户级
// 同名技能项目级覆盖用户级。

import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { parseFrontmatter, splitToolList } from './frontmatter.js'

export const MAX_NAME_LEN = 64
export const MAX_DESCRIPTION_LEN = 1024

/** 正文超过这个大小就截断，防止单个技能撑爆上下文。 */
export const MAX_SKILL_BODY_BYTES = 96 * 1024

export const SkillScope = { PROJECT: 0, USER: 1 }

/** 技能名归一化：空格与下划线转连字符，只留小写字母数字连字符。 */
export function normalizeSkillName(raw) {
  return String(raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, '-')
    .replace(/[^a-z0-9-]/g, '')
    .replace(/-{2,}/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, MAX_NAME_LEN)
}

/** description 缺省时退回正文首个非标题段落。 */
function firstParagraph(body) {
  for (const block of body.split('\n\n')) {
    const text = block
      .split('\n')
      .filter((l) => !l.startsWith('#'))
      .join(' ')
      .trim()
    if (text) return text
  }
  return ''
}

async function loadSkillFile(skillMdPath, scope) {
  let text
  try {
    text = await fs.readFile(skillMdPath, 'utf8')
  } catch {
    return null
  }

  const { data, body } = parseFrontmatter(text)
  const dir = path.dirname(skillMdPath)

  const name = normalizeSkillName(data.name || path.basename(dir))
  if (!name) return null

  const description = String(data.description || firstParagraph(body) || '').slice(
    0,
    MAX_DESCRIPTION_LEN
  )
  if (!description) return null

  return {
    name,
    description,
    whenToUse: data['when-to-use'] ? String(data['when-to-use']) : '',
    allowedTools: splitToolList(data['allowed-tools']),
    argumentHint: data['argument-hint'] ? String(data['argument-hint']) : '',
    // true 时模型不能自动触发，只能用户显式调用
    disableModelInvocation: data['disable-model-invocation'] === true,
    userInvocable: data['user-invocable'] !== false,
    paths: Array.isArray(data.paths) ? data.paths.map(String) : null,
    metadata: data.metadata && typeof data.metadata === 'object' ? data.metadata : {},
    scope,
    dir,
    filePath: skillMdPath,
    body,
  }
}

async function scanDir(skillsRoot, scope) {
  let entries
  try {
    entries = await fs.readdir(skillsRoot, { withFileTypes: true })
  } catch {
    return []
  }

  const found = []
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name.startsWith('.')) continue
    const skill = await loadSkillFile(path.join(skillsRoot, entry.name, 'SKILL.md'), scope)
    if (skill) found.push(skill)
  }
  return found
}

/**
 * 扫描项目级与用户级技能目录。
 * @returns {Promise<object[]>} 按名字去重，项目级优先
 */
export async function discoverSkills(workspaceRoot) {
  const [project, user] = await Promise.all([
    scanDir(path.join(workspaceRoot, '.kimi-ai', 'skills'), SkillScope.PROJECT),
    scanDir(path.join(os.homedir(), '.kimi-ai', 'skills'), SkillScope.USER),
  ])

  const byName = new Map()
  // 先放用户级，再让项目级覆盖同名项
  for (const skill of [...user, ...project]) byName.set(skill.name, skill)
  return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name))
}

export class SkillRegistry {
  #skills = new Map()

  constructor(skills = []) {
    for (const s of skills) this.#skills.set(s.name, s)
  }

  get(name) {
    return this.#skills.get(normalizeSkillName(name)) ?? null
  }

  list() {
    return [...this.#skills.values()]
  }

  get size() {
    return this.#skills.size
  }

  /** 模型可自动触发的技能。 */
  modelInvocable() {
    return this.list().filter((s) => !s.disableModelInvocation)
  }

  /**
   * 系统提示词里的技能清单。只有名字与描述，正文按需加载 —— 这是渐进披露的关键。
   * @returns {string|null}
   */
  promptSection() {
    const skills = this.modelInvocable()
    if (!skills.length) return null

    const lines = skills.map((s) => {
      const hint = s.whenToUse ? ` Use when: ${s.whenToUse}` : ''
      return `- **${s.name}**: ${s.description}${hint}`
    })

    return `<available_skills>
Skills are reusable instruction sets for specific tasks. The list below gives each skill's name and what it is for — the full instructions are NOT loaded yet.

When a task matches a skill, call the \`skill\` tool with that skill's name to load its instructions, then follow them. Do not guess at a skill's contents from its description alone.

${lines.join('\n')}
</available_skills>`
  }
}

/**
 * 技能正文里的变量替换。
 * `$ARGUMENTS` 全部参数、`$1`..`$9` 位置参数、`${SKILL_DIR}` 技能目录绝对路径。
 */
export function substituteSkillVariables(body, { args = '', skillDir = '' } = {}) {
  const positional = args.trim() ? args.trim().split(/\s+/) : []

  return body
    .replace(/\$\{SKILL_DIR\}/g, skillDir)
    .replace(/\$ARGUMENTS/g, args)
    .replace(/\$([1-9])/g, (_m, d) => positional[Number(d) - 1] ?? '')
}
