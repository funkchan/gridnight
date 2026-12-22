import catalog from '../docs/catalog-health.json' with { type: 'json' }
import { layers } from './layers.ts'

export interface Dataset {
  id: string
  name: string
  publisher: string
  protocol: 'ArcGIS' | 'Socrata' | 'PMTiles' | 'Census' | 'GeoJSON'
  region: string
  url: string
  fields: string[]
  contentType?: string
  catalogTimestamp?: string
  expectedCrs: number
  expectedGeometryType: 'Polygon' | 'Point' | 'Tile pyramid'
  freshnessSlaDays: number
  bbox: number[]
}

const standard = {
  expectedCrs: 4326, expectedGeometryType: 'Polygon' as const,
  bbox: [-180, -90, 180, 90], freshnessSlaDays: 730
}

function query(layer: string, where: string, simplify = true) {
  const params = new URLSearchParams({
    where, outFields: '*', outSR: '4326', f: 'geojson', returnGeometry: 'true',
    maxAllowableOffset: '0.001', resultRecordCount: '1'
  })
  if (!simplify) params.delete('maxAllowableOffset')
  return layer + '/query?' + params
}

function publicQuery(id: string, layer: string) {
  const url = new URL(query(layer, '1=1', false))
  // A county-wide Cook query times out even with resultRecordCount=1.
  if (id === 'cook-il') {
    url.searchParams.set('geometry', '-87.631,41.879,-87.630,41.880')
    url.searchParams.set('geometryType', 'esriGeometryEnvelope')
    url.searchParams.set('inSR', '4326')
  }
  return url.href
}

const census = 'https://tigerweb.geo.census.gov/arcgis/rest/services/Census2020/State_County/MapServer/1'
const counties = [['37183', 'Wake', 'NC'], ['53033', 'King', 'WA'], ['06037', 'Los Angeles', 'CA']] as const

// Cairt official-sources.ts, seeds.ts, hazard.ts and TIGER queries. Keep stable
// IDs separate from publisher names: one agency can publish several layers.
const publicLayers = [
  ['nc-onemap', 'NC', 'NC Center for Geographic Information and Analysis', 'NC OneMap parcels', 'parno', 'https://services.nconemap.gov/secure/rest/services/NC1Map_Parcels/FeatureServer/1'],
  ['wa-statewide', 'WA', 'Washington Technology Solutions', 'Washington statewide parcels', 'PARCEL_ID_NR', 'https://services.arcgis.com/jsIt88o09Q0r1j8h/arcgis/rest/services/Current_Parcels/FeatureServer/0'],
  ['wi-statewide', 'WI', "Wisconsin State Cartographer's Office", 'Wisconsin statewide parcels', 'PARCELID', 'https://services3.arcgis.com/n6uYoouQZW75n5WI/arcgis/rest/services/Wisconsin_Statewide_Parcels_DB/FeatureServer/0'],
  ['ny-tax-parcels', 'NY', 'NY ITS', 'NYS tax parcels public', 'PRINT_KEY', 'https://nysgeohub.ny.gov/arcgis/rest/services/Parcels/NYS_Tax_Parcels_Public/FeatureServer/1'],
  ['ma-massgis', 'MA', 'MassGIS', 'Property tax parcels', 'LOC_ID', 'https://arcgisserver.digital.mass.gov/arcgisserver/rest/services/AGOL/MassachusettsPropertyTaxParcels/FeatureServer/1'],
  ['nj-cadastral', 'NJ', 'NJ OGIS', 'New Jersey cadastral parcels', 'PAMS_PIN', 'https://maps.nj.gov/arcgis/rest/services/Framework/Cadastral/MapServer/0'],
  ['md-parcels', 'MD', 'Maryland iMap', 'Maryland parcel boundaries', 'ACCTID', 'https://mdgeodata.md.gov/imap/rest/services/PlanningCadastre/MD_ParcelBoundaries/MapServer/0'],
  ['vt-vcgi', 'VT', 'Vermont Center for Geographic Information', 'Vermont standardized parcels', 'PARCID', 'https://services1.arcgis.com/BkFxaEFNwHqX3tAw/ArcGIS/rest/services/FS_VCGI_OPENDATA_Cadastral_VTPARCELS_poly_standardized_parcels_SP_v1/FeatureServer/0'],
  ['mt-cadastral', 'MT', 'Montana State Library', 'Montana cadastral parcels', 'PARCELID', 'https://gis.dnrc.mt.gov/arcgis/rest/services/DNRALL/Cadastral/FeatureServer/0'],
  ['cook-il', 'IL', 'Cook County', 'Cook County parcels', 'PARID', 'https://gis.cookcountyil.gov/traditional/rest/services/CookViewer3Parcels/MapServer/0'],
  ['king-wa', 'WA', 'WA King County', 'King County parcels', 'PIN', 'https://services.arcgis.com/Ej0PsM5Aw677QF1W/arcgis/rest/services/PARCEL_ADDRESS_PUB_AREA_3069/FeatureServer/0'],
  ['napa-ca', 'CA', 'Napa County', 'Napa County public parcels', 'ASMT', 'https://services1.arcgis.com/Ko5rxt00spOfjMqj/arcgis/rest/services/Napa_County_Public_Parcels/FeatureServer/1'],
  ['milwaukee-wi', 'WI', 'Milwaukee County', 'Milwaukee County parcels', 'TAXKEY', 'https://services2.arcgis.com/s1wgJQKbKJihhhaT/arcgis/rest/services/Milwaukee_County_Parcels_Property_Information_view/FeatureServer/58'],
  ['lee-fl', 'FL', 'Lee County', 'Lee County parcels', 'STRAP', 'https://services2.arcgis.com/LvWGAAhHwbCJ2GMP/arcgis/rest/services/Lee_County_Parcels/FeatureServer/0'],
  ['marion-or', 'OR', 'Marion County', 'Marion County parcels', 'TAXLOT', 'https://services1.arcgis.com/sYGZnQPdJ0azuLyn/arcgis/rest/services/Parcels_OpenDataView/FeatureServer/0'],
  ['fema-nfhl', 'US', 'US FEMA', 'National flood hazard zones', 'FLD_ZONE', 'https://hazards.fema.gov/arcgis/rest/services/public/NFHL/MapServer/28'],
  ['tiger-counties', 'US', 'US Census Bureau', 'Current county boundaries', 'GEOID', 'https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/State_County/MapServer/1'],
  ['tiger-zcta', 'US', 'US Census Bureau', 'Current ZIP code tabulation areas', 'ZCTA5', 'https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/tigerWMS_Current/MapServer/2']
] as const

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
  ...publicLayers.map(([id, region, publisher, name, field, layer]) => ({
    ...standard, id, region, publisher, name, protocol: 'ArcGIS' as const, fields: [field],
    // Parcel rings can be smaller than the generalization tolerance for counties.
    url: publicQuery(id, layer)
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
    catalogTimestamp: catalog.quakes,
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
