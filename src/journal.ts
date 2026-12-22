import { DatabaseSync } from 'node:sqlite'
import { appendFileSync, renameSync, writeFileSync } from 'node:fs'

export function shiftId(value: string) {
  const id = /^[a-zA-Z0-9_-]{1,64}$/.exec(value)?.[0]
  if (!id || id === 'gridnight') throw new Error('Invalid shift id')
  return id
}

export function publish(path: string, body: string) {
  writeFileSync(path + '.tmp', body)
  renameSync(path + '.tmp', path)
}

export function eastern(ms: number) {
  return new Date(ms).toLocaleString('en-US', { timeZone: 'America/New_York', timeZoneName: 'short' })
}

export function redact(text: string) {
  let safe = text.replaceAll(/(Bearer |Basic |(?:token|password|api[_-]?key)=)[^\s"&]+/gi, '$1[redacted]')
  for (const [name, value] of Object.entries(process.env)) {
    if (/TOKEN|SECRET|PASSWORD|API_KEY/.test(name) && value && value.length >= 6)
      safe = safe.replaceAll(value, '[redacted]')
  }
  return safe
}

export interface Entry { key: string; utc: string; et: string; value: unknown }
function line(e: Entry) {
  return [e.utc, e.et, e.key, JSON.stringify(e.value)].join(' | ') + '\n'
}

// The event itself is the checkpoint. Logs are rebuildable projections.
export class Journal {
  db: DatabaseSync
  path: string
  events = new Map<string, Entry>()
  clock = Date.now

  constructor(value: string) {
    const id = shiftId(value)
    this.path = 'runs/' + id
    this.db = new DatabaseSync('state/' + id + '.db')
    try {
      this.db.exec(`PRAGMA locking_mode=EXCLUSIVE; PRAGMA synchronous=FULL;
        BEGIN EXCLUSIVE; CREATE TABLE IF NOT EXISTS ledger (id TEXT PRIMARY KEY, entry TEXT); COMMIT`)
      for (const row of this.db.prepare('SELECT entry FROM ledger ORDER BY rowid').iterate()) {
        const entry = JSON.parse(String(row.entry)) as Entry
        this.events.set(entry.key, entry)
      }
      const all = [...this.events.values()]
      publish(this.path + '.jsonl', all.map(e => JSON.stringify(e) + '\n').join(''))
      publish(this.path + '.log', all.map(line).join(''))
    } catch (error) {
      this.db.close()
      throw error
    }
  }

  save<T>(key: string, value: T): T {
    const ms = this.clock()
    const entry = { key, utc: new Date(ms).toISOString(), et: eastern(ms), value }
    const encoded = JSON.stringify(entry, (_, v: unknown) => typeof v === 'string' ? redact(v) : v)
    const safe = JSON.parse(encoded) as Entry
    this.db.prepare('INSERT INTO ledger VALUES (?,?)').run(key, encoded)
    this.events.set(key, safe)
    appendFileSync(this.path + '.jsonl', encoded + '\n')
    appendFileSync(this.path + '.log', line(safe))
    return safe.value as T
  }

  once<T>(key: string, fn: () => T): T {
    const saved = this.events.get(key)
    return saved ? saved.value as T : this.save(key, fn())
  }

  async step<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const saved = this.events.get(key)
    return saved ? saved.value as T : this.save(key, await fn())
  }
}
