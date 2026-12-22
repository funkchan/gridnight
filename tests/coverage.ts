import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { Journal, redact } from '../src/journal.ts'
import { Shift } from '../src/shift.ts'
import { manifest } from '../src/manifest.ts'
import { command, issues, omega, repair, type Task } from '../src/crew.ts'
import { scout } from '../src/scout.ts'
import { correction } from '../src/pins.ts'
import { preflight } from '../src/preflight.ts'

const job = manifest[0]!
function setup(t: TestContext) {
  const root = process.cwd()
  const dir = mkdtempSync(resolve(tmpdir(), 'gridnight-'))
  process.chdir(dir)
  mkdirSync('runs')
  mkdirSync('state')
  const db = new Journal('test')
  t.after(() => {
    db.db.close()
    process.chdir(root)
    rmSync(dir, { recursive: true, force: true })
  })
  return db
}

test('two sweeps, retries, handoffs, verified PR, no replay', async t => {
  const db = setup(t)
  const plan = manifest.slice(0, 5)
  const shift = new Shift(db, plan, { live: true, hours: 1.5 })
  let ms = Date.now()
  db.clock = () => ms
  shift.wait = async delay => { ms += delay }
  shift.readIssues = async () => [{ key: 'test', component: 'funkchan_gridnight:src/scout.ts', message: 'issue', rule: 'typescript' }]
  shift.agent = async role => role + ' reviewed'
  let probes = 0
  shift.probe = async j => {
    probes++
    if (probes === 1) throw new Error('HTTP 503')
    if (probes === 2) throw new Error('timeout')
    if (probes === 4) return [{ kind: 'schema', expected: ['NAME'], observed: ['name', 'GEOID'] }]
    if (probes === 6) return [{ kind: 'crs', expected: 4326, observed: 3857 }]
    if (probes === 7) throw new Error('HTTP 404')
    if (j.id === plan[1]?.id) assert.ok(j.fields.includes('name'))
    return []
  }
  shift.fix = (_, task) => {
    if (task.issue) throw new Error('gate rejected')
    return 'https://github.com/funkchan/gridnight/pull/1'
  }
  const output = await shift.run()
  assert.match(output, /subsequent probe passed/)
  assert.match(output, /timeout/)
  assert.match(output, /HTTP 503/)
  assert.match(output, /gate rejected/)
  assert.equal(probes, 13)
  assert.equal(db.events.get('end')?.value, 2)
  assert.equal(Date.parse(db.events.get('probe/0/37183/2')!.utc) - Date.parse(db.events.get('probe/0/37183/0')!.utc), 90000)
  await shift.run()
  assert.equal(probes, 13)
  assert.throws(() => new Journal('test'), /locked/)
  assert.throws(() => db.save('end', 2))
  await assert.rejects(new Shift(db, plan, { live: false, hours: 0 }).run(), /original mode/)
  assert.match(readFileSync('runs/test.jsonl', 'utf8'), /"et":/)
})

test('fresh generation refreshes only the catalog, with immediate verified receipt', async t => {
  const db = setup(t)
  const now = Date.now() - 1000
  const original = { ...job, catalogTimestamp: new Date(now - 7200000).toISOString() }
  const data = { type: 'FeatureCollection', metadata: { generated: now }, features: [{
    properties: { NAME: job.name, GEOID: job.id },
    geometry: { type: 'Polygon', coordinates: [[[-80, 35], [-81, 36], [-80, 36], [-80, 35]]] }
  }] }
  const shift = new Shift(db, [original], { live: true, hours: 0 })
  shift.wait = async () => {}
  shift.readIssues = async () => []
  shift.agent = async role => role + ' reviewed'
  shift.probe = (j, _, stamp) => scout(j, async () => Response.json(data), stamp)
  shift.fix = (journal, task) => {
    assert.ok(journal.events.has('Repairer/' + job.id))
    assert.equal(task.catalog, new Date(now).toISOString())
    assert.equal(task.pin, undefined)
    const prefix = 'repair/' + job.id + '/'
    journal.save(prefix + 'intent', 'tirion/test-branch')
    journal.save(prefix + 'gate', 'PASS')
    return journal.save(prefix + 'pr', 'https://github.com/funkchan/gridnight/pull/2')
  }
  const output = await shift.run()
  assert.match(output, /tirion\/test-branch.*gate PASS.*pull\/2.*subsequent probe passed/)
  const page = readFileSync('runs/morning-report.html', 'utf8')
  for (const label of ['↗ Back', '1 passed', '1 PRs', '0 repeated finished probes', '2 committed SQLite checkpoints'])
    assert.ok(page.includes(label), label)
  data.metadata.generated = 1
  assert.equal(correction(original, await shift.probe(original)), undefined)
})

