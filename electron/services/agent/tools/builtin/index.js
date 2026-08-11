// 内建工具集合。
//
// 顺序即在 system prompt 与 UI 里的呈现顺序：先读、后搜、再改、最后执行。

import { readFileTool } from './read-file.js'
import { searchReplaceTool } from './search-replace.js'
import { writeFileTool } from './write-file.js'
import { listDirTool } from './list-dir.js'
import { globTool } from './glob.js'
import { grepTool } from './grep.js'
import { runTerminalCmdTool } from './run-terminal-cmd.js'
import { todoWriteTool } from './todo-write.js'

export const builtinTools = [
  readFileTool,
  listDirTool,
  globTool,
  grepTool,
  searchReplaceTool,
  writeFileTool,
  runTerminalCmdTool,
  todoWriteTool,
]

export {
  readFileTool,
  searchReplaceTool,
  writeFileTool,
  listDirTool,
  globTool,
  grepTool,
  runTerminalCmdTool,
  todoWriteTool,
}
