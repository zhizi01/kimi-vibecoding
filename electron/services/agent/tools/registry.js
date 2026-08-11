// 工具注册表。
//
// 每个工具是一个普通对象，契约见下方 typedef。`readOnly` 是一等公民：它同时
// 决定要不要走审批、能不能并行、以及停滞检测里算不算"空转"。

/**
 * @typedef {object} Tool
 * @property {string} name              发送给模型的工具名
 * @property {string} kind              语义类别：read/edit/execute/search/list/plan/task
 * @property {boolean} readOnly         是否只读（不改变外部世界）
 * @property {string} description       给模型的工具说明
 * @property {object} parameters        JSON Schema
 * @property {(input:object)=>string} [title]      UI 上显示的一行标题
 * @property {(input:object,ctx:object)=>string|null} [writePath] 写入目标路径，用于同路径互斥
 * @property {(input:object,ctx:object)=>Promise<string|{content:string,detail?:object}>} execute
 */

export class ToolRegistry {
  #tools = new Map()

  register(tool) {
    if (!tool?.name) throw new Error('tool must have a name')
    this.#tools.set(tool.name, tool)
    return this
  }

  registerAll(tools) {
    for (const t of tools) this.register(t)
    return this
  }

  get(name) {
    return this.#tools.get(name) ?? null
  }

  has(name) {
    return this.#tools.has(name)
  }

  names() {
    return [...this.#tools.keys()]
  }

  all() {
    return [...this.#tools.values()]
  }

  isReadOnly(name) {
    return this.#tools.get(name)?.readOnly ?? false
  }

  kindOf(name) {
    return this.#tools.get(name)?.kind ?? 'other'
  }

  /** 导出成 OpenAI function-calling 的 tools 数组。 */
  specs() {
    return this.all().map((t) => ({
      type: 'function',
      function: {
        name: t.name,
        description: t.description,
        parameters: t.parameters,
      },
    }))
  }
}
