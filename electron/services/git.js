import fs from 'node:fs'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const run = promisify(execFile)

// Git 工作区概览：当前分支 + 变更文件（porcelain 逐行解析为 { x, y, path }）
export async function getGitStatus(root) {
  if (!root || !fs.existsSync(root)) return { ok: false, reason: 'missing' }
  try {
    const [{ stdout: branch }, { stdout: porcelain }] = await Promise.all([
      run('git', ['-C', root, 'rev-parse', '--abbrev-ref', 'HEAD'], { timeout: 10000 }),
      run('git', ['-C', root, 'status', '--porcelain'], { timeout: 10000 }),
    ])
    const changes = porcelain
      .split('\n')
      .filter(Boolean)
      .map((line) => ({ x: line[0], y: line[1], path: line.slice(3) }))
    return { ok: true, branch: branch.trim(), changes }
  } catch {
    // 未安装 git 或目录不是仓库
    return { ok: false, reason: 'not-a-repo' }
  }
}
