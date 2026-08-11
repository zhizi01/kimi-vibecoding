import { app, BrowserWindow, ipcMain, shell } from 'electron'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { getLaunchData, testAuth, getQuota } from './services/kimiData.js'
import { pickAndAddProject, removeProject, listProjects } from './services/projects.js'
import { listDir, readWorkFile, writeWorkFile } from './services/files.js'
import {
  listSessions,
  getSession,
  createSession,
  deleteSession,
} from './services/sessions.js'
import {
  sendAgentTurn,
  listModels,
  cancelAgentTurn,
  interjectAgentTurn,
  resolveApproval,
  isAgentRunning,
  getTodos,
  getCapabilities,
  closeAllMcp,
} from './services/chat.js'
import { getGitStatus, getGitLog, gitCommit, gitRevert, gitPush, showCommittedFile } from './services/git.js'
import { aggregateUsage } from './services/usage.js'
import {
  getSettings,
  saveSettings,
  pickBackgroundImage,
  getBackgroundImageData,
} from './services/settings.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

// 开发模式下由 vite dev server 提供页面，打包后加载构建产物
const DEV_SERVER_URL = 'http://localhost:5173'

function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 960,
    minHeight: 600,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  })

  if (app.isPackaged) {
    win.loadFile(path.join(__dirname, '../dist/index.html'))
  } else {
    win.loadURL(DEV_SERVER_URL)
    win.webContents.openDevTools({ mode: 'detach' })
  }
}

// 每 5 分钟轮询一次 KIMI 配额；未配置 API Key 时跳过本轮，等待下一轮
const QUOTA_POLL_MS = 5 * 60 * 1000

function startQuotaPolling() {
  setInterval(async () => {
    if (!getSettings().apiKey) return
    const quota = await getQuota()
    for (const win of BrowserWindow.getAllWindows()) {
      win.webContents.send('quota:update', quota)
    }
  }, QUOTA_POLL_MS)
}

app.whenReady().then(() => {
  ipcMain.handle('launch:get-data', () => getLaunchData())
  ipcMain.handle('settings:get', () => getSettings())
  ipcMain.handle('settings:save', (_e, patch) => saveSettings(patch ?? {}))
  // 页面卸载前的立即保存通道（防抖未触发时兜底，防止配置丢失）
  ipcMain.on('settings:save-now', (_e, patch) => saveSettings(patch ?? {}))
  ipcMain.handle('settings:pick-bg-image', (e) => {
    const win = BrowserWindow.fromWebContents(e.sender)
    return pickBackgroundImage(win)
  })
  ipcMain.handle('settings:bg-image-data', (_e, filePath) => getBackgroundImageData(filePath))
  ipcMain.handle('auth:test', () => testAuth())
  ipcMain.handle('projects:add', (e) => pickAndAddProject(BrowserWindow.fromWebContents(e.sender)))
  ipcMain.handle('projects:remove', (_e, id) => removeProject(id))
  // 外链一律交给系统浏览器打开
  ipcMain.handle('app:open-external', (_e, url) => {
    if (typeof url === 'string' && /^https?:\/\//.test(url)) shell.openExternal(url)
  })

  // ===== 工程页 =====
  ipcMain.handle('projects:list', () => listProjects())
  ipcMain.handle('files:list', (_e, dirPath, rootPath) => listDir(dirPath, rootPath))
  ipcMain.handle('sessions:list', (_e, projectId) => listSessions(projectId))
  // 一次性返回所有工程的会话元数据：{ [projectId]: [meta...] }
  ipcMain.handle('sessions:list-all', () => {
    const map = {}
    for (const p of listProjects()) map[p.id] = listSessions(p.id)
    return map
  })
  ipcMain.handle('sessions:get', (_e, projectId, sessionId) => getSession(projectId, sessionId))
  ipcMain.handle('sessions:create', (_e, projectId) => createSession(projectId))
  ipcMain.handle('sessions:delete', (_e, projectId, sessionId) =>
    deleteSession(projectId, sessionId)
  )
  // Agent 回合：流式增量、工具调用、审批请求都经 agent:event 推回渲染进程
  ipcMain.handle('agent:run', (e, payload) =>
    sendAgentTurn(payload, (msg) => {
      if (!e.sender.isDestroyed()) e.sender.send('agent:event', msg)
    })
  )
  ipcMain.handle('agent:cancel', (_e, sessionId) => cancelAgentTurn(sessionId))
  ipcMain.handle('agent:interject', (_e, sessionId, text) => interjectAgentTurn(sessionId, text))
  ipcMain.handle('agent:approve', (_e, sessionId, requestId, decision) =>
    resolveApproval(sessionId, requestId, decision)
  )
  ipcMain.handle('agent:running', (_e, sessionId) => isAgentRunning(sessionId))
  ipcMain.handle('agent:todos', (_e, sessionId) => getTodos(sessionId))
  // 技能与 MCP 能力探测（设置页展示，会真的连一次 MCP 服务器）
  ipcMain.handle('agent:capabilities', (_e, projectId) => getCapabilities(projectId))
  ipcMain.handle('chat:models', () => listModels())
  ipcMain.handle('git:status', (_e, root) => getGitStatus(root))
  ipcMain.handle('git:log', (_e, root) => getGitLog(root))
  ipcMain.handle('git:commit', (_e, root, message) => gitCommit(root, message))
  ipcMain.handle('git:revert', (_e, root) => gitRevert(root))
  ipcMain.handle('git:push', (_e, root) => gitPush(root))
  ipcMain.handle('git:show-file', (_e, root, ref, rel) => showCommittedFile(root, ref, rel))
  ipcMain.handle('files:read-work', (_e, root, rel) => readWorkFile(root, rel))
  ipcMain.handle('files:write-work', (_e, root, rel, content) => writeWorkFile(root, rel, content))
  ipcMain.handle('usage:project-stats', (_e, projectId) => {
    const { byProject } = aggregateUsage()
    const agg = byProject.get(projectId)
    return {
      totalTokens: agg?.totalTokens ?? 0,
      totalLines: agg?.totalLines ?? 0,
    }
  })
  createWindow()
  startQuotaPolling()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

// MCP stdio 服务器是我们起的子进程，退出前必须收掉，否则会留下孤儿进程
app.on('before-quit', () => closeAllMcp())

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
