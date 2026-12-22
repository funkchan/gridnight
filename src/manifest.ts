import { layers } from './layers.ts'

export interface Dataset {
  id: string
  name: string
  publisher: string
  protocol: 'ArcGIS' | 'Socrata' | 'PMTiles' | 'Census' | 'GeoJSON'
  region: string
  url: string
  fields: string[]
  expectedCrs: number
  expectedGeometryType: 'Polygon' | 'Point' | 'Tile pyramid'
  freshnessSlaDays: number
  bbox: number[]
}

const standard = {
  expectedCrs: 4326, expectedGeometryType: 'Polygon' as const,
  bbox: [-180, -90, 180, 90], freshnessSlaDays: 730
}

function query(layer: string, where: string) {
  return layer + '/query?' + new URLSearchParams({
    where, outFields: '*', outSR: '4326', f: 'geojson', returnGeometry: 'true',
    maxAllowableOffset: '0.001', resultRecordCount: '1'
  })
}

const census = 'https://tigerweb.geo.census.gov/arcgis/rest/services/Census2020/State_County/MapServer/1'
const counties = [['37183', 'Wake', 'NC'], ['53033', 'King', 'WA'], ['06037', 'Los Angeles', 'CA']] as const

export const manifest: Dataset[] = [
  ...counties.map(([id, name, region]) => ({
    ...standard, id, name, region, publisher: 'US Census Bureau', protocol: 'Census' as const,
    url: query(census, `GEOID='${id}'`), fields: ['NAME', 'GEOID'], freshnessSlaDays: 3650,
    bbox: [-126, 24, -66, 50]
  })),
  ...layers.map(([publisher, name, field, layer]) => ({
    ...standard, id: publisher.toLowerCase().replaceAll(' ', '-'), publisher, name,
    region: publisher.slice(0, 2), protocol: 'ArcGIS' as const, fields: [field],
    url: query(layer, '1=1')
  })),
  {
    ...standard, id: 'nyc', name: 'Borough boundaries', region: 'NY', publisher: 'NYC Planning',
    protocol: 'Socrata', fields: ['boro_name'], url: 'https://data.cityofnewyork.us/resource/yqww-f9f3.geojson?$limit=1'
  },
  {
    ...standard, id: 'chicago', name: 'Community areas', region: 'IL', publisher: 'City of Chicago',
    protocol: 'Socrata', fields: ['community'], url: 'https://data.cityofchicago.org/resource/igwz-8jzy.geojson?$limit=1'
  },
  {
    ...standard, id: 'quakes', name: 'Weekly earthquakes', region: 'Global', publisher: 'USGS',
    protocol: 'GeoJSON', fields: ['mag', 'time'], expectedGeometryType: 'Point', freshnessSlaDays: 1,
    url: 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/all_week.geojson'
  },
  {
    ...standard, id: 'zip', name: 'US ZCTAs 2018', region: 'US', publisher: 'Protomaps',
    protocol: 'PMTiles', fields: [], expectedGeometryType: 'Tile pyramid', freshnessSlaDays: 3650,
    url: 'https://r2-public.protomaps.com/protomaps-sample-datasets/cb_2018_us_zcta510_500k.pmtiles'
  },
  {
    ...standard, id: 'basemap', name: 'Florence vector basemap', region: 'IT', publisher: 'Protomaps',
    protocol: 'PMTiles', fields: [], expectedGeometryType: 'Tile pyramid', freshnessSlaDays: 3650,
    url: 'https://pmtiles.io/protomaps(vector)ODbL_firenze.pmtiles'
  }
]
