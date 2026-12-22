import { readFileSync } from 'node:fs'
import { audit, healthy, summary } from './report-data.ts'
import type { Entry } from './journal.ts'
import type { Result } from './shift.ts'

const asset = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')
const brand = asset('../assets/brand/lockup-header-dark.svg')
const icon = Buffer.from(asset('../assets/brand/favicon.svg')).toString('base64')
const css = asset('./dashboard.css')
const script = asset('./dashboard.js')
const plurals = new Intl.PluralRules('en-US')
export function count(n: number, label: string, multiple = label + 's') {
  return n + ' ' + (plurals.select(n) === 'one' ? label : multiple)
}
export function plain(text: string) {
  return text.replaceAll('*', '').replaceAll('`', '').replace(/^#+\s*/, '').replace(/^Morning Report:\s*/i, '').trim()
}
export function escapeHtml(value: unknown) {
  return String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&#39;').replaceAll('*', '&#42;')
}
const esc = escapeHtml
export function parseCost(input?: string) {
  if (input === undefined || !input.trim()) return undefined
  if (!/^\d+(?:\.\d+)?$/.test(input.trim()) || !Number.isFinite(Number(input))) throw new Error('Invalid API cost in USD')
  return Number(input)
}
export function duration(seconds: number, exact = true) {
  const total = Math.max(0, Math.floor(seconds))
  const h = Math.floor(total / 3600)
  const m = Math.floor(total / 60) % 60
  const s = total % 60
  const pad = (n: number) => String(n).padStart(2, '0')
  if (!h && !m) return s + 's'
  const minutes = h ? h + 'h ' + pad(m) + 'm' : m + 'm'
  return exact && s ? minutes + ' ' + pad(s) + 's' : minutes
}
const eastern = 'America/New_York'
const clock = new Intl.DateTimeFormat('en-US', { timeZone: eastern, hour: 'numeric', minute: '2-digit', timeZoneName: 'short' })
const date = new Intl.DateTimeFormat('en-US', { timeZone: eastern, month: 'short', day: 'numeric' })
function time(utc?: string, full = false) {
  if (!utc || !Number.isFinite(Date.parse(utc))) return 'Not recorded'
  const d = new Date(utc)
  return '<time title="' + esc(utc) + '">' + (full ? date.format(d) + ', ' : '') + clock.format(d) + '</time>'
}
const delta = (n: number) => (n > 0 ? '+' : '') + n
const badge = (text: string, color = '') => '<span class="chip ' + color + '">' + esc(text) + '</span>'
const status = (up: boolean) => up ? badge('↗ Recovered', 'good') : badge('Human Queue', 'amber')
const friendly = (reason: string) => reason === 'fetch failed' ? 'Fetch Failed' : reason

interface Endpoint { id: string; name: string; publisher: string; protocol: string }
function model(events: Entry[]) {
  const records = new Map(events.map(e => [e.key, e]))
  const start = records.get('start')
  const config = start?.value as { plan?: Endpoint[]; live?: boolean } | undefined
  const end = records.get('end')
  const last = end ?? events.at(-1)
  const elapsed = start && last ? (Date.parse(last.utc) - Date.parse(start.utc)) / 1000 : 0
  const probes = events.filter(e => e.key.startsWith('probe/')).map(e => ({ ...e.value as Result, utc: e.utc }))
  const jobs = new Map<string, Endpoint>()
  for (const j of config?.plan ?? []) jobs.set(j.id, j)
  for (const { id } of probes) if (!jobs.has(id)) jobs.set(id, { id, name: id, publisher: 'Unknown', protocol: 'Unknown' })
  const rows = [...jobs.values()].map((job, index) => {
    const history = probes.filter(p => p.id === job.id)
    const failures = history.filter(p => !healthy(p))
    const latest = history.at(-1)
    const up = !!latest && healthy(latest)
    return { ...job, index, history, latest, failures, up, first: !!history[0] && healthy(history[0]), recovered: up && failures.length > 0 }
  })
  const queue = rows.filter(r => r.latest && !r.up).sort((a, b) => b.failures.length - a.failures.length)
  const checked = rows.filter(r => r.latest)
  const blips = events.filter(e => e.key.startsWith('network_blip/')).map(e => ({
    ...e.value as { service: string; error: string }, utc: e.utc, resumed: records.get('resumed/' + e.key)?.utc
  }))
  const sweeps = [...new Set(probes.map(p => p.sweep))].sort((a, b) => a - b).map(n => {
    const group = probes.filter(p => p.sweep === n)
    const latest = new Map(group.map(r => [r.id, r]))
    const ok = [...latest.values()].filter(healthy).length
    return { n, utc: records.get('schedule/' + n)?.utc ?? group[0]!.utc, ok, total: latest.size }
  })
  const repairs = [...new Set(events.filter(e => /^(repair|outcome|task)\//.test(e.key)).map(e => e.key.split('/')[1]!))]
  const gates = events.filter(e => e.key.startsWith('repair/') && e.key.endsWith('/gate'))
  const passed = gates.filter(e => e.value === 'PASS').length
  const blocked = gates.length - passed
  const prs = events.filter(e => e.key.startsWith('repair/') && e.key.endsWith('/pr')).length
  const gate = blocked ? 'BLOCKED' : passed ? 'PASS' : 'NOT RUN'
  return {
    events, records, start, end, last, elapsed, rows, probes, queue, checked, blips, sweeps, repairs, passed, blocked, prs, gate,
    live: config?.live, proof: audit(events), good: rows.filter(r => r.up).length, recovered: rows.filter(r => r.recovered).length
  }
}
type Model = ReturnType<typeof model>
type Row = Model['rows'][number]

function masthead(m: Model, cost?: number) {
  const { rows, checked, good, queue, proof, elapsed } = m
  const change = good - rows.filter(r => r.first).length
  const headline = plain(String(m.records.get('Reporter/digest')?.value ?? '')) || 'Your overnight GIS checks'
  const metrics = (detail: string) => detail.split(' · ').map(pair => '<span class="metric">' + pair + '</span>').join(' · ')
  const kpi = (name: string, value: string, detail: string, tone = '') =>
    `<article><small>${name}</small><strong class="${tone}">${value}</strong><div>${metrics(detail)}</div></article>`
  const costDetail = cost === undefined ? 'No total supplied' : 'OpenAI total' + (elapsed ? ' · $' + (cost * 3600 / elapsed).toFixed(3) + '/hr' : '')
  const failures = m.probes.filter(p => !healthy(p)).length
  const percentage = rows.length ? (100 * good / rows.length).toFixed(1) + '%' : '—'
  return `<header><div class="bar"><div class="logo">${brand}</div><small>Morning Report</small>
    ${badge(m.end ? '● Shift Complete' : '● Shift Running', m.end ? 'good' : 'teal')}
    <button id="print">Print / Save PDF</button></div>
    <div class="window">${m.live === false ? 'DRY RUN · ' : ''}${time(m.start?.utc, true)} → ${time(m.last?.utc, true)}</div>
    <h1>${esc(headline)}</h1>
    <p>${good} of ${rows.length} datasets passed their latest check, ${m.recovered} recovered after a failure and ${queue.length} need review.</p></header>
    <div class="kpis">
    ${kpi('Healthy now', good + ' / ' + rows.length, percentage + ' ' + badge(delta(change) + ' vs start', change < 0 ? 'bad' : 'good'), 'mint')}
    ${kpi('Shift runtime', duration(elapsed, false), count(proof.restarts, 'restart') + ' · ' + count(proof.checkpoints, 'checkpoint'))}
    ${kpi('Coverage', count(m.probes.length, 'probe'), count(checked.length, 'dataset') + ' · ' + count(new Set(checked.map(r => r.publisher)).size, 'publisher') + ' · ' + (rows.length - checked.length) + ' unchecked')}
    ${kpi('Overnight incidents', queue.length + ' in queue', failures + ' failed obs · ' + count(m.blips.length, 'blip') + ' · ' + m.recovered + ' recovered')}
    ${kpi('Quality gate', m.gate, 'SonarQube · ' + count(m.repairs.length, 'handoff') + ' · ' + count(m.prs, 'PR'), m.blocked ? 'coral' : '')}
    ${kpi('API cost', cost === undefined ? 'Not recorded' : '$' + cost.toFixed(2), costDetail)}</div>`
}

function actions(m: Model) {
  return `<section class="actions"><small>Priority queue</small><h2>Three Moves Before the Second Cup</h2>${m.queue.slice(0, 3).map((r, i) => {
    const reason = summary(r.latest!)
    const n = r.failures.filter(p => summary(p) === reason).length
    let advice = 'Compare the returned fields and coordinates with the source contract.'
    if (r.latest?.error) advice = 'Retest the service from a second network and check the publisher’s status page.'
    if (reason === 'HTTP 523') advice = 'Check the origin address with the publisher. Its edge server couldn’t reach the source.'
    return `<div class="action"><b class="num">0${i + 1}</b><div><h3>${esc(r.publisher)} / ${esc(r.name)}</h3>
      ${badge(friendly(reason) + ' · ' + n + '×', 'bad')} ${status(false)}</div><p>${advice}</p>
      <a class="inspect" href="#endpoint-${r.index}">Inspect ↗</a></div>`
  }).join('') || '<p>No unresolved endpoint failures recorded.</p>'}</section>`
}

function filters(labels: string[], search = '', active = 0) {
  return `<div class="tools">${labels.map((label, i) => `<button data-filter="${i}" aria-pressed="${i === active}">${esc(label)}</button>`).join('')}
    ${search ? '<input type="search" placeholder="Search ' + search + '" aria-label="Search ' + search + '">' : ''}</div>`
}

function detail(r: Row) {
  const freq = new Map<string, number>()
  for (const p of r.failures) freq.set(summary(p), (freq.get(summary(p)) ?? 0) + 1)
  return `<h3>${esc(r.publisher)} / ${esc(r.name)}</h3><p>${count(r.failures.length, 'failure')} · Latest freshness timestamp: ${time(r.latest?.timestamp, true)}</p>
    ${[...freq].map(([cause, n]) => '<p>' + n + '× ' + esc(cause) + '</p>').join('')}
    <details><summary>Probe history (${r.history.length})</summary>${r.history.map(p =>
    `<p>${time(p.utc, true)} · Sweep ${Number(p.sweep) + 1}, attempt ${Number(p.attempt ?? 0) + 1} · ${esc(summary(p) || 'OK')}${p.verification ? ' · verification' : ''} · Freshness: ${time(p.timestamp, true)}</p>`).join('')}</details>`
}

function matrix(m: Model) {
  const spark = m.sweeps.map(({ ok, total, n }) => `<i title="Sweep ${Number(n) + 1}: ${ok}/${total}" style="--value:${ok / total * 100}%"></i>`).join('')
  const headings = m.sweeps.map(s => `<th scope="col">Sweep ${Number(s.n) + 1}<br>${time(s.utc)}<br><b>${s.ok}/${s.total}</b></th>`).join('')
  const body = m.rows.map(r => {
    let down = false, back = false
    const cells = m.sweeps.map(s => {
      const group = r.history.filter(p => p.sweep === s.n)
      const latest = group.at(-1)
      if (!latest) return '<td>—</td>'
      const recovered = healthy(latest) && (down || group.some(p => !healthy(p)))
      down = !healthy(latest)
      back ||= recovered
      return '<td>' + (down ? badge('✕ Flagged', 'bad') : badge(recovered ? '↗ Back' : '✓ OK', 'good')) + '</td>'
    }).join('')
    const flagged = r.failures.length > 0
    return `<tbody data-tags="${flagged ? '0 ' : ''}${back ? '1 ' : ''}2" data-search="${esc([r.id, r.name, r.publisher].join(' '))}" ${flagged ? '' : 'hidden'}>
      <tr id="endpoint-${r.index}" class="endpoint"><th scope="row"><button aria-expanded="false" aria-controls="more-${r.index}">${esc(r.id)}</button><small>${esc(r.publisher)}</small></th>${cells}</tr>
      <tr id="more-${r.index}" class="detail" hidden><td colspan="${m.sweeps.length + 1}">${detail(r)}</td></tr></tbody>`
  }).join('')
  return `<section id="matrix"><div class="bar"><h2>Sweep-by-Sweep Uptime</h2><div class="spark">${spark}</div>
    ${badge(m.checked.filter(r => r.latest?.timestamp).length + '/' + m.checked.length + ' supplied freshness timestamp', 'teal')}</div>
    <p>Last attempt per sweep. ↗ Back includes recoveries within a sweep. Select an endpoint for its evidence.</p>
    ${filters(['Flagged / Changed', 'Recovered (↗ Back)', 'All ' + m.rows.length], 'endpoints')}
    <div class="scroll"><table><thead><tr><th>Endpoint</th>${headings}</tr></thead>${body}</table></div><p class="empty" hidden>No matching endpoints.</p></section>`
}

function receipt(m: Model, id: string) {
  const get = (part: string) => m.records.get('repair/' + id + '/' + part)?.value
  const sha = String(get('commit') ?? '')
  const host = String(get('host') ?? '')
  const gate = String(get('gate') ?? 'Not reached')
  const outcome = String(m.records.get('outcome/' + id)?.value ?? '')
  const pr = String(get('pr') ?? '')
  const verdict = m.rows.find(r => r.id === id)?.history.findLast(p => p.verification)
  const verified = verdict ? (healthy(verdict) ? 'passed' : 'failed · ' + summary(verdict)) : 'unverified'
  const link = ['https://sonarqube.us', 'https://sonarcloud.io'].includes(host) ?
    '<a href="' + host + '/dashboard?id=funkchan_gridnight" rel="noreferrer">' + host.slice(8) + ' ↗</a>' : esc(host)
  const url = /^https:\/\/github\.com\/funkchan\/gridnight\/pull\/\d+$/.test(pr) ? '<a href="' + pr + '">' + pr + '</a>' : esc(pr)
  const checks = ['check', 'coverage', 'analysis'].filter(k => get(k)).map(k => k + ' · ' + esc(get(k))).join(' / ')
  return `<article class="receipt"><div class="bar"><h3>${esc(id)}</h3>${link}</div>
    <p>${badge(String(get('intent') ?? get('checkout') ?? 'Branch not recorded'), 'teal')}</p>
    ${sha ? `<code>${esc(sha.slice(0, 7))}</code> <button data-copy="${esc(sha)}">Copy</button>` : ''}
    ${url}<p>${esc(gate)}${outcome && outcome !== gate && outcome !== pr ? ' · ' + esc(outcome) : ''}</p>
    ${badge('Live re-probe: ' + verified, verdict && healthy(verdict) ? 'good' : 'amber')}
    <p>${checks}</p>
    ${get('tirion') ? '<details><summary>Tirion’s repair notes</summary><p class="notes">' + esc(plain(String(get('tirion')))) + '</p></details>' : ''}</article>`
}

function quality(m: Model) {
  const issues = (m.records.get('issues')?.value ?? []) as { key: string; rule: string; component: string }[]
  return `<section id="receipts"><h2>Quality Gate &amp; Tirion Receipts</h2>
    ${badge(m.gate, m.blocked ? 'bad' : m.passed ? 'good' : '')}
    <p>${m.passed} passed · ${m.blocked} blocked · ${m.repairs.length - m.passed - m.blocked} not reached · ${count(m.repairs.length, 'handoff')} · ${count(m.prs, 'PR')}</p>
    ${m.repairs.map(id => receipt(m, id)).join('')}
    ${issues.map(i => '<p>Open at start · ' + esc([i.key, i.rule, i.component].join(' · ')) + '</p>').join('')}</section>`
}

function connectivity(m: Model) {
  const { proof, blips, elapsed } = m
  const offset = (utc: string) => Math.min(100, Math.max(0, 100 * (Date.parse(utc) - Date.parse(m.start?.utc ?? utc)) / Math.max(1, elapsed * 1000)))
  const marks = m.sweeps.map(s => `<i title="Sweep ${Number(s.n) + 1} · ${esc(s.utc)}" style="left:${offset(s.utc)}%"></i>`).join('')
  const dots = blips.map((b, i) => `<i class="dot" title="${esc(b.service)} · ${esc(b.utc)}" style="left:${offset(b.utc)}%;--lane:${i % 4}"></i>`).join('')
  const list = blips.map(b => {
    const span = b.resumed ? duration((Date.parse(b.resumed) - Date.parse(b.utc)) / 1000) : ''
    const label = ['network_blip', b.service, b.error, b.utc, b.resumed ? 'resumed ' + b.resumed : 'recovery unconfirmed'].join(' · ')
    return `<li aria-label="${esc(label)}"><b>${esc(b.service)}</b> · ${esc(b.error)}<br>${time(b.utc)} → ${b.resumed ? time(b.resumed) + ' ' + badge('resumed after ' + span, 'good') : badge('Recovery unconfirmed', 'amber')}</li>`
  }).join('')
  const warnings = m.events.filter(e => /^Omega .+ unavailable — human review required$/.test(String(e.value)))
  const notices = warnings.map(e => '<li>' + esc(e.key) + ' · ' + esc(e.value) + '</li>').join('')
  const issueError = m.records.get('issues-error')
  const omega = blips.find(b => b.service === 'Omega' && b.resumed)
  return `<section><h2>Crash Recovery &amp; Connectivity</h2>
    ${badge('✓ ' + count(proof.restarts, 'restart') + ' · ' + count(proof.duplicates, 'repeated finished probe') + ' · ' + count(proof.checkpoints, 'committed SQLite checkpoint'), proof.duplicates ? 'bad' : 'good')}
    <p>${duration(elapsed)} elapsed${proof.restarts ? " · " + duration(proof.seconds) + " in latest session" : ""} · ${count(proof.interrupted, 'interrupted retry', 'interrupted retries')}</p>
    <div class="bar"><h3>${duration(elapsed, false)} shift timeline</h3><span>· ${count(m.sweeps.length, 'sweep')} · ● ${count(blips.length, 'network blip')}</span></div>
    <div class="track">${marks}${dots}</div><div class="between">${time(m.start?.utc)}${time(m.last?.utc)}</div>
    ${omega ? '<p class="mint">Omega auto-resumed after ' + duration((Date.parse(omega.resumed!) - Date.parse(omega.utc)) / 1000) + '.</p>' : ''}
    ${list ? '<details><summary>Network event log (' + blips.length + ')</summary><ul>' + list + '</ul></details>' : ''}
    ${notices ? '<details><summary>Omega fallback notices (' + warnings.length + ')</summary><ul>' + notices + '</ul></details>' : ''}
    ${issueError ? '<p>issues-error · ' + esc(issueError.value) + '</p>' : ''}</section>`
}

function breakdown(m: Model, field: 'publisher' | 'protocol') {
  const publishers = field === 'publisher'
  const groups = [...new Set(m.rows.map(r => r[field]))].map(label => {
    const rows = m.rows.filter(r => r[field] === label)
    const a = rows.filter(r => r.first).length, b = rows.filter(r => r.up).length
    return { label, a, b, total: rows.length, delta: b - a }
  }).sort((x, y) => x.delta - y.delta || x.b / x.total - y.b / y.total || x.label.localeCompare(y.label))
  const headers = [publishers ? 'Publisher' : 'Protocol', 'Start', 'Now', 'Delta', 'Health'].map((label, i) =>
    '<th scope="col">' + (publishers ? '<button data-sort="' + i + '">' + label + ' ↕</button>' : label) + '</th>').join('')
  const rows = groups.map(g => {
    const pct = g.b / g.total * 100
    const threshold = publishers ? 100 : 50
    const tone = pct < threshold ? 'coral' : pct < 80 ? 'ochre' : ''
    return `<tr data-tags="${g.b < g.total ? '0 ' : ''}1" data-search="${esc(g.label)}">
      <th scope="row">${esc(g.label)}</th><td data-value="${g.a / g.total}">${g.a}/${g.total}</td>
      <td data-value="${pct}" class="${tone}">${g.b}/${g.total}</td>
      <td data-value="${g.delta}" class="${g.delta > 0 ? 'mint' : g.delta < 0 ? 'coral' : ''}">${delta(g.delta)}</td>
      <td data-value="${pct}"><div class="meter" title="${pct.toFixed(1)}%"><i style="width:${pct}%"></i></div>${pct.toFixed(0)}%</td></tr>`
  }).join('')
  return `<section><h2>${publishers ? 'Publisher Health' : 'Coverage by Protocol'}</h2>
    <p>First observation → latest check. Counts show healthy datasets out of total.</p>
    ${publishers ? filters(['Issues only', 'All ' + count(groups.length, 'publisher')], 'publishers', 1) : ''}
    <div class="scroll"><table><thead><tr>${headers}</tr></thead><tbody>${rows}</tbody></table></div><p class="empty" hidden>No matches.</p></section>`
}

function incidents(m: Model) {
  const items = m.rows.flatMap(r => {
    const reasons = new Map<string, number>()
    for (const p of r.failures) reasons.set(summary(p), (reasons.get(summary(p)) ?? 0) + 1)
    return [...reasons].map(([reason, n]) => ({ r, reason, n }))
  }).sort((a, b) => b.n - a.n)
  return `<section><h2>What Broke &amp; What Came Back</h2>${filters(['All', 'Human Queue', 'Recovered'])}
    ${items.map(({ r, reason, n }) => `<article class="incident" data-tags="0 ${r.recovered ? 2 : 1}">
      <div class="bar">${badge(n + '×')}<a class="inspect" href="#endpoint-${r.index}"><code>${esc(r.id)}</code></a>${status(r.recovered)}</div>
      <p>${esc(friendly(reason))}</p></article>`).join('')}
    <p class="empty" ${items.length ? 'hidden' : ''}>No matching incidents.</p></section>`
}

// Preserve exact operational evidence separately from the readable summaries.
function evidence(events: Entry[]) {
  const records = events.filter(e => /^(start|end|schedule|sweep|session|probing|probe|done|network_blip|resumed|repair|outcome|issues|issues-error|deferred|task|candidate|Repairer)(\/|$)/.test(e.key))
  const data = Buffer.from(JSON.stringify(records)).toString('base64')
  return '<a download="gridnight-evidence.json" href="data:application/json;base64,' + data + '">Download operational evidence (JSON)</a>'
}

export function html(markdown: string, events: Entry[] = [], cost?: number) {
  const m = model(events)
  const body = events.length ? masthead(m, cost) + actions(m) + matrix(m) +
    '<div class="pair">' + quality(m) + connectivity(m) + '</div><div class="pair">' + breakdown(m, 'protocol') + incidents(m) + '</div>' + breakdown(m, 'publisher') :
    '<header>' + brand + '<h1>Morning Report</h1><p>' + esc(plain(markdown)) + '</p></header>' + quality(m) + connectivity(m)
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <title>Gridnight · Morning Report</title><link rel="icon" href="data:image/svg+xml;base64,${icon}"><style>${css}</style></head>
    <body><main>${body}<footer>Gridnight · Times shown in Eastern time. Hover over a timestamp for UTC. Missing timestamps mean freshness is unknown. ${evidence(events)}</footer></main>
    <script type="text/javascript">${script}</script></body></html>`
}
