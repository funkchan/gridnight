import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { redact } from './journal.ts'
import { command } from './crew.ts'

// The controller can be killed while Tirion continues. A second process waits
// on this worktree's transaction and consumes the committed response.
export function worker(path: string, prompt: string, run = command) {
  const db = new DatabaseSync(path)
  try {
    db.exec('PRAGMA busy_timeout=620000; PRAGMA synchronous=FULL; BEGIN IMMEDIATE; CREATE TABLE IF NOT EXISTS response(body TEXT,ok INTEGER)')
    const row = db.prepare('SELECT body,ok FROM response').get()
    if (row) return { body: String(row.body), ok: !!row.ok }
    let body = ''
    let ok = false
    try {
      body = redact(run('tirion', ['--prompt', prompt, '--prompt-permission-mode', 'fail-on-ask',
        '--no-subagents', '--allow-network=deny']).slice(0, 3000))
      ok = true
    } catch { body = 'Tirion failed or timed out' }
    db.prepare('INSERT INTO response VALUES (?,?)').run(body, Number(ok))
    db.exec('COMMIT')
    return { body, ok }
  } finally { db.close() }
}

if (pathToFileURL(process.argv[1]!).href === import.meta.url) {
  // Keep the receipt beside the repair worktree, never at a CLI-supplied path.
  const result = worker(process.cwd() + '.worker.db', readFileSync(0, 'utf8'))
  if (!result.ok) process.exitCode = 1
  else process.stdout.write(result.body)
}
