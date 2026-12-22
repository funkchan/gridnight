import { test, expect } from 'vitest'
import { count, duration, escapeHtml, html, parseCost, plain } from '../src/dashboard.ts'
import type { Entry } from '../src/journal.ts'

const utc = '2026-12-22T04:01:38.856Z'
function entry(key: string, value: unknown): Entry {
  return { key, value, utc, et: '' }
}

test('removes emphasis and the repeated morning report label', () => {
  expect(plain('**Morning Report: **Check the layer** now**')).toBe('Check the layer now')
  expect(plain('**bold** and *italic*')).toBe('bold and italic')
})

test('plural rules and clock formatting', () => {
  expect(count(1, 'handoff')).toBe('1 handoff')
  expect(count(0, 'PR')).toBe('0 PRs')
  expect(count(2, 'handoff')).toBe('2 handoffs')
  expect(duration(21616.539)).toBe('6h 00m 16s')
  expect(duration(21616.539, false)).toBe('6h 00m')
  expect(duration(232.914)).toBe('3m 52s')
  expect(duration(0)).toBe('0s')
})

test('untrusted inputs stay text and the evidence download preserves original data', () => {
  const attack = '</script><img src=x onerror="alert(1)">'
  const events = [
    entry('start', { plan: [{ id: attack, name: attack, publisher: attack, protocol: attack }] }),
    entry('Reporter/digest', '**' + attack + '**'),
    entry('probe/0/a/0', { id: attack, sweep: 0, attempt: 0, error: attack, findings: [] }),
    entry('repair/a/host', 'javascript:alert(1)'),
    entry('repair/a/gate', 'BLOCKED (rejected or scanner unavailable)'),
    entry('outcome/a', 'BLOCKED (rejected or scanner unavailable)'),
    entry('end', 1)
  ]
  const output = html('', events)
  expect(output).not.toContain('**')
  expect(output).not.toContain('handoffs')
  expect(output).not.toContain('<img')
  expect(output).not.toContain('href="javascript:')
  expect(output).toContain(escapeHtml(attack))
  expect(output.match(/rejected or scanner unavailable/g)).toHaveLength(1)
  expect(output).toContain('Shift Complete')
  expect(output).toContain('11:01 PM EST')
  expect(output).not.toMatch(/overflow\s*:\s*hidden|max-height\s*:/)
  expect(output).not.toMatch(/<script[^>]+src=|<link[^>]+stylesheet/)
  const source = output.match(/data:application\/json;base64,([^"]+)/)![1]!
  expect(JSON.parse(Buffer.from(source, 'base64').toString())).toEqual(events.filter(e => e.key !== 'Reporter/digest'))
})

test('optional spend accepts zero and distinguishes missing or invalid values', () => {
  const data = [entry('start', { plan: [] })]
  expect(html('', data, parseCost())).toContain('Not recorded')
  expect(html('', data, parseCost('0'))).toContain('$0.00')
  expect(html('', data, parseCost('1.25'))).toContain('$1.25')
  expect(html('', data)).toContain('Shift Running')
  for (const invalid of ['-1', 'NaN', 'Infinity', '5abc']) expect(() => parseCost(invalid)).toThrow()
})

test('render-report uses the archived ledger read-only and honors CLI cost over environment', async () => {
  const { execFileSync } = await import('node:child_process')
  const { DatabaseSync } = await import('node:sqlite')
  const { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { resolve } = await import('node:path')
  const cwd = mkdtempSync(resolve(tmpdir(), 'gridnight-render-'))
  const dir = resolve(cwd, 'runs')
  const file = resolve(dir, 'overnight.db')
  try {
    mkdirSync(dir)
    const db = new DatabaseSync(file)
    db.exec('CREATE TABLE ledger(entry TEXT)')
    for (const record of [entry('start', { plan: [] }), entry('end', 1)]) {
      db.prepare('INSERT INTO ledger VALUES (?)').run(JSON.stringify(record))
    }
    db.close()
    const original = readFileSync(file)
    const run = (...args: string[]) => {
      execFileSync(process.execPath, [resolve('src/render-report.ts'), ...args], {
        cwd, env: { ...process.env, GRIDNIGHT_API_COST_USD: '1.20' }
      })
      return readFileSync(resolve(dir, 'morning-report.html'), 'utf8')
    }
    expect(run()).toContain('$1.20')
    const latest = run('--api-cost-usd', '2.30')
    expect(latest).toContain('$2.30')
    expect(latest).toContain('</time> → <time')
    expect(readFileSync(resolve(dir, 'morning-report-2026-12-21-2301.html'), 'utf8')).toBe(latest)
    expect(readFileSync(file)).toEqual(original)
    expect(readdirSync(dir).sort()).toEqual(['morning-report-2026-12-21-2301.html', 'morning-report.html', 'overnight.db'])
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
})
