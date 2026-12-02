// Computer use on a member's Mac, through Brigade Computer Use.app
// (apps/computer-use-macos). The app holds Screen Recording and Accessibility
// itself: started with `open`, macOS treats it as its own app, not as part of
// the runner or the terminal that started it. A command it starts (run) gets
// them too, which a command in a teammate's own shell does not. It listens on a Unix socket in
// ~/.brigade/computer-use and checks the token it writes beside it.
//
// On a member's Linux computer, Brigade.app answers on the same socket itself (apps/desktop
// src/linux): no permission to hold there, but the pill with Stop and the input that Wayland lets
// no other process send. It writes the path that starts it to ~/.brigade/computer-use/app.
import { execFile, spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { createConnection } from 'node:net'
import { homedir } from 'node:os'
import { basename, join } from 'node:path'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)

export const COMPUTER_USE_APP = 'Brigade Computer Use.app'
const DIR = join(homedir(), '.brigade', 'computer-use')
/** Longest wait for the app to start listening after `open`. */
const LAUNCH_MS = 15_000
/** Longest a request waits; opening an app can take a while. */
const REQUEST_MS = 60_000
/** Longest a command waits for the one before it to end, in the runner's line for the helper. */
export const QUEUE_MS = 120_000

export class ComputerUseError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message)
  }
}

/**
 * The installed helper app: $BRIGADE_COMPUTER_USE_APP, the one inside DD Bot or Brigade,
 * or a standalone install in ~/Applications or /Applications. On Linux,
 * Brigade.app's own executable, as it last wrote it.
 */
export function computerUseApp(platform = process.platform): string | undefined {
  if (platform === 'linux') {
    const fromApp = (() => {
      try {
        return readFileSync(join(DIR, 'app'), 'utf8').trim()
      } catch {
        return undefined
      }
    })()
    return [process.env.BRIGADE_COMPUTER_USE_APP, fromApp].find((path) => path && existsSync(path))
  }
  if (platform !== 'darwin') return
  const candidates = [
    process.env.BRIGADE_COMPUTER_USE_APP,
    '/Applications/DD Bot.app/Contents/Helpers/DD Bot Computer Use.app',
    join(homedir(), 'Applications/DD Bot.app/Contents/Helpers/DD Bot Computer Use.app'),
    // Earlier DD Bot installs shipped the same helper under its upstream name.
    join('/Applications/DD Bot.app/Contents/Helpers', COMPUTER_USE_APP),
    join(homedir(), 'Applications/DD Bot.app/Contents/Helpers', COMPUTER_USE_APP),
    join('/Applications/Brigade.app/Contents/Resources', COMPUTER_USE_APP),
    join(homedir(), 'Applications/Brigade.app/Contents/Resources', COMPUTER_USE_APP),
    join(homedir(), 'Applications', COMPUTER_USE_APP),
    join('/Applications', COMPUTER_USE_APP),
  ]
  return candidates.find((path) => path && existsSync(path))
}

/**
 * Whether the app is not running (no socket, or nothing listening on it). A reset connection
 * counts too, unless `once`: the request may have reached the app before it went away.
 */
const notRunning = (error: unknown, once = false) =>
  ['ENOENT', 'ECONNREFUSED', ...(once ? [] : ['ECONNRESET'])].includes(
    (error as NodeJS.ErrnoException).code ?? '',
  )

export type RequestOptions = {
  /** The longest the reply may take, in ms, for a request that lasts (run). */
  wait?: number
  /** Never sent twice: for a request that must not be repeated (run). */
  once?: boolean
}

/**
 * One at a time, in the order asked: the helper runs one command at a time and refuses another
 * while one runs ("busy"), which made a teammate's two calls in parallel (a snapshot beside an
 * action) fail for nothing. A caller waits its turn here instead; one that gives up (its turn was
 * interrupted) or waited `max` ms leaves the line without running.
 */
export class Line {
  private last: Promise<void> = Promise.resolve()

  constructor(private readonly max = QUEUE_MS) {}

