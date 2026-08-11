const { contextBridge, ipcRenderer } = require('electron')

// 暴露给渲染进程的安全 API，按需在这里扩展
contextBridge.exposeInMainWorld('electronAPI', {
  platform: process.platform,
  versions: {
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
  },
})

contextBridge.exposeInMainWorld('kimiAPI', {
  // 启动页数据：最近项目、最近 7 天 tokens/代码行数、配额余量
  getLaunchData: () => ipcRenderer.invoke('launch:get-data'),
  // 外观设置：主题 / 背景图 / 模糊 / 遮罩
  getSettings: () => ipcRenderer.invoke('settings:get'),
  saveSettings: (patch) => ipcRenderer.invoke('settings:save', patch),
  // 立即保存（fire-and-forget），用于页面卸载前冲刷
  saveSettingsNow: (patch) => ipcRenderer.send('settings:save-now', patch),
  pickBackgroundImage: () => ipcRenderer.invoke('settings:pick-bg-image'),
  getBackgroundImageData: (filePath) => ipcRenderer.invoke('settings:bg-image-data', filePath),
  // API 授权测试
  testAuth: () => ipcRenderer.invoke('auth:test'),
  // 配额轮询结果推送（主进程每 5 分钟一次）
  onQuotaUpdate: (callback) => {
    const listener = (_e, data) => callback(data)
    ipcRenderer.on('quota:update', listener)
    return () => ipcRenderer.removeListener('quota:update', listener)
  },
  // 项目注册表
  addProject: () => ipcRenderer.invoke('projects:add'),
  removeProject: (id) => ipcRenderer.invoke('projects:remove', id),
  // 用系统浏览器打开外链
  openExternal: (url) => ipcRenderer.invoke('app:open-external', url),
  // 工程页
  listProjects: () => ipcRenderer.invoke('projects:list'),
  listFiles: (dirPath, rootPath) => ipcRenderer.invoke('files:list', dirPath, rootPath),
  listSessions: (projectId) => ipcRenderer.invoke('sessions:list', projectId),
  listAllSessions: () => ipcRenderer.invoke('sessions:list-all'),
  getSession: (projectId, sessionId) => ipcRenderer.invoke('sessions:get', projectId, sessionId),
  createSession: (projectId) => ipcRenderer.invoke('sessions:create', projectId),
  deleteSession: (projectId, sessionId) =>
    ipcRenderer.invoke('sessions:delete', projectId, sessionId),
  // Agent 回合：文本增量、工具调用、审批请求都通过 agent:event 推送，
  // invoke 结束时返回最终结果（含落盘后的会话）
  runAgent: (payload) => ipcRenderer.invoke('agent:run', payload),
  cancelAgent: (sessionId) => ipcRenderer.invoke('agent:cancel', sessionId),
  // 回合运行中再发消息：排队，在下一个安全注入点合并进上下文
  interjectAgent: (sessionId, text) => ipcRenderer.invoke('agent:interject', sessionId, text),
  // decision: 'allow' | 'allow_session' | 'deny'
  approveAgentTool: (sessionId, requestId, decision) =>
    ipcRenderer.invoke('agent:approve', sessionId, requestId, decision),
  isAgentRunning: (sessionId) => ipcRenderer.invoke('agent:running', sessionId),
  getAgentTodos: (sessionId) => ipcRenderer.invoke('agent:todos', sessionId),
  // 探测当前项目可用的技能与 MCP 服务器
  getAgentCapabilities: (projectId) => ipcRenderer.invoke('agent:capabilities', projectId),
  onAgentEvent: (callback) => {
    const listener = (_e, data) => callback(data)
    ipcRenderer.on('agent:event', listener)
    return () => ipcRenderer.removeListener('agent:event', listener)
  },
  listChatModels: () => ipcRenderer.invoke('chat:models'),
  getGitStatus: (root) => ipcRenderer.invoke('git:status', root),
  getGitLog: (root) => ipcRenderer.invoke('git:log', root),
  gitCommit: (root, message) => ipcRenderer.invoke('git:commit', root, message),
  gitRevert: (root) => ipcRenderer.invoke('git:revert', root),
  gitPush: (root) => ipcRenderer.invoke('git:push', root),
  showCommittedFile: (root, ref, rel) => ipcRenderer.invoke('git:show-file', root, ref, rel),
  readWorkFile: (root, rel) => ipcRenderer.invoke('files:read-work', root, rel),
  writeWorkFile: (root, rel, content) => ipcRenderer.invoke('files:write-work', root, rel, content),
  getProjectStats: (projectId) => ipcRenderer.invoke('usage:project-stats', projectId),
})
