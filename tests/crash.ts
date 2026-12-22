import { mkdirSync } from 'node:fs'
import { Journal } from '../src/journal.ts'
import { manifest } from '../src/manifest.ts'
import { Shift } from '../src/shift.ts'

mkdirSync('runs', { recursive: true })
mkdirSync('state', { recursive: true })
const plan = manifest.slice(0, 4)
const db = new Journal('test')
const shift = new Shift(db, plan, { live: true, hours: 0 })
function crash(stage: string) {
  if (process.argv[2] !== stage) return
  db.db.exec("BEGIN; DELETE FROM ledger")
  process.kill(process.pid, 'SIGKILL')
}
shift.readIssues = async () => []
shift.wait = async () => { }
shift.probe = async job => {
  if (job.id !== plan[2]?.id) return []
  crash('probe')
  return [{ kind: 'schema', expected: ['NAME'], observed: ['name', 'GEOID'] }]
}
shift.agent = async role => {
  if (role === 'Diagnoser') crash('diagnose')
  return role
}
shift.fix = () => {
  db.once('repair/test/commit', () => 'saved')
  crash('repair')
  throw new Error('scanner unavailable')
}
await shift.run()
db.db.close()
