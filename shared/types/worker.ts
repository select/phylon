import type {
  Domain,
  HistogramData,
  HistogramsResponse,
  SpeciesCompareResponse,
  SpeciesIdsResponse,
  SpeciesRow,
  SummaryResponse,
  SortDir,
  SpeciesSortKey,
} from '#shared/types/genomes'

export type DomainShardId = 'eukaryota' | 'archaea' | 'viruses' | 'bacteria'
export type ShardId = 'core' | DomainShardId

export const DOMAIN_SHARD_IDS: readonly DomainShardId[] = [
  'eukaryota',
  'archaea',
  'viruses',
  'bacteria',
]

export const DOMAIN_MASK_BITS: Record<DomainShardId, number> = {
  eukaryota: 1,
  archaea: 2,
  viruses: 4,
  bacteria: 8,
}

export const ALL_DOMAINS_MASK = 15

export const DOMAIN_TO_SHARD: Record<Domain, DomainShardId> = {
  Eukaryota: 'eukaryota',
  Archaea: 'archaea',
  Viruses: 'viruses',
  Bacteria: 'bacteria',
}

export interface ShardManifestEntry {
  file: string
  rawBytes: number
  gzBytes: number
  sha256: string
}

export interface BootstrapManifest {
  version: string
  generatedAt: string
  shards: Record<ShardId, ShardManifestEntry>
}

export interface BootstrapPayload {
  manifest: BootstrapManifest
  summary: SummaryResponse
  defaultHistograms: {
    all: HistogramsResponse
    noOutliers: HistogramsResponse
  }
  defaultIds: {
    all: SpeciesIdsResponse
    noOutliers: SpeciesIdsResponse
  }
  defaultFirstPage: SpeciesRow[]
  landmarkSpecies: SpeciesRow[]
  defaultCompare: SpeciesCompareResponse
}

export interface NumericRangeParam {
  min: number
  max: number
}

export interface SpeciesIdsQueryParams {
  q?: string
  domain?: Domain | 'all'
  clade?: number | null
  sort?: SpeciesSortKey
  dir?: SortDir
  excludeOutliers?: boolean
  sizeRanges?: string
  codingShareRanges?: string
  geneDensityRanges?: string
  bpPerGeneRanges?: string
  genePctRanges?: string
  gcRanges?: string
  biomassRanges?: string
  bodyLengthRanges?: string
  lifespanRanges?: string
  notNull?: string
}

export interface HistogramsQueryParams {
  q?: string
  domain?: Domain | 'all'
  clade?: number | null
  excludeOutliers?: boolean
  sizeRanges?: string
  codingShareRanges?: string
  geneDensityRanges?: string
  bpPerGeneRanges?: string
  genePctRanges?: string
  gcRanges?: string
  biomassRanges?: string
  bodyLengthRanges?: string
  lifespanRanges?: string
  notNull?: string
}

export interface SpeciesSearchQueryParams {
  q?: string
  limit?: number
}

export interface TaxaQueryParams {
  parent_taxid?: number
  mode?: 'phylo' | 'taxonomy'
  simplified?: boolean
}

export interface TaxaDetailQueryParams {
  taxid: number
  mode?: 'phylo' | 'taxonomy'
}

export interface TaxaSearchPathsQueryParams {
  q: string
  mode?: 'phylo' | 'taxonomy'
  simplified?: boolean
}

export interface TaxaSearchPathItem {
  taxid: number
  name: string
  rank: string | null
  species_count: number
  total_species_count: number
  is_species: boolean
  ancestor_taxids: number[]
  best_accession: string | null
}

export interface TaxaSearchPathsResponse {
  query: string
  results: TaxaSearchPathItem[]
  expandTaxids: number[]
}

export interface SpeciesGeneLengthResponse {
  taxid: number
  available: boolean
  histogram: HistogramData | null
}

export type GenomesWorkerRequest =
  | { id: string; type: 'init'; baseURL: string; manifest: BootstrapManifest }
  | { id: string; type: 'species-ids'; params: SpeciesIdsQueryParams }
  | { id: string; type: 'species-batch'; ids: number[] }
  | { id: string; type: 'species-search'; params: SpeciesSearchQueryParams }
  | { id: string; type: 'species-compare'; taxids: number[] }
  | { id: string; type: 'histograms'; params: HistogramsQueryParams }
  | { id: string; type: 'taxa'; params: TaxaQueryParams }
  | { id: string; type: 'taxa-detail'; params: TaxaDetailQueryParams }
  | { id: string; type: 'taxa-search-paths'; params: TaxaSearchPathsQueryParams }
  | { id: string; type: 'summary' }
  | { id: string; type: 'species-ftp-path'; taxid: number }

export type GenomesWorkerResponse =
  | { id: string; ok: true; data: unknown }
  | { id: string; ok: false; error: string }
  | { type: 'shard-progress'; shard: ShardId; status: 'loading' | 'ready' }
