import { setTimeout as sleep } from 'node:timers/promises'
import type { Journal } from './journal.ts'

const delays = [2000, 6000, 15000]
const transient = /\b(?:ENOTFOUND|EAI_AGAIN|ECONNRESET|ETIMEDOUT|fetch failed|timeout|TimeoutError|timed out|could not resolve (?:host|hostname)|connection reset|temporary failure in name resolution|429|5\d\d)\b/i

// Return only the matched signal. Provider bodies and CLI stderr can contain credentials.
export function signal(error: unknown): string | undefined {
  let current = error
  for (let depth = 0; depth < 5 && current; depth++) {
    if (typeof current === 'string') return transient.exec(current)?.[0]
    if (typeof current !== 'object') break
    const e = current as Record<string, unknown>
    for (const value of [e.code, e.status, e.statusCode, e.name, e.stderr, e.message]) {
      const match = transient.exec(String(value))?.[0]
      if (match) return match
    }
    current = e.cause
  }
  return undefined
}

export function backoff(error: unknown, attempt: number, paced = false) {
  if (!signal(error) || attempt >= delays.length) return undefined
  return paced ? 30000 * 2 ** attempt : delays[attempt]
}

export async function retry<T>(call: () => T | Promise<T>, wait: (ms: number) => Promise<void> = sleep): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try { return await call() }
    catch (error) {
      const delay = backoff(error, attempt)
      if (delay === undefined) throw error
      await wait(delay)
    }
  }
}

type EventLog = Pick<Journal, 'events' | 'clock' | 'save'>

export class Connectivity {
  private readonly open = new Map<string, string>()
  private readonly db: EventLog

  constructor(db: EventLog) {
    this.db = db
    for (const { key, value } of db.events.values()) {
      if (!key.startsWith('network_blip/') && !key.startsWith('resumed/')) continue
      const { service } = value as { service: string }
      if (key.startsWith('network_blip/')) this.open.set(service, key)
      else this.open.delete(service)
    }
  }

  failed(service: string, error: unknown) {
    const summary = signal(error)
    if (!summary || this.open.has(service)) return
    const key = 'network_blip/' + this.db.events.size
    this.db.save(key, { event: 'network_blip', service, error: summary, timestamp: new Date(this.db.clock()).toISOString() })
    this.open.set(service, key)
  }

  recovered(service: string) {
    const incident = this.open.get(service)
    if (!incident) return
    this.db.save('resumed/' + incident, {
      event: 'resumed', service, incident, startedAt: this.db.events.get(incident)!.utc,
      recoveredAt: new Date(this.db.clock()).toISOString()
    })
    this.open.delete(service)
  }

  async call<T>(service: string, fn: () => T | Promise<T>, wait: (ms: number) => Promise<void>) {
    try {
      const value = await retry(fn, wait)
      this.recovered(service)
      return value
    } catch (error) {
      this.failed(service, error)
      throw error
    }
  }
}
