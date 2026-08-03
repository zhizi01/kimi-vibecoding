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
  sendChat: (payload) => ipcRenderer.invoke('chat:send', payload),
  // 流式回答：块事件通过 chat:event 推送，invoke 结束时返回最终结果
  sendChatStream: (payload) => ipcRenderer.invoke('chat:send-stream', payload),
  onChatEvent: (callback) => {
    const listener = (_e, data) => callback(data)
    ipcRenderer.on('chat:event', listener)
    return () => ipcRenderer.removeListener('chat:event', listener)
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
