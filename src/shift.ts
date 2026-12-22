import { setTimeout as sleep } from 'node:timers/promises'
import { Journal, publish } from './journal.ts'
import { issues, omega, repair, type Agent, type Role, type Task } from './crew.ts'
import type { Dataset } from './manifest.ts'
import { scout, type Finding } from './scout.ts'
import { correction } from './pins.ts'
import { report, html } from './report.ts'

export interface Options { live: boolean; hours: number }
export interface Result { id: string; sweep: number; attempt: number; findings: Finding[]; error: string; verification: boolean; timestamp?: string }
export function problem(error: unknown) {
  if (error instanceof SyntaxError) return 'Invalid JSON'
  return error instanceof Error ? error.message.slice(0, 200) : 'Unknown failure'
}

export class Shift {
  db: Journal
  plan: Dataset[]
  options: Options
  agent: Agent = omega
  probe = scout
  fix = repair
  readIssues = issues
  wait = async (ms: number) => sleep(ms)
  runNumber = 0

  constructor(db: Journal, plan: Dataset[], options: Options) {
    this.db = db
    this.plan = plan
    this.options = options
  }

  snapshot() {
    const events = [...this.db.events.values()]
    const original = this.db.events.get('start')?.value as { plan: Dataset[] } | undefined
    const body = report(events, original?.plan ?? this.plan)
    publish('runs/morning-report.md', body)
    publish('runs/morning-report.html', html(body, events))
    return body
  }

  async ask(role: Role, key: string, data: unknown) {
    return this.db.step(role + '/' + key, async () => {
      try { return await this.agent(role, JSON.stringify(data)) }
      catch { return 'Omega ' + role + ' unavailable — human review required' }
    })
  }

  async handoff(task: Task) {
    const key = 'outcome/' + task.id
    if (this.db.events.has(key)) return
    const brief = await this.ask('Repairer', task.id, task)
    if (brief.startsWith('Omega ')) return this.db.save(key, brief)
    try { this.db.save(key, this.fix(this.db, { ...task, brief })) }
    catch (error) { this.db.save(key, problem(error)) }
  }

  async triage(job: Dataset, result: Result, key: string) {
    if (!this.options.live || result.verification) return
    const note = await this.ask('Scout', key, { publisher: job.publisher, dataset: job.name, result })
    if (!result.error && !result.findings.length) return
    const diagnosis = await this.ask('Diagnoser', key, { result, note })
    const pin = correction(job, result.findings)
    if (!pin || diagnosis.startsWith('Omega ') || note.startsWith('Omega ')) return
    this.db.once('candidate/' + job.id, () => pin)
    const patch = pin.catalogTimestamp && pin.catalogTimestamp !== job.catalogTimestamp
      ? { catalog: pin.catalogTimestamp } : { pin }
    await this.handoff({ id: job.id, brief: diagnosis, ...patch })
  }

  async check(job: Dataset, sweep: number, attempt: number) {
    const key = [sweep, job.id, attempt].join('/')
    const saved = this.db.events.get('done/' + key)
    if (saved) return saved.value as Result
    const result: Result = await this.db.step('probe/' + key, async () => {
      const candidate = this.db.events.get('candidate/' + job.id)?.value as Dataset | undefined
      const verification = !!candidate && String(this.db.events.get('outcome/' + job.id)?.value).startsWith('https://github.com/')
      this.db.save('probing/' + key + '/' + this.runNumber, job.id)
      const base = { id: job.id, sweep, attempt, verification }
      try {
        let timestamp = ''
        const findings = await this.probe(verification ? candidate : job, fetch, value => { timestamp = value })
        return { ...base, findings, error: '', timestamp }
      } catch (error) { return { ...base, findings: [], error: problem(error) } }
    })
    await this.triage(job, result, key)
    const outcome = this.db.events.get('outcome/' + job.id)?.value
    if (!result.verification && String(outcome).startsWith('https://github.com/')) {
      await this.wait(2000)
      await this.check(job, sweep, 3)
    }
    this.db.save('done/' + key, result)
    return result
  }

  async sweep(index: number, start: number, period: number) {
    const spacing = period / Math.max(1, this.plan.length - 1)
    const queue = this.plan.map((job, i) => ({ job, due: start + i * spacing, attempt: 0 }))
    let last = Date.parse(this.db.events.get('sweep/' + (index - 1))?.utc ?? '') || 0
    while (queue.length) {
      queue.sort((a, b) => a.due - b.due)
      const { job, due, attempt } = queue.shift()!
      const key = [index, job.id, attempt].join('/')
      const done = this.db.events.has('done/' + key)
      if (!done) await this.wait(Math.max(0, Math.max(due, last + 2000) - this.db.clock()))
      const result = await this.check(job, index, attempt)
      const stamp = Date.parse(this.db.events.get('done/' + key)!.utc)
      last = Math.max(last, stamp)
      if (period && attempt < 2 && /timeout|timed out|fetch failed|HTTP (429|5\d\d)/i.test(result.error))
        queue.push({ job, due: stamp + 30000 * 2 ** attempt, attempt: attempt + 1 })
    }
    this.db.once('sweep/' + index, () => true)
    this.snapshot()
  }

  async sonar() {
    if (this.db.events.has('issues-error')) return
    const open = await this.db.step('issues', async () => {
      try { return await this.readIssues() }
      catch (error) { this.db.save('issues-error', problem(error)); return [] }
    })
    const issue = open.find(i => /^funkchan_gridnight:src\/[\w-]+\.ts$/.test(i.component))
    if (!issue) return
    const id = 'sonar-' + issue.key.replaceAll(/[^a-zA-Z0-9_-]/g, '')
    const brief = await this.ask('Diagnoser', id, issue)
    if (!brief.startsWith('Omega ')) await this.handoff({ id, brief, issue })
  }

  async run() {
    const config = { ...this.options, plan: this.plan }
    const original = this.db.once('start', () => config)
    if (JSON.stringify(original) !== JSON.stringify(config)) throw new Error('Resume with original mode and plan')
    if (this.db.events.has('end')) return this.snapshot()
    this.runNumber = [...this.db.events.keys()].filter(k => k.startsWith('session/')).length + 1
    this.db.save('session/' + this.runNumber, process.pid)
    const start = Date.parse(this.db.events.get('start')!.utc)
    const duration = this.options.hours * 3600000
    const period = duration / Math.max(1, Math.ceil(this.options.hours))
    if (this.options.live) await this.sonar()
    let index = 0
    do {
      const scheduled = this.db.once('schedule/' + index, () => this.db.clock())
      if (!this.db.events.has('sweep/' + index)) await this.sweep(index, scheduled, period)
      index++
    } while (this.db.events.has('schedule/' + index) || this.db.clock() < start + duration && index < Math.ceil(this.options.hours))
    if (duration && this.db.clock() < start + duration) await this.wait(start + duration - this.db.clock())
    if (this.options.live) await this.ask('Reporter', 'digest', this.snapshot().slice(0, 6000))
    this.db.save('end', index)
    return this.snapshot()
  }
}
