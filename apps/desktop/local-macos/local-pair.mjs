// Mac-local pairing. The installed gateway binds to loopback. The member and the grant
// come from the signed-in API session, never from a workspace named by a local caller.
import { execFile, spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, open, readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'

const exec = promisify(execFile)
const safeId = (value) => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(value)
const visible = (text) =>
  String(text)
    .replace(/[\p{C}\u2028\u2029]/gu, ' ')
    .slice(0, 160)
const fail = (status, message) => Object.assign(new Error(message), { status })

async function confirmOnMac(workspace, email) {
  // Pass display text as an argument. The AppleScript itself is constant.
  const script = `on run argv
    activate
    set answer to display dialog (item 1 of argv) with title "DD Bot · 连接本机" buttons {"取消", "允许连接"} default button "允许连接" cancel button "取消" giving up after 90
    if gave up of answer then return "cancel"
    return "allow"
  end run`
  const message = `允许 ${visible(email)} 在工作区「${visible(workspace)}」使用这台 Mac 吗？\n\n该工作区的任务可以访问当前 Mac 用户有权使用的文件，并使用本机已登录的模型账号和额度。`
  try {
    const { stdout } = await exec('/usr/bin/osascript', ['-e', script, message], {
      timeout: 100_000,
    })
    return stdout.trim() === 'allow'
  } catch (e) {
    if (e.stderr?.includes('(-128)')) return false
    throw fail(503, '无法显示 Mac 授权窗口，请解锁 Mac 后重试。')
  }
}

export function localPairing(root, origin, confirm = confirmOnMac) {
  const state = join(root, '.local-run')
  const profiles = join(state, 'runner-profiles')
  const runner = join(root, 'apps/runner/dist/index.js')
  const children = new Map()
  let pending = false
  async function startProfile(home) {
    const log = await open(join(home, 'runner.log'), 'a', 0o600)
    try {
      if (children.has(home)) return
      const child = spawn(process.execPath, [runner, 'start'], {
        cwd: join(root, 'apps/runner'),
        env: { ...process.env, BRIGADE_HOME: home },
        stdio: ['ignore', log.fd, log.fd],
      })
      children.set(home, child)
      child.once('close', () => children.delete(home))
      child.on('error', () => console.error('DD Bot could not start a workspace runner'))
    } finally {
      await log.close()
    }
  }
  async function resume() {
    if (!existsSync(profiles)) return
    for (const w of await readdir(profiles, { withFileTypes: true })) {
      if (!w.isDirectory() || !safeId(w.name)) continue
      const dir = join(profiles, w.name)
      for (const m of await readdir(dir, { withFileTypes: true })) {
        const home = join(dir, m.name)
        if (m.isDirectory() && safeId(m.name) && existsSync(join(home, 'runner.json')))
          await startProfile(home)
      }
    }
  }

  async function connect(req, res) {
    if (!req.headers.cookie) throw fail(401, '请先登录 DD Bot。')
    const api = async (path, method = 'GET') => {
      const res = await fetch(origin + '/api' + path, {
        method,
        headers: { cookie: req.headers.cookie, origin },
        redirect: 'error',
        signal: AbortSignal.timeout(10_000),
      })
      if (!res.ok) throw fail(res.status, '无法读取当前工作区，请确认登录状态后重试。')
      return res.json()
    }
    const me = await api('/me')
    const workspace = me.workspaces?.find((w) => w.id === me.activeWorkspaceId)
    if (
      !workspace ||
      !safeId(workspace.id) ||
      !safeId(me.memberId) ||
      workspace.id !== req.headers['x-ddbot-workspace'] ||
      me.memberId !== req.headers['x-ddbot-member']
    )
      throw fail(409, '当前账号或工作区已切换，请刷新后重试。')
    if (pending) throw fail(409, 'Mac 上已有连接请求，请先处理授权窗口。')
    pending = true
    try {
      if (!(await confirm(workspace.name, me.user.email))) throw fail(409, '已取消连接。')
      if (res.destroyed) throw fail(409, '连接请求已结束。')
      const current = await api('/me')
      if (current.activeWorkspaceId !== workspace.id || current.memberId !== me.memberId)
        throw fail(409, '授权期间工作区已切换，请刷新后重试。')
      const home = join(profiles, workspace.id, me.memberId)
      const { computers } = await api('/computers')
      const saved = async (dir) => {
        try {
          return JSON.parse(await readFile(join(dir, 'runner.json'), 'utf8')).computerId
        } catch (err) {
          if (err.code === 'ENOENT') return null
          throw err
        }
      }
      const original = await saved(join(state, 'runner'))
      if (computers.some((c) => c.id === original && c.kind === 'member_machine')) {
        await exec(join(state, 'start.command'), ['runner'], { timeout: 12_000 })
        return
      }
      const id = await saved(home)
      const existing = computers.find((c) => c.id === id && c.kind === 'member_machine')
      if (existing?.online) return
      // A live process reconnects on its own. Its current token and turns stay intact.
      if (children.has(home)) {
        if (existing) return
        throw fail(409, '旧连接正在退出，请稍后重试。')
      }
      const issued = await api('/computers/link-code', 'POST')
      if (
        new URL(issued.appLink).searchParams.get('workspace') !== workspace.id ||
        !/^[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(issued.code)
      )
        throw fail(409, '配对信息已变化，请刷新后重试。')
      await mkdir(home, { recursive: true, mode: 0o700 })
      await exec(process.execPath, [runner, 'link', issued.code, '--api', origin], {
        cwd: join(root, 'apps/runner'),
        env: { ...process.env, BRIGADE_HOME: home },
        timeout: 25_000,
      })
      await startProfile(home)
    } finally {
      pending = false
    }
  }

  async function handle(req, res) {
    function reply(status, data) {
      res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' })
      res.end(JSON.stringify(data))
    }
    if (req.socket.remoteAddress !== '127.0.0.1' || req.headers.host !== new URL(origin).host)
      return reply(403, { error: '仅限本机使用。' })
    if (req.method === 'GET')
      return reply(200, { available: process.platform === 'darwin' && existsSync(runner) })
    if (
      req.method !== 'POST' ||
      req.headers.origin !== origin ||
      req.headers['content-type'] !== 'application/json' ||
      process.platform !== 'darwin'
    )
      return reply(403, { error: '请在这台 Mac 的 DD Bot 工作台里连接。' })
    try {
      await connect(req, res)
      reply(200, { starting: true })
    } catch (e) {
      reply(e.status ?? 503, {
        error: e.status ? e.message : '本机执行程序启动失败，请重试并检查本机服务。',
      })
    }
  }
  return { handle, resume }
}
