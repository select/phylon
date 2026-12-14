import type {
  HabitatProvenance,
  HabitatRangeFeature,
  HabitatRealm,
  HabitatSummary,
  IucnCategory,
  LonLat,
} from '#shared/types/habitats'

export type SourceName = 'phylacine' | 'wcvp' | 'obis' | 'gbif' | 'wikidata'

export interface SpeciesTarget {
  species_taxid: number
  scientific_name: string
  domain: string
  kingdom: string | null
  phylum: string | null
  class: string | null
  tax_order: string | null
  family: string | null
  genus: string | null
  ncbi_group: string
}

export interface AdapterResult {
  features: HabitatRangeFeature[]
  provenance: HabitatProvenance
  realms?: HabitatRealm[]
  regions?: string[]
  introducedRegions?: string[]
  regionCentroids?: Record<string, LonLat>
  countries?: string[]
  tdwgRegions?: string[]
  habitats?: string[]
  iucnStatus?: IucnCategory | null
  endemicTo?: string | null
  occurrenceCount?: number | null
  pointCount?: number
  quality?: HabitatSummary['quality']
}

export interface WikidataEnrichment {
  taxid: number
  qid: string
  matchedName: string
  iucnStatus: IucnCategory | null
  habitats: string[]
  endemicTo: string | null
  rangeRegions: string[]
  provenance: HabitatProvenance
}

export interface BuildOptions {
  domains: string[]
  groups: string[] | null
  taxids: number[] | null
  sources: Set<SourceName>
  limit: number | null
  resume: boolean
  force: boolean
  refreshCache: boolean
  concurrency: number
  maxVertices: number
  dryRun: boolean
  reportPath: string | null
}
