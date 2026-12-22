import { expect, test } from 'vitest'
import type { Entry } from '../src/journal.ts'
import { Connectivity, retry, signal } from '../src/network.ts'

test('three bounded retries recover a transient outage', async () => {
  const delays: number[] = []
  let calls = 0
  const result = await retry(async () => {
    if (++calls < 4) throw new Error('fetch failed', { cause: { code: 'ENOTFOUND' } })
    return 'online'
  }, async ms => { delays.push(ms) })
  expect(result).toBe('online')
  expect(delays).toEqual([2000, 6000, 15000])
})

test.each(['ENOTFOUND', 'EAI_AGAIN', 'ECONNRESET', 'ETIMEDOUT', 'fetch failed', 'Omega timeout', 'HTTP 429', 'HTTP 503'])(
  'recognizes %s', message => expect(signal(new Error(message))).toBeTruthy()
)

test('distinguishes CLI and nested SDK errors from permanent failures', async () => {
  expect(signal({ stderr: 'ssh: Could not resolve hostname github.com' })).toBeTruthy()
  expect(signal({ cause: { status: 502 } })).toBe('502')
  let attempts = 0
  await expect(retry(() => {
    attempts++
    throw new Error('HTTP 403')
  })).rejects.toThrow('HTTP 403')
  expect(attempts).toBe(1)
})

test('exhausted provider retries resume once on the next successful cycle', async () => {
  const events = new Map<string, Entry>()
  const health = new Connectivity({
    events, clock: Date.now,
    save(key, value) {
      events.set(key, { key, value, utc: new Date().toISOString(), et: '' })
      return value
    }
  })
  let calls = 0
  const cycle = () => health.call('SonarCloud', async () => {
    if (++calls <= 4) throw new Error('HTTP 503')
    return 'healthy'
  }, async () => {})
  await expect(cycle()).rejects.toThrow('503')
  expect(calls).toBe(4)
  await expect(cycle()).resolves.toBe('healthy')
  expect([...events.keys()]).toEqual(['network_blip/0', 'resumed/network_blip/0'])
})
