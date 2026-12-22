import { existsSync, readFileSync } from 'node:fs'
import { publish, type Entry } from './journal.ts'
import type { Dataset } from './manifest.ts'
import type { Result } from './shift.ts'

import { audit, healthy, summary } from './report-data.ts'

function table(plan: Dataset[], first: Map<string, Result>, now: Map<string, Result>, field: 'publisher' | 'protocol') {
  const labels = [...new Set(plan.map(j => j[field]))].sort((a, b) => a.localeCompare(b, 'en'))
  return ['~~~', field.padEnd(28) + ' Start   Now   Delta', ...labels.map(label => {
    const group = plan.filter(j => j[field] === label)
    const count = (map: Map<string, Result>) => group.filter(j => map.has(j.id) && healthy(map.get(j.id)!)).length
    const a = count(first), b = count(now)
    const fraction = (v: number) => (v + '/' + group.length).padStart(6)
    return label.padEnd(28) + fraction(a) + fraction(b) + String(b - a).padStart(7)
  }), '~~~']
}

function receipts(events: Entry[], results: Result[]) {
  const lookup = new Map(events.map(e => [e.key, e.value]))
  const ids = new Set(events.filter(e => /^(repair|outcome)\//.test(e.key)).map(e => e.key.split('/')[1]!))
  return [...ids].map(id => {
    const get = (part: string) => lookup.get('repair/' + id + '/' + part)
    const probe = results.find(r => r.id === id && r.verification)
    const verdict = probe ? (healthy(probe) ? 'subsequent probe passed' : 'probe failed ' + summary(probe)) : 'unverified'
    return '- ' + id + ' · ' + (get('intent') ?? 'no branch') + ' · ' + (get('commit') ?? 'no commit') +
      ' · ' + (get('host') ?? 'SonarQube') + ' gate ' + (get('gate') ?? 'not reached') +
      (get('analysis') ? ' · Sonar task ' + get('analysis') : '') + ' · ' + (get('pr') ?? lookup.get('outcome/' + id) ?? 'in progress') +
      ' · ' + (id.startsWith('sonar-') ? 'source issue; no dataset probe' : 'live re-probe: ' + verdict)
  })
}

function incidentList(failures: Result[], now: Map<string, Result>) {
  const incidents = new Map<string, number>()
  for (const r of failures) {
    const label = r.id + ' · ' + summary(r) + (healthy(now.get(r.id)!) ? ' · recovered' : ' · human queue')
    incidents.set(label, (incidents.get(label) ?? 0) + 1)
  }
  return [...incidents].map(([label, count]) => '- ' + count + '× ' + label)
}

function connectivity(events: Entry[]) {
  const blips = events.filter(e => e.key.startsWith('network_blip/'))
  const recovered = new Map(events.filter(e => e.key.startsWith('resumed/')).map(e => [e.key.slice(8), e.utc]))
  return [blips.length + (blips.length === 1 ? ' network blip' : ' network blips'), ...blips.map(e => {
    const { service, error } = e.value as { service: string; error: string }
    const end = recovered.get(e.key)
    return '- network_blip · ' + service + ' · ' + error + ' · ' + e.utc +
      (end ? ' → resumed ' + end : ' → recovery unconfirmed')
  })]
}

export function report(events: Entry[], plan: Dataset[]) {
  const find = (key: string) => events.find(e => e.key === key)
  const start = find('start'), end = find('end'), last = end ?? events.at(-1)
  const results = events.filter(e => e.key.startsWith('probe/')).map(e => e.value as Result)
  const first = new Map<string, Result>(), now = new Map<string, Result>()
  for (const r of results) {
    if (!first.has(r.id)) first.set(r.id, r)
    now.set(r.id, r)
  }
  const checked = plan.filter(j => now.has(j.id))
  const failures = results.filter(r => !healthy(r))
  const actions = [...now.values()].filter(r => !healthy(r)).sort((a, b) =>
    Number(!!b.error) - Number(!!a.error) || failures.filter(f => f.id === b.id).length - failures.filter(f => f.id === a.id).length)
  const queue = actions.map(r => {
    const job = plan.find(j => j.id === r.id)
    const next = r.error ? 'Recheck HTTP status and provider uptime' : 'Compare the layer contract with the latest response'
    return next + ' for ' + job?.publisher + ' / ' + job?.name + ' — ' + summary(r).slice(0, 160)
  })
  const repairs = receipts(events, results)
  queue.push(...repairs.map(s => 'Review ' + s.slice(2)))
  const warnings = events.filter(e => e.key === 'issues-error' || String(e.value).startsWith('Omega '))
  queue.push(...warnings.map(e => 'Restore ' + e.key + ' — ' + e.value))
  queue.push('Review missing freshness metadata before certifying currency.', 'Compare the next sweep with this baseline.', 'Archive the log and gate receipts.')
  const elapsed = start && last ? (Date.parse(last.utc) - Date.parse(start.utc)) / 1000 : 0
  const time = (e?: Entry) => e ? e.et + ' / ' + e.utc : 'pending'
  const config = start?.value as { live: boolean } | undefined
  const issues = (find('issues')?.value ?? []) as { key: string; rule: string; component: string }[]
  return [
    '# Gridnight / Morning report', '',
    (config?.live ? 'LIVE' : 'DRY RUN') + ' · ' + (end ? 'Closed' : 'In progress') + ' · ' + (find('Reporter/digest')?.value ?? 'Coffee is ready. Check the red flags first.'),
    '', 'Start ' + time(start), '', 'Last event ' + time(last), '',
    (elapsed / 3600).toFixed(3) + ' h elapsed · ' + audit(events).text,
    '', now.size + ' datasets checked across ' + new Set(checked.map(j => j.publisher)).size + ' publishers · ' + results.length + ' probes · ' + (plan.length - now.size) + ' unchecked',
    '', [...now.values()].filter(healthy).length + '/' + plan.length + ' healthy now · ' + failures.length + ' failed observations, including recovered incidents.',
    '', [...now.values()].filter(r => r.timestamp).length + ' of ' + now.size + ' latest probes supplied a freshness timestamp.',
    '', '## Three moves before the second cup', ...queue.slice(0, 3).map((q, i) => (i + 1) + '. ' + q),
    '', '## Overnight connectivity', ...connectivity(events),
    '', '## Coverage / first observation vs latest', ...table(plan, first, now, 'protocol'),
    '', '## What broke and what came back',
    ...incidentList(failures, now),
    ...warnings.map(e => '- ' + e.key + ' · ' + e.value),
    ...(!failures.length && !warnings.length && !events.some(e => e.key.startsWith('network_blip/')) ? ['No failures recorded so far.'] : []),
    '', '## Tirion / gate receipts', ...(repairs.length ? repairs : ['No repairs attempted.']),
    ...issues.map(i => '- Open at start · ' + i.key + ' ' + i.rule + ' ' + i.component),
    '', '## Publisher health', ...table(plan, first, now, 'publisher'),
    '', 'No timestamp means freshness is unknown. Elapsed time includes downtime. A checkpoint counts once per sweep, dataset and attempt.', ''
  ].join('\n').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

export { html, parseCost } from './dashboard.ts'

const archiveClock = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/New_York', hourCycle: 'h23',
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit'
})

export function writeReport(page: string, events: Entry[]) {
  const start = events.find(e => e.key === 'start')
  if (start) {
    const date = new Date(start.utc)
    const parts = Object.fromEntries(archiveClock.formatToParts(date).map(p => [p.type, p.value]))
    const stem = `runs/morning-report-${parts.year}-${parts.month}-${parts.day}-${parts.hour}${parts.minute}`
    let archive = stem + '.html'
    // Distinguish different starts within a minute, including the fall DST transition.
    if (existsSync(archive) && readFileSync(archive, 'utf8').match(/<time title="([^"]+)"/)?.[1] !== start.utc) {
      archive = stem + '-' + date.getTime() + '.html'
    }
    publish(archive, page)
  }
  publish('runs/morning-report.html', page)
}
