import type { Entry } from './journal.ts'
import type { Result } from './shift.ts'

export function healthy(r: Result) { return !r.error && !r.findings.length }
export function summary(r: Result) {
  return r.error || r.findings.map(f => f.kind + ' expected ' + JSON.stringify(f.expected) + ' received ' + JSON.stringify(f.observed)).join(' / ')
}
export function audit(events: Entry[]) {
  const done = new Set<string>()
  const sessions = events.filter(e => e.key.startsWith('session/'))
  let duplicates = 0
  let interrupted = 0
  const starts = new Set<string>()
  for (const { key } of events) {
    if (key.startsWith('done/')) done.add(key.slice(5))
    if (!key.startsWith('probing/')) continue
    const unit = key.split('/').slice(1, 4).join('/')
    if (done.has(unit)) duplicates++
    else if (starts.has(unit)) interrupted++
    starts.add(unit)
  }
  const latest = sessions.at(-1)
  const seconds = latest ? Math.floor((Date.parse(events.at(-1)!.utc) - Date.parse(latest.utc)) / 1000) : 0
  const restarts = Math.max(0, sessions.length - 1)
  const text = restarts + ' restarts · ' + seconds + ' s in latest session · ' + duplicates +
    ' repeated finished probes · ' + interrupted + ' interrupted retries · ' + done.size + ' committed checkpoints'
  return { restarts, duplicates, interrupted, seconds, checkpoints: done.size, text }
}

