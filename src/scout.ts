import type { Dataset } from './manifest.ts'
import { readHeader } from './pmtiles.ts'

export type Finding = { kind: string; expected: unknown; observed: unknown }
type Feature = { properties?: Record<string, unknown>; geometry?: { type: string; coordinates: unknown } }
interface Collection {
  type: string
  features?: Feature[]
  crs?: { properties?: { name?: string } }
  metadata?: { generated?: number }
  error?: { code: number }
}

function point(p: unknown, box: number[]) {
  const [w = -180, s = -90, e = 180, n = 90] = box
  return Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1])
    && p[0] >= w && p[0] <= e && p[1] >= s && p[1] <= n
}

function ring(r: unknown, box: number[]) {
  return Array.isArray(r) && r.length >= 4 && r.every(p => point(p, box))
    && JSON.stringify(r[0]) === JSON.stringify(r.at(-1))
}

function valid(g: Feature['geometry'], job: Dataset) {
  if (!g) return false
  if (job.expectedGeometryType === 'Point') return g.type === 'Point' && point(g.coordinates, job.bbox)
  if (!['Polygon', 'MultiPolygon'].includes(g.type)) return false
  const polygons = g.type === 'Polygon' ? [g.coordinates] : g.coordinates
  return Array.isArray(polygons) && polygons.length > 0 && polygons.every(poly =>
    Array.isArray(poly) && poly.length > 0 && poly.every(r => ring(r, job.bbox)))
}

export function differ(job: Dataset, data: Collection): Finding[] {
  if (data.error) throw new Error('ArcGIS error ' + Number(data.error.code))
  const feature = data.features?.[0]
  if (data.type !== 'FeatureCollection' || !feature) throw new Error('Empty or invalid FeatureCollection')
  const out: Finding[] = []
  const props = feature.properties ?? {}
  const missing = job.fields.filter(key => !Object.hasOwn(props, key))
  if (missing.length) out.push({ kind: 'schema', expected: missing, observed: Object.keys(props).slice(0, 60) })
  if (job.protocol === 'Census' && props.GEOID !== job.id)
    out.push({ kind: 'identity', expected: job.id, observed: props.GEOID })
  const crs = data.crs?.properties?.name ?? 'CRS84'
  if (!(crs === 'CRS84' || crs.endsWith(':CRS84') || crs.endsWith(':' + job.expectedCrs)))
    out.push({ kind: 'crs', expected: job.expectedCrs, observed: crs })
  if (job.protocol === 'Census' && Number(props.VINTAGE) < 2020)
    out.push({ kind: 'stale', expected: 2020, observed: props.VINTAGE })
  if (!valid(feature.geometry, job))
    out.push({ kind: 'geometry', expected: job.expectedGeometryType, observed: feature.geometry?.type ?? 'missing' })
  return out
}

function redirectPath(res: Response, base: string) {
  const location = res.headers.get('location')
  if (!location || !URL.canParse(location, base)) return null
  const target = new URL(location, base)
  return target.origin + target.pathname
}

async function checkRange(res: Response) {
  if (res.status !== 206 || !/^bytes 0-126\/[0-9]+$/.test(res.headers.get('content-range') ?? '')) {
    await res.body?.cancel()
    throw new Error('PMTiles range rejected HTTP ' + res.status)
  }
  const reader = res.body?.getReader()
  const header = new Uint8Array(127)
  let size = 0
  while (reader && size < header.length) {
    const chunk = await reader.read()
    if (chunk.done) break
    header.set(chunk.value, size)
    size += chunk.value.length
  }
  await reader?.cancel()
  readHeader(header.subarray(0, size))
}

// Only consider alternate labels after the body passes the same GeoJSON checks.
export const alternateTypes = new Set(['text/json', 'application/octet-stream', 'application/x-geojson'])
const geoTypes = new Set(['application/json', 'application/geo+json', 'application/vnd.geo+json', 'application/geojson', 'text/plain'])

function checkAge(job: Dataset, timestamp: number, findings: Finding[]) {
  if (!Number.isFinite(timestamp)) return
  const observed = new Date(timestamp).toISOString()
  if (Date.now() - timestamp > job.freshnessSlaDays * 86400000) {
    findings.push({ kind: 'stale', expected: job.freshnessSlaDays + ' days', observed })
  } else if (job.catalogTimestamp && timestamp <= Date.now() && timestamp - Date.parse(job.catalogTimestamp) >= 3600000) {
    // Hourly catalog snapshot, independent of the provider's freshness SLA.
    findings.push({ kind: 'catalog', expected: job.catalogTimestamp, observed })
  }
}

export async function scout(job: Dataset, request = fetch, onTimestamp?: (iso: string) => void): Promise<Finding[]> {
  if (new URL(job.url).protocol !== 'https:') throw new Error('HTTPS required')
  const tiles = job.protocol === 'PMTiles'
  const res = await request(job.url, {
    redirect: 'manual', signal: AbortSignal.timeout(20000),
    headers: tiles ? { Range: 'bytes=0-126' } : {}
  })
  if (res.status >= 300 && res.status < 400)
    return [{ kind: 'redirect', expected: job.url, observed: redirectPath(res, job.url) }]
  if (!res.ok) throw new Error('HTTP ' + res.status)
  let timestamp = Date.parse(res.headers.get('last-modified') ?? '')
  let findings: Finding[] = []
  if (tiles) {
    await checkRange(res)
  } else {
    const mime = res.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase()
    if (!mime || !(geoTypes.has(mime) || alternateTypes.has(mime)))
      return [{ kind: 'content-type', expected: 'GeoJSON', observed: mime ?? 'missing' }]
    const data = await res.json() as Collection
    findings = differ(job, data)
    if (alternateTypes.has(mime) && mime !== job.contentType)
      findings.push({ kind: 'content-type', expected: 'GeoJSON', observed: mime })
    timestamp = data.metadata?.generated ?? timestamp
  }
  if (Number.isFinite(timestamp)) onTimestamp?.(new Date(timestamp).toISOString())
  checkAge(job, timestamp, findings)
  return findings
}
