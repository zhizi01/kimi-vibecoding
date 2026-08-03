import fs from 'node:fs'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { previewKind, mimeOf, isBinaryBuffer, TEXT_MAX, MEDIA_MAX } from './files.js'

const run = promisify(execFile)

// Git 工作区概览：当前分支 + 上游与 ahead/behind + 变更文件（porcelain 逐行解析为 { x, y, path }）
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

    // 上游分支与领先/落后计数（VSCode 状态栏同款）；无上游时保持 null/0
    let upstream = null
    let ahead = 0
    let behind = 0
    try {
      const { stdout: up } = await run(
        'git',
        ['-C', root, 'rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}'],
        { timeout: 10000 }
      )
      upstream = up.trim()
      const { stdout: counts } = await run(
        'git',
        ['-C', root, 'rev-list', '--left-right', '--count', 'HEAD...@{u}'],
        { timeout: 10000 }
      )
      const [a, b] = counts.trim().split(/\s+/).map(Number)
      ahead = a || 0
      behind = b || 0
    } catch {
      // 当前分支未关联远程上游
    }

    return { ok: true, branch: branch.trim(), upstream, ahead, behind, changes }
  } catch {
    // 未安装 git 或目录不是仓库
    return { ok: false, reason: 'not-a-repo' }
  }
}

// 提交记录：%x1e 分隔每次提交，%x1f 分隔字段，--name-status 附带变更文件
export async function getGitLog(root, limit = 100) {
  if (!root || !fs.existsSync(root)) return { ok: false, reason: 'missing' }
  try {
    const { stdout } = await run(
      'git',
      [
        '-C',
        root,
        'log',
        '--pretty=format:%x1e%H%x1f%h%x1f%an%x1f%at%x1f%s',
        '--name-status',
        '-n',
        String(limit),
      ],
      { timeout: 15000, maxBuffer: 8 * 1024 * 1024 }
    )
    const commits = []
    for (const chunk of stdout.split('\x1e')) {
      const lines = chunk
        .split('\n')
        .map((l) => l.trimEnd())
        .filter(Boolean)
      if (!lines.length) continue
      const [hash, shortHash, author, at, subject] = lines[0].split('\x1f')
      if (!hash) continue
      const files = []
      for (const line of lines.slice(1)) {
        const [status, ...paths] = line.split('\t')
        if (!status || !paths.length) continue
        // 重命名取新路径展示
        files.push({ status: status[0], path: paths[paths.length - 1] })
      }
      commits.push({ hash, shortHash, author, time: Number(at) * 1000, subject, files })
    }

    // 未推送集合：有上游取 @{u}..HEAD；无上游则全部本地提交均未推送
    let unpushed
    try {
      const { stdout } = await run('git', ['-C', root, 'log', '@{u}..HEAD', '--pretty=format:%H'], {
        timeout: 10000,
      })
      unpushed = new Set(stdout.split('\n').filter(Boolean))
    } catch {
      unpushed = new Set(commits.map((c) => c.hash))
    }
    for (const c of commits) c.unpushed = unpushed.has(c.hash)

    return { ok: true, commits }
  } catch {
    // 无提交（新仓库）或不是仓库
    return { ok: false, reason: 'not-a-repo' }
  }
}

// 提交全部修改：add -A 后 commit
export async function gitCommit(root, message) {
  const msg = (message ?? '').trim()
  if (!msg) return { ok: false, error: '提交说明不能为空' }
  try {
    await run('git', ['-C', root, 'add', '-A'], { timeout: 30000 })
    const { stdout } = await run('git', ['-C', root, 'commit', '-m', msg], { timeout: 30000 })
    return { ok: true, output: stdout.trim() }
  } catch (err) {
    return { ok: false, error: err?.stderr?.trim() || err?.message || '提交失败' }
  }
}

// 撤回全部未提交修改：tracked 重置到 HEAD，未跟踪文件清除
export async function gitRevert(root) {
  try {
    await run('git', ['-C', root, 'reset', '--hard', 'HEAD'], { timeout: 30000 })
    await run('git', ['-C', root, 'clean', '-fd'], { timeout: 30000 })
    return { ok: true }
  } catch (err) {
    return { ok: false, error: err?.stderr?.trim() || err?.message || '撤回失败' }
  }
}

// 推送到云端：有上游直接 push；无上游则 push -u origin 当前分支
export async function gitPush(root) {
  try {
    let args = ['-C', root, 'push']
    try {
      await run('git', ['-C', root, 'rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}'], {
        timeout: 10000,
      })
    } catch {
      const { stdout: branch } = await run(
        'git',
        ['-C', root, 'rev-parse', '--abbrev-ref', 'HEAD'],
        { timeout: 10000 }
      )
      args = ['-C', root, 'push', '-u', 'origin', branch.trim()]
    }
    // git push 的进度与结果信息走 stderr，成功也合并返回
    const { stdout, stderr } = await run('git', args, { timeout: 120000 })
    return { ok: true, output: `${stdout}${stderr}`.trim() }
  } catch (err) {
    return { ok: false, error: err?.stderr?.trim() || err?.message || '推送失败' }
  }
}

// 读取某次提交中的文件内容用于预览（git show <ref>:<path>，buffer 取出再按类型编码）
export async function showCommittedFile(root, ref, relPath) {
  if (!/^[0-9a-f]{4,40}$/i.test(ref ?? '')) return { ok: false, error: '非法提交引用' }
  const kind = previewKind(relPath)
  try {
    const { stdout, stderr } = await run('git', ['-C', root, 'show', `${ref}:${relPath}`], {
      timeout: 15000,
      maxBuffer: MEDIA_MAX + 1024 * 1024,
      encoding: 'buffer',
    })
    const buf = stdout
    if (kind === 'text') {
      if (buf.length > TEXT_MAX) return { ok: false, error: '文件过大（>2MB），不支持预览' }
      if (isBinaryBuffer(buf)) return { ok: false, error: '二进制文件，不支持预览' }
      return { ok: true, kind, name: path.basename(relPath), content: buf.toString('utf-8') }
    }
    if (buf.length > MEDIA_MAX) return { ok: false, error: '媒体文件过大（>20MB），不支持预览' }
    return {
      ok: true,
      kind,
      name: path.basename(relPath),
      dataUrl: `data:${mimeOf(relPath)};base64,${buf.toString('base64')}`,
    }
  } catch (err) {
    const detail = err?.stderr?.toString().trim()
    return { ok: false, error: detail || '读取提交文件失败' }
  }
}