test('offline CLI report and strict option parsing', async t => {
  setup(t)
  process.argv.push('--report')
  t.after(() => { process.argv.pop() })
  const { options } = await import('../src/main.ts')
  assert.ok(readFileSync('runs/morning-report.md', 'utf8').includes(manifest.length + ' unchecked'))
  assert.equal(options(['--quick']).live, false)
  assert.equal(options(['--shift-hours', '6']).live, true)
  assert.throws(() => options(['--shift-id', '../bad']))
  assert.throws(() => options(['--shift-hours', 'NaN']))
})

test('GIS envelopes, freshness, range, geometry and safe fixes', async () => {
  const header = Buffer.alloc(127)
  const tile = manifest.at(-1)!
  const range = async () => new Response(header, { status: 206, headers: { 'content-range': 'bytes 0-126/500' } })
  await assert.rejects(scout(tile, range), /header/)
  header.write('PMTiles')
  header[7] = 3
  await assert.rejects(scout(tile, range), /bounds/)
    ;[-81, 35, -80, 36].forEach((v, i) => header.writeInt32LE(v * 1e7, 102 + i * 4))
  header[100] = 5
  await assert.rejects(scout(tile, range), /zoom/)
  header[101] = 12
  const archives = manifest.filter(j => j.protocol === 'PMTiles')
  assert.deepEqual(archives.map(j => j.id), ['zip', 'basemap'])
  for (const archive of archives) {
    assert.deepEqual(await scout(archive, async (url, options) => {
      assert.equal(url, archive.url)
      assert.equal(new Headers(options?.headers).get('range'), 'bytes=0-126')
      return range()
    }), [])
  }
  await assert.rejects(scout(tile, async () => new Response('ignored')), /range/)
  const data = {
    type: 'FeatureCollection', features: [{
      properties: { GEOID: 'wrong', VINTAGE: 1999 },
      geometry: { type: 'Polygon', coordinates: [[[-80, 35], [-81, 36], [-80, 36], [-80, 35]]] }
    }],
    crs: { properties: { name: 'EPSG:3857' } }, metadata: { generated: 1 }
  }
  const findings = await scout(job, async () => Response.json(data))
  assert.deepEqual(findings.map(f => f.kind), ['schema', 'identity', 'crs', 'stale', 'stale'])
  await assert.rejects(scout(job, async () => Response.json({ error: { code: 403 } })))
  await assert.rejects(scout(job, async () => new Response(null, { status: 404 })))
  assert.equal((await scout(job, async () => new Response('bad', { headers: { 'content-type': 'text/html' } })))[0]?.kind, 'content-type')
  const redirect = await scout(job, async () => new Response(null, { status: 301, headers: { location: '/new' } }))
  assert.ok(correction(job, redirect)?.url.includes('/new?'))
  assert.equal(correction(job, [{ ...redirect[0]!, observed: 'https://example.com/' }]), undefined)
  const wrong = { ...manifest[3]!, url: 'https://example.org/?outSR=3857' }
  assert.equal(correction(wrong, [findings[2]!])?.url, 'https://example.org/?outSR=4326')
})

