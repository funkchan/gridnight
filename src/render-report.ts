import { isAbsolute, relative, resolve } from 'node:path'
import { existsSync, realpathSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { parseArgs } from 'node:util'
import { shiftId, type Entry } from './journal.ts'
import { html, parseCost, writeReport } from './report.ts'

function allowedPath(resolved: string) {
  for (const dir of [resolve('state'), resolve('runs')]) {
    const local = relative(dir, resolved)
    if (local.startsWith('..') || isAbsolute(local)) continue
    const match = /^(?:[a-zA-Z0-9_-]{1,64}[\\/])*[a-zA-Z0-9_-]{1,64}\.(?:db|sqlite)$/.exec(local)
    if (match) return resolve(dir, match[0])
  }
  throw new Error('Invalid database path. Use a .db or .sqlite file under state/ or runs/.')
}

function journalPath(candidate: string) {
  if (/^file:/i.test(candidate)) throw new Error('File URIs are not allowed')
  const local = allowedPath(resolve(candidate))
  // Check the actual target too, including symlinks in parent directories.
  return allowedPath(realpathSync(local))
}

const { values } = parseArgs({
  options: {
    'shift-id': { type: 'string', default: 'overnight' },
    'api-cost-usd': { type: 'string' },
    db: { type: 'string' }
  }
})
const id = shiftId(values['shift-id'])
const candidate = values.db ?? ['state/' + id + '.db', 'runs/' + id + '.db', 'runs/' + id + '.sqlite'].find(p => existsSync(p))
if (!candidate) throw new Error('No journal found. Specify --db <path>.')
const path = journalPath(candidate)
const cost = parseCost(values['api-cost-usd'] ?? process.env.GRIDNIGHT_API_COST_USD)
const db = new DatabaseSync(path, { readOnly: true })
try {
  const entries = db.prepare('SELECT entry FROM ledger ORDER BY rowid').all()
    .map(row => JSON.parse(String(row.entry)) as Entry)
  if (!entries.some(e => e.key === 'start')) throw new Error('Missing shift start')
  writeReport(html('', entries, cost), entries)
  console.log('Rendered runs/morning-report.html from ' + path + ' (' + entries.length + ' journal entries, read-only)')
} finally {
  db.close()
}
