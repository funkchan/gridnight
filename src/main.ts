import { mkdirSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { Journal, shiftId } from './journal.ts'
import { manifest } from './manifest.ts'
import { pinned } from './pins.ts'
import { preflight } from './preflight.ts'
import { Shift } from './shift.ts'

export function options(args: string[]) {
  const { values: v } = parseArgs({
    args, options: {
      mode: { type: 'string' }, quick: { type: 'boolean' }, report: { type: 'boolean' },
      'shift-hours': { type: 'string' }, 'shift-id': { type: 'string' }
    }
  })
  const mode = v.mode ?? (v.quick ? 'dry-run' : 'live')
  const hours = v.quick ? 0 : Number(v['shift-hours'] ?? 6)
  const id = shiftId(v['shift-id'] ?? (mode === 'live' ? 'overnight' : 'preview'))
  if (!['live', 'dry-run'].includes(mode) || (!v.quick && !(hours > 0 && hours <= 48)) || (v.quick && v['shift-hours']))
    throw new Error('Invalid mode or duration')
  return { id, live: mode === 'live', hours, report: v.report }
}

const config = options(process.argv.slice(2))
if (config.live && !config.report) await preflight()
mkdirSync('state', { recursive: true })
mkdirSync('runs', { recursive: true })
const db = new Journal(config.id)
try {
  const shift = new Shift(db, manifest.map(pinned), { live: config.live, hours: config.hours })
  console.log(config.report ? shift.snapshot() : await shift.run())
} finally { db.db.close() }
