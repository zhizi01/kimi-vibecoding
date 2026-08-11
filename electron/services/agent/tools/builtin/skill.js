// skill —— 按需加载技能正文。
//
// 这是渐进披露的下半段：系统提示词只给了技能的名字和用途，模型判断某个技能相关
// 时用这个工具把完整指令拉进上下文。返回的正文包在 <skill_instructions> 里，让
// 模型清楚这是要遵循的指令，而不是普通的文件内容。

import { substituteSkillVariables, MAX_SKILL_BODY_BYTES } from '../../skills/index.js'
import { truncateMiddle } from '../truncate.js'

export function createSkillTool(registry) {
  const names = registry.modelInvocable().map((s) => s.name)

  return {
    name: 'skill',
    kind: 'skill',
    readOnly: true,
    description: `Load the full instructions for a skill.

Skills are reusable instruction sets listed in <available_skills>. Call this tool when a task matches a skill, then follow the instructions it returns.

- Load a skill before starting the work it covers, not after.
- The instructions may reference files inside the skill's own directory; read them with \`read_file\` as needed.
- Loading a skill you end up not needing is cheap. Guessing at its contents is not.`,
    parameters: {
      type: 'object',
      properties: {
        name: {
          type: 'string',
          description: 'The name of the skill to load.',
          ...(names.length ? { enum: names } : {}),
        },
        arguments: {
          type: 'string',
          description:
            'Optional arguments to pass to the skill, substituted into $ARGUMENTS and $1..$9 in its instructions.',
        },
      },
      required: ['name'],
    },

    title: (input) => `Skill: ${input?.name ?? ''}`,

    async execute(input) {
      const skill = registry.get(input?.name)
      if (!skill) {
        const available = names.length ? names.join(', ') : '(none configured)'
        return `Error: unknown skill "${input?.name}". Available skills: ${available}.`
      }
      if (skill.disableModelInvocation) {
        return `Error: the skill "${skill.name}" can only be invoked by the user, not automatically.`
      }

      const body = substituteSkillVariables(skill.body, {
        args: String(input?.arguments ?? ''),
        skillDir: skill.dir,
      })

      const { text, truncated } = truncateMiddle(
        body,
        MAX_SKILL_BODY_BYTES,
        'Read the SKILL.md file directly for the omitted portion.'
      )

      const header = [
        `Skill: ${skill.name}`,
        `Directory: ${skill.dir}`,
        skill.allowedTools.length ? `Allowed tools: ${skill.allowedTools.join(', ')}` : null,
      ]
        .filter(Boolean)
        .join('\n')

      return {
        content: `<skill_instructions>\n${header}\n\n${text}\n</skill_instructions>`,
        detail: { skill: skill.name, dir: skill.dir, truncated },
      }
    },
  }
}
