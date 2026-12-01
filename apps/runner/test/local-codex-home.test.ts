import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, readlink, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { privateCodexHome } from '../src/local-codex-home.js'

test('a local Codex runner keeps the login and imports only its own rollouts once', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'ddbot-codex-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const personal = join(root, 'personal')
  const first = join(root, 'runner')
  const other = join(root, 'runner-other')
  const date = 'sessions/2026/11/30'
  await mkdir(join(personal, date), { recursive: true })
  const db = new DatabaseSync(join(personal, 'state_5.sqlite'))
  db.exec('CREATE TABLE threads (id TEXT, cwd TEXT, rollout_path TEXT)')
  const add = db.prepare('INSERT INTO threads VALUES (?, ?, ?)')
  const file = async (n: number, owner: string, originator: string) => {
    const id = '00000000-0000-4000-a000-' + String(n).padStart(12, '0')
    const name = 'rollout-2026-11-30T08-05-13-' + id + '.jsonl'
    const cwd = join(owner, 'teammates', 'bot', 'threads', 'task')
    const text = JSON.stringify({ type: 'session_meta', payload: { id, cwd, originator } })
    await writeFile(join(personal, date, name), text + '\n')
    add.run(id, cwd, join(personal, date, name))
    return join(date, name)
  }
  const owned = await file(1, first, 'ai-sdk-harness-codex')
  const direct = await file(2, first, 'codex-desktop')
  const sibling = await file(3, other, 'ai-sdk-harness-codex')
  db.close()
  const home = await privateCodexHome(first, personal, personal)
  for (const name of ['auth.json', 'auth.lock', 'auth.json.lock'])
    assert.equal(await readlink(join(home, name)), join(personal, name))
  assert.equal(
    await readFile(join(home, owned), 'utf8'),
    await readFile(join(personal, owned), 'utf8'),
  )
  for (const hidden of [direct, sibling, 'state_5.sqlite'])
    await assert.rejects(readFile(join(home, hidden)), { code: 'ENOENT' })
  await writeFile(join(home, owned), 'continued privately')
  await privateCodexHome(first, personal, personal)
  assert.equal(await readFile(join(home, owned), 'utf8'), 'continued privately')
  assert.notEqual(await readFile(join(personal, owned), 'utf8'), 'continued privately')
})