  async run<T>(work: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    const before = this.last
    let done!: () => void
    const mine = new Promise<void>((resolve) => (done = resolve))
    this.last = before.then(() => mine)
    try {
      await new Promise<void>((resolve, reject) => {
        if (signal?.aborted) return reject(new Error('aborted'))
        const timer = setTimeout(() => {
          signal?.removeEventListener('abort', aborted)
          reject(
            new ComputerUseError(
              'busy',
              `Another command has been running through Brigade Computer Use for over ${Math.round(this.max / 1000)} seconds. Try again once it has ended.`,
            ),
          )
        }, this.max)
        const aborted = () => {
          clearTimeout(timer)
          reject(new Error('aborted'))
        }
        signal?.addEventListener('abort', aborted, { once: true })
        void before.then(() => {
          clearTimeout(timer)
          signal?.removeEventListener('abort', aborted)
          resolve()
        })
      })
      return await work()
    } finally {
      done()
    }
  }
}

export class ComputerUseClient {
  private launching: Promise<void> | undefined
  private nextId = 1
  /** Commands (run), one after the other. */
  private readonly commands = new Line()

  constructor(private readonly app: string) {}

  async request(
    method: string,
    params: Record<string, unknown> = {},
    signal?: AbortSignal,
    options: RequestOptions = {},
  ): Promise<unknown> {
    if (method === 'run')
      return this.commands.run(() => this.attempt(method, params, signal, options), signal)
    return this.attempt(method, params, signal, options)
  }

  private async attempt(
    method: string,
    params: Record<string, unknown>,
    signal: AbortSignal | undefined,
    { wait = REQUEST_MS, once = false }: RequestOptions,
  ): Promise<unknown> {
    try {
      return await this.send(method, params, signal, wait)
    } catch (error) {
      if (!notRunning(error, once)) throw error
      await this.launch()
      return this.send(method, params, signal, wait)
    }
  }

  private launch() {
    this.launching ??= (async () => {
      if (process.platform === 'linux')
        // Brigade.app, which serves computer use as it starts (a second launch goes to the first).
        spawn(this.app, ['--computer-use'], { detached: true, stdio: 'ignore' }).unref()
      // -g: in the background, without taking the person's focus.
      else await execFileAsync('open', ['-g', '-a', this.app])
      const until = Date.now() + LAUNCH_MS
      for (;;) {
        try {
          await this.send('status', {})
          return
        } catch (error) {
          if (Date.now() > until)
            throw new Error(`${basename(this.app)} did not start: ${(error as Error).message}`)
          await new Promise((resolve) => setTimeout(resolve, 250))
        }
      }
    })().finally(() => {
      this.launching = undefined
    })
    return this.launching
  }

  private async send(
    method: string,
    params: Record<string, unknown>,
    signal?: AbortSignal,
    wait = REQUEST_MS,
  ) {
    const token = (await readFile(join(DIR, 'token'), 'utf8')).trim()
    const id = this.nextId++
    return new Promise<unknown>((resolve, reject) => {
      const socket = createConnection(join(DIR, 'sock'))
      let buffer = ''
      const finish = (error: Error | undefined, value?: unknown) => {
        clearTimeout(timer)
        signal?.removeEventListener('abort', aborted)
        socket.destroy()
        if (error) reject(error)
        else resolve(value)
      }
      const aborted = () => finish(new Error('aborted'))
      const timer = setTimeout(
        () => finish(new Error(`${basename(this.app)} did not answer ${method} in time`)),
        wait,
      )
      signal?.addEventListener('abort', aborted, { once: true })
      socket.on('error', (error) => finish(error))
      socket.on('connect', () => socket.write(`${JSON.stringify({ id, token, method, params })}\n`))
      socket.on('data', (data) => {
        buffer += data.toString('utf8')
        const newline = buffer.indexOf('\n')
        if (newline < 0) return
        let reply: { ok?: boolean; result?: unknown; error?: { code?: string; message?: string } }
        try {
          reply = JSON.parse(buffer.slice(0, newline))
        } catch {
          return finish(new Error(`${basename(this.app)} sent an unreadable reply`))
        }
        if (reply.ok) finish(undefined, reply.result)
        else
          finish(
            new ComputerUseError(
              reply.error?.code ?? 'failed',
              reply.error?.message ?? `${method} failed`,
            ),
          )
      })
    })
  }
}

let shared: ComputerUseClient | undefined

/** One client for the runner's threads, when the app is installed on this Mac (or Brigade.app on
 * this Linux computer). */
export function computerUseClient(): ComputerUseClient | undefined {
  const app = computerUseApp()
  if (!app) return
  shared ??= new ComputerUseClient(app)
  return shared
}
