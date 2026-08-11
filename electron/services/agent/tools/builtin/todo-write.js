// todo_write —— 结构化任务清单。
//
// 合并语义直接照搬 grok-build：merge=true 时按 id 合并，只发变化的项；缺字段
// 一律用旧值或 id 兜底，绝不因为模型漏字段而报错 —— 报错会让模型陷入
// "修参数 → 再报错"的空转，而自愈能让它继续干活。

const STATUSES = new Set(['pending', 'in_progress', 'completed', 'cancelled'])

const TAG = {
  pending: '[pending]',
  in_progress: '[in_progress]',
  completed: '[completed]',
  cancelled: '[cancelled]',
}

export function summarizeTodos(todos) {
  if (!todos.length) return 'No tasks currently tracked.'
  return todos.map((t) => `- ${TAG[t.status] ?? '[pending]'} ${t.id}: ${t.content}`).join('\n')
}

export const todoWriteTool = {
  name: 'todo_write',
  kind: 'plan',
  readOnly: false,
  description: `Create and manage a structured task list. The user sees this list live — it is your primary way to show progress.

Use for any task with 3+ steps. Skip for trivial single-step work.

- Mark an item completed as soon as it is done; do not batch completions to the end.
- Keep at most one item in_progress at a time.
- When merge is true (the default), send only the items you are changing. To flip a status without touching the text, send just id + status.`,
  parameters: {
    type: 'object',
    properties: {
      merge: {
        type: 'boolean',
        description:
          'When true (default), merges the provided todos into the existing list by id. When false, the provided todos replace the existing list.',
      },
      todos: {
        type: 'array',
        description: 'Array of todo items to write',
        items: {
          type: 'object',
          properties: {
            id: { type: 'string', description: 'Unique identifier for the todo item' },
            content: { type: 'string', description: 'The description/content of the todo item' },
            status: {
              type: 'string',
              enum: ['pending', 'in_progress', 'completed', 'cancelled'],
              description: 'The status of the todo item',
            },
          },
          required: ['id'],
        },
      },
    },
    required: ['todos'],
  },

  title: () => 'Update task list',

  async execute(input, ctx) {
    const incoming = Array.isArray(input.todos) ? input.todos : []
    const merge = input.merge !== false

    const seen = new Set()
    for (const t of incoming) {
      const id = String(t?.id ?? '').trim()
      if (!id) return 'Error: every todo item must have a non-empty id.'
      if (seen.has(id)) {
        return `Duplicate todo ID in request: "${id}". Each todo item must have a unique ID.`
      }
      seen.add(id)
    }

    const existing = ctx.todos.list()
    const byId = new Map(existing.map((t) => [t.id, t]))
    const next = merge ? [...existing] : []

    for (const raw of incoming) {
      const id = String(raw.id).trim()
      const status = STATUSES.has(raw.status) ? raw.status : null
      const content = typeof raw.content === 'string' && raw.content.trim() ? raw.content.trim() : null

      if (merge && byId.has(id)) {
        const prev = byId.get(id)
        const idx = next.findIndex((t) => t.id === id)
        next[idx] = { id, content: content ?? prev.content, status: status ?? prev.status }
      } else {
        const item = { id, content: content ?? id, status: status ?? 'pending' }
        const idx = next.findIndex((t) => t.id === id)
        if (idx >= 0) next[idx] = item
        else next.push(item)
      }
    }

    ctx.todos.replace(next)
    return { content: summarizeTodos(next), detail: { todos: next } }
  },
}