for (const status of ['rejected', 'unknown', 'passed', 'catalog']) test('gate enforces publication order and replay safety ' + status, t => {
  const db = setup(t)
  const fail = status === 'rejected' || status === 'unknown'
  process.env.SONAR_HOST_URL = 'https://sonarqube.us'
  const task: Task = status === 'catalog' ? { id: 'quakes', brief: 'refresh', catalog: new Date().toISOString() }
    : { id: job.id, brief: 'case correction', pin: job }
  const source = task.catalog ? 'docs/catalog-health.json' : 'src/pins.json'
  const calls: string[] = []
  let committed = false
  const runner = (program: string, args: string[]) => {
    const op = program + ' ' + args[0]
    calls.push(op)
    if (program === 'sonar-scanner') {
      assert.ok(args.includes('-Dsonar.host.url=https://sonarqube.us'))
      assert.ok(args.includes('-Dsonar.qualitygate.wait=true'))
      assert.ok(args.includes('-Dsonar.scm.revision=patched'))
      if (status === 'rejected') throw new Error('gate red')
      return status === 'unknown' ? '' : 'QUALITY GATE STATUS: PASSED'
    }
    if (op === 'git rev-parse') return committed ? 'patched' : 'base'
    if (op === 'git branch') return 'tirion/gridnight-' + task.id + '-base-test'
    if (op === 'git commit') committed = true
    if (op === 'git diff') return args.includes('--diff-filter=A') ? 'tests/change.test.ts' : source + '\ntests/change.test.ts'
    if (op === 'git show') return args[1]?.startsWith(':') ? JSON.stringify({ [task.id]: task.catalog ?? job }) : '{}'
    if (op === 'gh pr' && args[1] === 'create') return 'https://github.com/funkchan/gridnight/pull/123'
    return ''
  }
  const act = () => repair(db, task, runner, (_, prompt) => runner('tirion', ['--prompt', prompt]))
  if (fail) assert.throws(act, /BLOCKED/)
  else assert.match(act(), /pull\/123/)
  if (fail) assert.throws(act, /BLOCKED/)
  else assert.match(act(), /pull\/123/)
  assert.equal(calls.filter(c => c.startsWith('sonar-scanner ')).length, 1)
  assert.equal(calls.filter(c => c === 'tirion --prompt').length, 1)
  assert.equal(calls.filter(c => c === 'git push').length, fail ? 0 : 1)
  assert.equal(calls.filter(c => c === 'gh pr').length, fail ? 0 : 2)
})

test('provider, issue reader, CLI credentials and preflight', async () => {
  process.env.OMEGA_MODEL = 'openai:fixture'
  process.env.OPENAI_API_KEY = 'fixture-only'
  process.env.SONAR_TOKEN = 'fixture-only'
  process.env.SONAR_HOST_URL = 'https://sonarcloud.io'
  assert.equal(redact('fixture-only'), '[redacted]')
  assert.equal(command(process.execPath, ['-p', 'typeof process.env.SONAR_TOKEN']), 'undefined')
  assert.throws(() => command('missing-gridnight-command', ['--version']), /failed/)
  const run = async () => omega('Scout', 'ready', { runAgent: async spec => ({ content: spec.name }) })
  assert.equal(await run(), 'Scout')
  const read = () => issues(async () => Response.json({ issues: [{ key: 'x' }] }))
  assert.equal((await read())[0]?.key, 'x')
  await assert.rejects(issues(async () => new Response(null, { status: 401 })))
  const git = (_: string, args: string[]) => args[0] === 'remote' ? 'git@github.com:funkchan/gridnight.git' : ''
  for (const host of ['https://sonarcloud.io', 'https://sonarqube.us']) {
    process.env.SONAR_HOST_URL = host
    let requested = ''
    await preflight(git, run, () => issues(async url => {
      requested = String(url)
      return Response.json({ issues: [] })
    }))
    assert.equal(requested, host + '/api/issues/search?componentKeys=funkchan_gridnight&resolved=false&ps=50')
  }
  process.env.SONAR_HOST_URL = 'https://sonarqube.us.example.org'
  await assert.rejects(issues(async () => assert.fail('unexpected credential disclosure')), /SONAR_HOST_URL/)
  await assert.rejects(preflight(git, run, read), /SONAR_HOST_URL/)
  process.env.SONAR_HOST_URL = 'https://sonarqube.us'
  await assert.rejects(preflight(() => { throw new Error() }, async () => { throw new Error() }, async () => { throw new Error() }), /unavailable/)
})

