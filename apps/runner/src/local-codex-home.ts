// Copy only earlier DD Bot rollouts, preserving their Codex thread IDs for resume.
// Never edit the personal index. A newer private continuation wins on subsequent runs.
import { constants, createReadStream } from 'node:fs'
import {
  access,
  copyFile,
  link,
  mkdir,
  mkdtemp,
  readlink,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises'
import { createInterface } from 'node:readline'
import { homedir } from 'node:os'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'

const originator = 'ai-sdk-harness-codex'
const ownedFolder = /^(?:teammates\/[\w-]+\/threads\/[\w-]+|state\/[\w-]+-runs\/[\w-]+)$/

async function exists(path: string) {
  try {
    await access(path)
    return true
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return false
    throw err
  }
}

async function metadata(file: string) {
  const stream = createReadStream(file, { encoding: 'utf8' })
  const lines = createInterface({ input: stream, crlfDelay: Infinity })
  try {
    for await (const line of lines) {
      const record = JSON.parse(line)
      return record.type === 'session_meta' ? record.payload : undefined
    }
  } finally {
    lines.close()
    stream.destroy()
  }
}

async function importCodexHistory(
  runnerHome: string,
  loginHome: string,
  privateHome: string,
  indexHome: string,
) {
  const dbPath = join(indexHome, 'state_5.sqlite')
  if (!(await exists(dbPath))) return
  const { DatabaseSync } = await import('node:sqlite')
  const db = new DatabaseSync(dbPath, { readOnly: true })
  let rows: { id: string; cwd: string; rollout_path: string }[]
  try {
    const prefix = resolve(runnerHome) + sep
    // Older state databases have no originator column; always verify the rollout itself.
    if (
      !db
        .prepare('PRAGMA table_info(threads)')
        .all()
        .some((col) => col.name === 'rollout_path')
    )
      return
    rows = db
      .prepare('SELECT id, cwd, rollout_path FROM threads WHERE instr(cwd, ?) = 1')
      .all(prefix) as typeof rows
  } finally {
    db.close()
  }

  for (const row of rows) {
    if (!ownedFolder.test(relative(runnerHome, row.cwd))) continue
    const file = row.rollout_path
    const path = relative(loginHome, file)
    if (
      !/^(sessions\/\d{4}\/\d{2}\/\d{2}|archived_sessions)\/rollout-[^/]+\.jsonl$/.test(path) ||
      !/^[0-9a-f-]{36}$/.test(row.id) ||
      !basename(file).endsWith(row.id + '.jsonl')
    )
      continue
    const filename = basename(file)
    const date = /^rollout-(\d{4})-(\d{2})-(\d{2})T/.exec(filename)
    if (!date) continue
    const dest = join(privateHome, 'sessions', ...date.slice(1), filename)
    if (await exists(dest)) continue
    if (!(await exists(file))) continue
    const info = await metadata(file)
    if (info?.id !== row.id || info.cwd !== row.cwd || info.originator !== originator) continue
    await mkdir(dirname(dest), { recursive: true, mode: 0o700 })
    const temp = await mkdtemp(join(dirname(dest), '.dd-import-'))
    try {
      // Private copy and atomic, no-clobber publish, including concurrent or interrupted upgrades.
      const copy = join(temp, 'rollout')
      await copyFile(file, copy, constants.COPYFILE_FICLONE)
      try {
        await link(copy, dest)
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err
      }
    } finally {
      await rm(temp, { recursive: true, force: true })
    }
  }
}

/** Keep the machine login but give this runner its own conversation store. */
export async function privateCodexHome(
  runnerHome: string,
  loginHome = resolve(process.env.CODEX_HOME || join(homedir(), '.codex')),
  indexHome = process.env.CODEX_SQLITE_HOME || loginHome,
) {
  const home = resolve(runnerHome, 'codex')
  if (home === resolve(loginHome)) throw new Error('DD Bot needs its own Codex directory')
  await mkdir(home, { recursive: true, mode: 0o700 })
  // Use the live file and its cross-process locks. Copying a rotating ChatGPT
  // login creates two independent writers and can invalidate the original login.
  for (const name of ['auth.json', 'auth.lock', 'auth.json.lock']) {
    const file = join(home, name)
    const target = resolve(loginHome, name)
    try {
      await symlink(target, file)
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST' || (await readlink(file)) !== target)
        throw err
    }
  }
  const imported = join(home, '.dd-bot-history-import-v1')
  if (!(await exists(imported))) {
    await importCodexHistory(runnerHome, loginHome, home, indexHome)
    await writeFile(imported, '', { mode: 0o600 })
  }
  return home
}
