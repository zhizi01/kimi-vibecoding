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
})
