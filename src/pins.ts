import pins from './pins.json' with { type: 'json' }
import type { Dataset } from './manifest.ts'
import { alternateTypes, type Finding } from './scout.ts'

export function pinned(job: Dataset) {
  const patches: Record<string, Partial<Dataset>> = pins
  const { catalogTimestamp: _snapshot, ...patch } = patches[job.id] ?? {}
  return { ...job, ...patch }
}

// Only unambiguous corrections may leave triage. Keep the original geometry and CRS requirements.
export function correction(job: Dataset, findings: Finding[]): Dataset | undefined {
  if (findings.length !== 1) return
  const f = findings[0]!
  if (f.kind === 'content-type' && typeof f.observed === 'string' && alternateTypes.has(f.observed))
    return { ...job, contentType: f.observed }
  if (f.kind === 'catalog' && job.catalogTimestamp && typeof f.observed === 'string' && Date.parse(f.observed) > Date.parse(job.catalogTimestamp))
    return { ...job, catalogTimestamp: f.observed }
  const url = new URL(job.url)
  if (f.kind === 'schema' && Array.isArray(f.observed)) {
    const keys = f.observed.map(String)
    const fields = job.fields.map(field => {
      const matches = keys.filter(k => k.toLowerCase() === field.toLowerCase())
      return matches.length === 1 ? matches[0] : undefined
    })
    if (fields.every((k): k is string => !!k)) return { ...job, fields }
  }
  if (f.kind === 'crs' && job.protocol === 'ArcGIS' && url.searchParams.get('outSR') !== '4326') {
    url.searchParams.set('outSR', '4326')
    return { ...job, url: url.href }
  }
  if (f.kind === 'redirect' && typeof f.observed === 'string') {
    if (!URL.canParse(f.observed, url)) return
    const target = new URL(f.observed, url)
    if (target.origin !== url.origin || target.username || target.password || target.pathname === url.pathname) return
    url.pathname = target.pathname
    return { ...job, url: url.href }
  }
  return
}