test('independent worker receipt survives controller restart', async t => {
  setup(t)
  const { worker } = await import('../src/worker.ts')
  const path = 'state/job.db'
  let calls = 0
  const runner = () => { calls++; return 'repair description' }
  assert.equal(worker(path, 'first', runner).body, 'repair description')
  assert.equal(worker(path, 'resume', runner).body, 'repair description')
  assert.equal(calls, 1)
  assert.equal(worker('state/failed.db', 'fail', () => { throw new Error() }).ok, false)
  mkdirSync('state/repair-test')
  worker('state/repair-test.worker.db', 'first', () => 'worktree receipt')
  const script = fileURLToPath(new URL('../src/worker.ts', import.meta.url))
  assert.equal(execFileSync(process.execPath, [script, resolve(path)], {
    cwd: 'state/repair-test', input: 'resume', encoding: 'utf8'
  }), 'worktree receipt')
})

test('six-hour virtual clock never spins or replays a completed sweep', async t => {
  const db = setup(t)
  const shift = new Shift(db, manifest.slice(0, 3), { live: false, hours: 6 })
  const start = Date.now()
  let ms = start
  db.clock = () => ms
  shift.wait = async n => { ms += n }
  shift.probe = async () => []
  await shift.run()
  assert.equal(db.events.get('end')?.value, 6)
  assert.ok(ms - start >= 21600000)
  assert.equal([...db.events.keys()].filter(k => k.startsWith('done/')).length, 18)
})

test('exhausted network calls recover independently in the next sweep', async t => {
  const db = setup(t)
  const shift = new Shift(db, [job], { live: true, hours: 2 })
  let ms = Date.now()
  db.clock = () => ms
  shift.wait = async delay => { ms += delay }
  let probes = 0
  let reads = 0
  shift.readIssues = async () => {
    if (++reads <= 4) throw new Error('Sonar issues HTTP 503')
    return []
  }
  shift.probe = async () => {
    if (++probes <= 4) throw new Error('ENOTFOUND')
    return []
  }
  shift.agent = async role => role
  const output = await shift.run()
  assert.equal(probes, 5)
  assert.equal(reads, 5)
  assert.match(output, /2 network blips/)
  const page = readFileSync('runs/morning-report.html', 'utf8')
  assert.match(page, /network_blip · SonarCloud · 503 .*resumed/)
  assert.match(page, /network_blip · probe\/37183 · ENOTFOUND .*resumed/)
  const resumed = [...db.events.values()].filter(e => e.key.startsWith('resumed/'))
  assert.equal(resumed.length, 2)
  for (const event of resumed) {
    const value = event.value as { startedAt: string; recoveredAt: string }
    assert.ok(value.recoveredAt > value.startedAt)
  }
  await shift.run()
  assert.equal(probes, 5)
})

test('unexpected transient failure at cycle boundary waits until the next interval', async t => {
  const db = setup(t)
  const shift = new Shift(db, [job], { live: false, hours: 2 })
  let ms = Date.now()
  db.clock = () => ms
  shift.wait = async delay => { ms += delay }
  const calls: number[] = []
  shift.sweep = async index => {
    calls.push(ms)
    if (!index) throw new Error('ECONNRESET')
  }
  assert.match(await shift.run(), /cycle · ECONNRESET .*resumed/)
  assert.equal(calls[1]! - calls[0]!, 3600000)
})

test('open outage survives SQLite restart and resolves exactly once', async t => {
  setup(t)
  const first = new Journal('resume')
  const initial = new Shift(first, [job], { live: true, hours: 0 })
  assert.match(initial.snapshot(), /0 network blips/)
  initial.wait = async () => {}
  initial.agent = async () => { throw new Error('Omega timeout') }
  await initial.ask('Scout', 'before', {})
  assert.match(initial.snapshot(), /recovery unconfirmed/)
  first.db.close()
  const second = new Journal('resume')
  t.after(() => second.db.close())
  const next = new Shift(second, [job], { live: true, hours: 0 })
  next.agent = async () => 'ok'
  await next.ask('Scout', 'after', {})
  await next.ask('Scout', 'later', {})
  assert.equal([...second.events.keys()].filter(k => k.startsWith('resumed/')).length, 1)
  assert.match(next.snapshot(), /network_blip · Omega · timeout .*resumed/)
})
