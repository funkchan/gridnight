import { resolve } from 'node:path'
import { existsSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { parseArgs } from 'node:util'
import { shiftId, type Entry } from './journal.ts'
import { html, parseCost, writeReport } from './report.ts'

const { values } = parseArgs({
  options: {
    'shift-id': { type: 'string', default: 'overnight' },
    'api-cost-usd': { type: 'string' },
    db: { type: 'string' }
  }
})
const id = shiftId(values['shift-id'])
const path = values.db ?? ['state/' + id + '.db', 'runs/' + id + '.db', 'runs/' + id + '.sqlite'].find(p => existsSync(p))
if (!path) throw new Error('No journal found. Specify --db <path>.')
if (resolve(path) === resolve('runs/morning-report.html')) throw new Error('Database cannot be the report output')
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
