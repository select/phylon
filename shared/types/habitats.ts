/**
 * Shared TypeScript interfaces for species habitat & geographic distribution data.
 * Used by both `scripts/build-species-habitats.ts` and `app/` components/composables.
 */

export type HabitatSourceId =
  | 'phylacine-1.2'
  | 'kew-wcvp-tdwg'
  | 'obis-v3'
  | 'gbif-v2'
  | 'wikidata'
  | 'iucn-local'

export type TaxonMatchMethod =
  | 'ncbi_taxid'
  | 'exact_binomial'
  | 'synonym_accepted'
  | 'fuzzy_backbone'

export type HabitatGeometryKind = 'expert_polygon' | 'region_polygon' | 'occurrence_grid'

export type HabitatPresence = 'native' | 'introduced' | 'reintroduced' | 'uncertain' | 'extinct'

export type HabitatSeason = 'resident' | 'breeding' | 'nonbreeding' | 'passage'

export type HabitatOrigin = 'native' | 'introduced' | 'vagrant' | 'uncertain'

export type HabitatRealm = 'terrestrial' | 'marine' | 'freshwater' | 'brackish' | 'mixed'

export type BiogeographicRealm =
  | 'Palearctic'
  | 'Nearctic'
  | 'Neotropical'
  | 'Afrotropical'
  | 'Indomalayan'
  | 'Australasia'
  | 'Oceania'
  | 'Antarctic'

export type IucnCategory = 'LC' | 'NT' | 'VU' | 'EN' | 'CR' | 'EW' | 'EX' | 'DD' | 'NE'

export type LonLat = [number, number]
export type LinearRing = LonLat[]

export interface GeoJsonPolygon {
  type: 'Polygon'
  coordinates: LinearRing[]
}

export interface GeoJsonMultiPolygon {
  type: 'MultiPolygon'
  coordinates: LinearRing[][]
}

export interface GeoJsonPoint {
  type: 'Point'
  coordinates: LonLat
}

export interface GeoJsonMultiPoint {
  type: 'MultiPoint'
  coordinates: LonLat[]
}

export interface HabitatRangeFeatureProperties {
  /** Primary presence classification */
  presence: HabitatPresence
  /** Native vs introduced origin */
  origin?: HabitatOrigin
  /** Optional seasonal classification */
  season?: HabitatSeason
  /** Source that produced this specific geometry feature */
  sourceId: HabitatSourceId
  /** Geometry kind for legend/tooltip explanation */
  geometryKind: HabitatGeometryKind
  /** Human-readable region label for hover tooltip */
  name?: string
  /** Optional relative density weight [0..1] for occurrence grids */
  density?: number
  /** Optional observation year for point records */
  year?: number
}

export interface HabitatRangeFeature {
  type: 'Feature'
  properties: HabitatRangeFeatureProperties
  geometry: GeoJsonPolygon | GeoJsonMultiPolygon | GeoJsonPoint | GeoJsonMultiPoint
}

export interface HabitatProvenance {
  sourceId: HabitatSourceId
  role: 'range' | 'points' | 'introduced' | 'context' | 'metadata'
  sourceName: string
  shortLabel: string
  sourceUrl: string
  license: string
  licenseUrl: string
  datasetVersion: string
  fetchedAt: string
  matchMethod: TaxonMatchMethod
  externalTaxonKey: string
  matchedName: string
  granularity: string
  citation: string
  recordCount?: number
  notes?: string
}

export interface HabitatSummary {
  /** Approximate total native/reintroduced range area in km² (WGS84 ellipsoid) */
  areaKm2: number | null
  introducedAreaKm2?: number | null
  pointCount?: number
  /** Precomputed WGS84 bounding box [west, south, east, north]; west > east indicates antimeridian crossing */
  bbox: [number, number, number, number]
  /** Representative focal point [lon, lat] for 3D globe orientation */
  centroid: LonLat
  /** Primary ecological realms */
  realms: HabitatRealm[]
  /** Single primary realm for compact UI display */
  realm?: 'terrestrial' | 'marine' | 'freshwater' | 'mixed'
  biogeographicRealms?: BiogeographicRealm[]
  ecoregions?: string[]
  /** Human-readable region/country names, largest area first */
  regions?: string[]
  introducedRegions?: string[]
  /** Optional centroids for clickable region links in StoryProse */
  regionCentroids?: Record<string, LonLat>
  continents?: string[]
  /** ISO-3166-1 alpha-2 country codes */
  countries?: string[]
  /** TDWG Level 3 botanical country codes */
  tdwgRegions?: string[]
  habitats?: string[]
  iucnStatus?: IucnCategory | null
  endemicTo?: string | null
  quality?: 'expert' | 'modelled' | 'points-only' | 'approximate'
  occurrenceCount?: number | null
}

/**
 * Full per-species JSON asset stored at `public/habitats/taxa/<taxid>.json`.
 */
export interface SpeciesHabitatAsset {
  schemaVersion: 1
  taxid: number
  scientificName: string
  primarySource: HabitatSourceId
  geometryKind: HabitatGeometryKind
  bbox: [number, number, number, number]
  centroid: LonLat
  summary: HabitatSummary
  provenance: {
    sources: HabitatProvenance[]
    method?: string
    updated: string
  }
  range: {
    type: 'FeatureCollection'
    features: HabitatRangeFeature[]
  }
}

/**
 * Lightweight manifest stored at `public/habitats/manifest.json`.
 * Tuple format: [sourceIndex, geometryKindIndex, realmBitmask]
 * realmBitmask: 1=terrestrial, 2=marine, 4=freshwater, 8=brackish
 */
export interface HabitatManifest {
  schemaVersion: 1
  generatedAt: string
  count: number
  sources: HabitatSourceId[]
  kinds: HabitatGeometryKind[]
  entries: Record<string, [number, number, number]>
}

export interface HabitatHoverInfo {
  componentId: string
  name: string
  presence: HabitatPresence
  season?: HabitatSeason
  sourceId: HabitatSourceId
  sourceLabel: string
  year?: number
  lonLat: LonLat
}
