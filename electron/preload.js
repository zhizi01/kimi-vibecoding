import { contextBridge } from 'electron'

// 暴露给渲染进程的安全 API，按需在这里扩展
contextBridge.exposeInMainWorld('electronAPI', {
  platform: process.platform,
  versions: {
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
  },
})
