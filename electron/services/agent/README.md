# Coding Agent

Electron 主进程里的 AI 编码 Agent。架构参考 xAI Grok CLI（`grok-build-main`，Rust）的实现，
用 Node ESM 重写。逆向研究笔记见 `docs/grok-research/`。

## 它是什么

不是"一问一答"的聊天封装，而是一个完整的 **agentic loop**：模型可以读文件、搜代码、改代码、
跑命令，循环推进直到任务完成。一次用户输入可能产生几十轮工具调用。

## 模块地图

```
agent/
├── index.js            会话编排：runAgentTurn / cancel / interject / approve
├── turn.js             agentic loop 本体
├── chat-state.js       会话状态、请求组装、token 预算、压缩触发
├── conversation.js     条目模型与 OpenAI 兼容序列化
├── compaction.js       上下文压缩（摘要 + 历史重建）
├── stationarity.js     动作停滞检测（防死循环）
├── permissions.js      命令安全分类 + 审批状态机
├── tokens.js           token 估算与阈值
├── events.js           事件名常量
├── prompt/
│   ├── system-prompt.js  系统提示词组装
│   └── agents-md.js      AGENTS.md 发现与注入
├── skills/
│   ├── index.js        技能发现、注册表、变量替换
│   └── frontmatter.js  YAML frontmatter 子集解析
├── mcp/
│   ├── config.js       .mcp.json 读取 + 环境变量插值
│   ├── client.js       JSON-RPC 握手 / tools.list / tools.call
│   ├── manager.js      多服务器管理 + 命名空间投影
│   ├── transport/      stdio 与 Streamable HTTP
│   └── mock-server.mjs 测试用最小 MCP 服务器
├── sampler/
│   ├── index.js        流式采样器
│   ├── sse.js          SSE 解析
│   └── retry.js        错误分类与退避
└── tools/
    ├── registry.js     工具注册表
    ├── executor.js     批次执行（串行审批 + 并行执行 + 同路径互斥）
    ├── paths.js        工作区边界
    ├── truncate.js     输出截断
    └── builtin/        8 个内建工具
```

## 内建工具

| 工具 | 只读 | 说明 |
|---|---|---|
| `read_file` | 是 | `LINE_NUMBER→` 锚点格式，支持负 offset、分页、二进制检测 |
| `list_dir` | 是 | 预算驱动 BFS，大目录折叠成"文件数 + 扩展名分布" |
| `glob` | 是 | 按文件名模式查找，按 mtime 倒序 |
| `grep` | 是 | 优先 ripgrep，无 rg 时退回 JS 遍历 |
| `search_replace` | 否 | 精确字符串替换，空 `old_string` 建新文件 |
| `write_file` | 否 | 整文件写入 |
| `run_terminal_cmd` | 否 | PowerShell / bash，超时杀进程树 |
| `todo_write` | 否 | 结构化任务清单，UI 实时展示 |
| `skill` | 是 | 按需加载技能正文（有技能时才注册） |

外加所有 MCP 服务器提供的工具，以 `server__tool` 形式注册。

## Skills

技能放在 `<项目>/.kimi-ai/skills/<名字>/SKILL.md`（项目级）或 `~/.kimi-ai/skills/`（用户级），
同名时项目级覆盖用户级。格式是带 YAML frontmatter 的 markdown：

```markdown
---
name: commit
description: Create well-formatted git commits. Use when the user wants to commit changes.
argument-hint: "<message>"
allowed-tools: [run_terminal_cmd, read_file]
disable-model-invocation: false
---

# Commit
Target: $ARGUMENTS
Checklist: ${SKILL_DIR}/checklist.md
```

**渐进披露是这里的核心。** 系统提示词只放 `name + description` 一行；正文要等模型调用
`skill` 工具才加载。一个技能正文动辄几百行，全量注入几个就把窗口吃光了，而摘要只要几十 token。

正文支持 `$ARGUMENTS`、`$1`..`$9`、`${SKILL_DIR}` 替换。

## MCP

配置放在 `<项目>/.kimi-ai/mcp.json` 或 `~/Documents/.kimi-vibecoding/mcp.json`，
用社区标准格式（可从 Claude Desktop / Cursor 直接复制）：

```json
{
  "mcpServers": {
    "filesystem": {
      "command": "npx",
      "args": ["-y", "@modelcontextprotocol/server-filesystem", "./src"]
    },
    "linear": {
      "url": "https://mcp.linear.app/mcp",
      "headers": { "Authorization": "Bearer ${LINEAR_TOKEN}" }
    }
  }
}
```

支持 `${VAR}` 与 `${VAR:-default}` 插值、`enabled: false` 停用、`disabled_tools` 屏蔽单个工具、
`startup_timeout_sec` / `tool_timeout_sec` 调超时。协议版本固定 `2025-06-18`。

连接**按工作区缓存**跨回合复用——MCP 服务器启动常要几秒（npx 拉包更久），每回合重连不可接受。
单个服务器起不来只降级并报错，不影响会话本身。

## 五条不能改的语义

1. **工具错误是普通的 `tool_result`，永远不中断回合。** 让模型看到报错自己修，比直接把回合打断有用。
2. **路径必须过 `resolveInWorkspaceSafe`。** 这是唯一的工作区边界，`../` 穿越和符号链接逃逸都在这里挡。
3. **命令分类 fail closed。** 分析不了的结构（`$()`、反引号、管道进 shell）一律当危险。
4. **MCP 工具在 smart 模式下仍要审批。** 本地编辑可以自动放行是因为影响范围可预测、能用 git 撤销；
   外部服务器发消息、建 issue 都不具备这两点。首次调用问一次，之后靠"本会话都允许"消化。
5. **限定名必须恰好一个 `__` 边界。** 用重叠窗口数，不能用 `split('__')`——`a___b` 用 split 看着合法，
   实际反解不回唯一的 server/tool。

## 事件协议

主进程经 IPC channel `agent:event` 推送，payload 为 `{ sessionId, type, ...data }`。
事件名见 `events.js`。渲染进程侧的消费在 `src/views/ProjectView.vue` 的 `onAgentEvent`。

## 超时与挂死防护

长跑的 agent 最怕的不是报错，是**静默挂住**——没有异常、没有日志，回合就停在那里，
会话槽位也不释放。三处兜底：

| 场景 | 上限 | 行为 |
|---|---|---|
| 单次采样请求总时长 | 10 min | 中断，按可重试错误处理 |
| 流空闲（建连成功但不发数据） | 2 min | 断开重试。TCP 不会断，只能靠自己计时 |
| 用户不应答审批弹窗 | 10 min | 按拒绝处理，告知模型是超时而非主动拒绝 |

审批的定时器**不能** unref：它是那个 Promise 唯一的兜底，unref 后进程一空闲事件循环就退了。

## 测试

```bash
npm run test:agent
```

122 项，不依赖 Electron 和真实 API Key，但**不是全靠 mock**：

- **采样器**跑真实 HTTP + SSE（本地假 OpenAI 端点），响应被切成不规则 TCP 片段，
  覆盖 tool_call 分片重组、并行调用按 index 保序、reasoning 双字段名、错误响应体透出。
- **MCP** 跑真实子进程，走完整握手、分页发现、调用往返、超时、非法工具名过滤。
- **端到端**两条：模型请求读文件 → 工具真的读 → 第二轮请求带上配对的 `tool_calls`/`tool` 消息 →
  模型收工；以及危险命令被拒后回合优雅收尾。
- **agentic loop** 的分支逻辑（停滞、插话、取消、轮次上限）用脚本化采样器驱动。
