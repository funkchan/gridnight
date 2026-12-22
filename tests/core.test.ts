import { expect, test, vi, afterEach } from 'vitest'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { manifest } from '../src/manifest.ts'
import { scout, differ } from '../src/scout.ts'
import { correction } from '../src/pins.ts'
import { omega } from '../src/crew.ts'
import { html, report } from '../src/report.ts'
import { Journal } from '../src/journal.ts'

const job = manifest[0]!
const feature = {
  properties: { GEOID: job.id, NAME: job.name }, geometry: {
    type: 'Polygon', coordinates: [[[-80, 35], [-81, 36], [-80, 36], [-80, 35]]]
  }
}
const data = { type: 'FeatureCollection', features: [feature] }
afterEach(() => { vi.unstubAllEnvs() })

test.each(['probe', 'diagnose', 'repair'])('SIGKILL during %s rolls back torn writes', stage => {
  const cwd = mkdtempSync(resolve(tmpdir(), 'gridnight-'))
  const run = (...args: string[]) => spawnSync(process.execPath, [resolve('tests/crash.ts'), ...args], { cwd })
  try {
    expect(run(stage).signal).toBe('SIGKILL')
    expect(run().status).toBe(0)
    expect(run().status).toBe(0)
    const db = new DatabaseSync(resolve(cwd, 'state/test.db'))
    const keys = db.prepare('SELECT id FROM ledger ORDER BY rowid').all().map(r => String(r.id))
    const count = (prefix: string) => keys.filter(k => k.startsWith(prefix)).length
    expect(count('probing/')).toBe(stage === 'probe' ? 5 : 4)
    expect(count('probe/')).toBe(4)
    expect(count('done/')).toBe(4)
    expect(count('session/')).toBe(2)
    expect(count('Diagnoser/')).toBe(1)
    expect(count('repair/test/commit')).toBe(1)
    expect(keys.filter(k => k.startsWith('done/')).map(k => k.split('/')[2])).toEqual(manifest.slice(0, 4).map(j => j.id))
    db.close()
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
})
test('checks HTTPS, MIME, redirect, HTTP errors and GeoJSON', async () => {
  const mock = (status: number, mime = 'application/geo+json') => async () => new Response(JSON.stringify(data), { status, headers: { 'content-type': mime } })
  expect(await scout(job, mock(200))).toEqual([])
  expect(await scout(job, mock(200, 'application/vnd.geo+json; charset=utf-8'))).toEqual([])
  expect(await scout(job, mock(301))).toMatchObject([{ kind: 'redirect' }])
  expect(await scout(job, mock(200, 'text/html'))).toMatchObject([{ kind: 'content-type' }])
  await expect(scout(job, mock(429))).rejects.toThrow('429')
  await expect(scout({ ...job, url: 'http://example.org' })).rejects.toThrow('HTTPS')
})
test.each([['hi-geodata', 'tmk'], ['us-fema', 'name']] as const)('matches lowercase fields for %s', (id, key) => {
  const layer = manifest.find(j => j.id === id)!
  expect(differ(layer, { ...data, features: [{ ...feature, properties: { [key]: 'sample' } }] })).toEqual([])
  expect(differ(layer, { ...data, features: [{ ...feature, properties: {} }] })).toMatchObject([{ kind: 'schema', expected: [key] }])
})
test('distinguishes bad geometry, schema, CRS, stale and wrong county', () => {
  expect(() => differ(job, { type: 'error' })).toThrow()
  const bad = { properties: { GEOID: 'other', VINTAGE: 1999 }, geometry: { type: 'Polygon', coordinates: [[]] } }
  expect(differ(job, { ...data, features: [bad], crs: { properties: { name: 'EPSG:3857' } } }).map(d => d.kind))
    .toEqual(['schema', 'identity', 'crs', 'stale', 'geometry'])
  expect(differ(job, { ...data, features: [{ ...feature, geometry: { type: 'MultiPolygon', coordinates: [feature.geometry.coordinates] } }] })).toEqual([])
})
test('Cairt imports are distinct public layers with polygon contracts', () => {
  expect(new Set(manifest.map(j => j.id)).size).toBe(manifest.length)
  const layers = manifest.filter(j => j.protocol === 'ArcGIS')
  expect(new Set(layers.map(j => j.url.split('?')[0]?.toLowerCase())).size).toBe(layers.length)
  const added = layers.slice(layers.findIndex(j => j.id === 'nc-onemap'))
  expect(added).toHaveLength(18)
  for (const j of added) {
    const url = new URL(j.url)
    expect(url.origin).toMatch(/^https:\/\/(?:[\w.-]+\.gov|services[1-3]?\.arcgis\.com)$/)
    expect(url.username + url.password).toBe('')
    const extra = j.id === 'cook-il' ? ['geometry', 'geometryType', 'inSR'] : []
    expect([...url.searchParams.keys()]).toEqual(['where', 'outFields', 'outSR', 'f', 'returnGeometry', 'resultRecordCount', ...extra])
    expect(j.region).toMatch(/^[A-Z]{2}$/)
    expect(j.fields[0]).toBeTruthy()
    expect(j.expectedGeometryType).toBe('Polygon')
  }
})

test('only valid GeoJSON can earn a scoped MIME correction', async () => {
  const response = async () => new Response(JSON.stringify(data), { headers: { 'content-type': 'application/octet-stream' } })
  const fixed = correction(job, await scout(job, response))!
  expect(fixed.contentType).toBe('application/octet-stream')
  expect(await scout(fixed, response)).toEqual([])
  expect(correction(job, [{ kind: 'content-type', expected: 'GeoJSON', observed: 'text/html' }])).toBeUndefined()
  await expect(scout(job, async () => new Response('bad', { headers: { 'content-type': 'text/json' } }))).rejects.toThrow()
})

test('live providers cannot silently echo', async () => {
  vi.stubEnv('OMEGA_MODEL', 'echo')
  await expect(omega('Scout', '{}')).rejects.toThrow()
})
test.each(['../escape', 'file:db?mode=memory', 'gridnight', 'a'.repeat(65)])('rejects unsafe journal id %s', id => {
  expect(() => new Journal(id)).toThrow('Invalid shift id')
})
test('sorts publisher labels alphabetically across case', () => {
  const output = report([], [{ ...job, publisher: 'Zulu' }, { ...job, publisher: 'alpha' }])
  expect(output).toMatch(/alpha[\s\S]*Zulu/)
})
test('timeline uses real drops, recovery, blocked gate and replay counts', () => {
  const entries = [
    ['session/1', 1], ['session/2', 2], ['done/0/sample/0', {}], ['probing/0/sample/0/2', 'sample'],
    ['probe/0/sample/0', { id: 'sample', sweep: 0, error: 'HTTP 500', findings: [] }],
    ['probe/1/sample/0', { id: 'sample', sweep: 1, error: '', findings: [] }],
    ['repair/sample/gate', 'BLOCKED']
  ] as const
  const page = html('Shift', entries.map(([key, value]) => ({ key, value, et: '', utc: new Date().toISOString() })))
  expect(page).toMatch(/Sweep 1.*Sweep 2/)
  expect(page).toMatch(/Flagged.*↗ Back/)
  expect(page).toContain('BLOCKED')
  expect(page).toContain('1 repeated finished probe ·')
  expect(page).not.toContain('0 repeated finished probes')
  expect(html('Empty')).toContain('NOT RUN')
})

test('unique endpoints and escaped report', () => {
  expect(new Set(manifest.map(j => j.publisher)).size).toBeGreaterThanOrEqual(50)
  expect(new Set(manifest.map(j => j.url)).size).toBe(manifest.length)
  expect(html('<script>alert(1)</script>')).not.toContain('<script>')
})
