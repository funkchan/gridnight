import type { Entry } from './journal.ts'
import type { Dataset } from './manifest.ts'
import type { Result } from './shift.ts'

function healthy(r: Result) { return !r.error && !r.findings.length }
function summary(r: Result) {
  return r.error || r.findings.map(f => f.kind + ' expected ' + JSON.stringify(f.expected) + ' received ' + JSON.stringify(f.observed)).join(' / ')
}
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
    const probe = results.findLast(r => r.id === id && r.verification)
    const verdict = probe ? (healthy(probe) ? 'subsequent probe passed' : 'probe failed ' + summary(probe)) : 'unverified'
    return '- ' + id + ' · ' + (get('commit') ?? 'no commit') + ' · gate ' + (get('gate') ?? 'not reached') +
      (get('analysis') ? ' · Sonar task ' + get('analysis') : '') + ' · ' + (lookup.get('outcome/' + id) ?? 'in progress') + ' · ' + verdict
  })
}

function audit(events: Entry[]) {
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
  return Math.max(0, sessions.length - 1) + ' restarts · ' + seconds + ' s in latest session · ' + duplicates +
    ' repeated finished probes · ' + interrupted + ' interrupted retries · ' + done.size + ' committed checkpoints'
}

function incidentList(failures: Result[], now: Map<string, Result>) {
  const incidents = new Map<string, number>()
  for (const r of failures) {
    const label = r.id + ' · ' + summary(r) + (healthy(now.get(r.id)!) ? ' · recovered' : ' · human queue')
    incidents.set(label, (incidents.get(label) ?? 0) + 1)
  }
  return [...incidents].map(([label, count]) => '- ' + count + '× ' + label)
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
    (elapsed / 3600).toFixed(3) + ' h elapsed · ' + audit(events),
    '', now.size + ' datasets checked across ' + new Set(checked.map(j => j.publisher)).size + ' publishers · ' + results.length + ' probes · ' + (plan.length - now.size) + ' unchecked',
    '', [...now.values()].filter(healthy).length + '/' + plan.length + ' healthy now · ' + failures.length + ' failed observations, including recovered incidents.',
    '', [...now.values()].filter(r => r.timestamp).length + ' of ' + now.size + ' latest probes supplied a freshness timestamp.',
    '', '## Three moves before the second cup', ...queue.slice(0, 3).map((q, i) => (i + 1) + '. ' + q),
    '', '## Coverage / first observation vs latest', ...table(plan, first, now, 'protocol'),
    '', '## What broke and what came back',
    ...incidentList(failures, now),
    ...warnings.map(e => '- ' + e.key + ' · ' + e.value),
    ...(!failures.length && !warnings.length ? ['No failures recorded so far.'] : []),
    '', '## Tirion / gate receipts', ...(repairs.length ? repairs : ['No repairs attempted.']),
    ...issues.map(i => '- Open at start · ' + i.key + ' ' + i.rule + ' ' + i.component),
    '', '## Publisher health', ...table(plan, first, now, 'publisher'),
    '', 'No timestamp means freshness is unknown. Elapsed time includes downtime. A checkpoint counts once per sweep, dataset and attempt.', ''
  ].join('\n').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

export function html(markdown: string) {
  const safe = markdown.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  const body = safe.split('\n## ').map((part) => {
    const [title, ...lines] = part.split('\n')
    return '<section><h2>' + title?.replace('# ', '') + '</h2><pre>' + lines.filter(l => l !== '~~~').join('\n') + '</pre></section>'
  }).join('')
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>Gridnight · Morning report</title><style>
body{margin:4vw auto;padding:0 4vw;max-width:1120px;background:#0a1722;color:#e1ebf2;font:16px system-ui}
main{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,440px),1fr));gap:18px}
section{padding:20px;background:#122634;border-radius:12px;min-width:0;border-top:3px solid #63dfc0}
section:first-child,section:last-child{grid-column:1/-1}section:first-child h2{font-size:32px}
h2{color:#74efd2;font-size:20px;margin:0}section:nth-child(4) h2{color:#ffbc82}
pre{white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.6}section:nth-child(3) pre,section:last-child pre{white-space:pre;overflow:auto}section:nth-child(4) pre,section:last-child pre{max-height:20rem;overflow:auto}
@media print{main section pre,section:nth-child(4) pre,section:last-child pre{max-height:none}*{color:black!important;background:white!important}}
</style><main>${body}</main></html>`
}
