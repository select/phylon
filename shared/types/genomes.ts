export const DOMAINS = ['Bacteria', 'Eukaryota', 'Archaea', 'Viruses'] as const

export type Domain = (typeof DOMAINS)[number]

export interface DomainCount {
  domain: Domain
  count: number
}

export interface AssemblyLevelCount {
  level: string
  count: number
}

export interface Portal {
  id: number
  name: string
  category: string
  url: string
  coverage: string | null
  description: string | null
}

export interface SummaryResponse {
  totalSpecies: number
  domains: DomainCount[]
  assemblyLevels: AssemblyLevelCount[]
  portals: Portal[]
}

export interface SpeciesRow {
  species_taxid: number
  scientific_name: string
  domain: Domain
  phylum: string | null
  class: string | null
  family: string | null
  genus: string | null
  best_accession: string
  assembly_name: string | null
  assembly_level: string | null
  refseq_category: string | null
  assembly_count: number
  genome_size_bp: number | null
  gc_percent: number | null
  total_gene_count: number | null
  protein_coding_gene_count: number | null
  release_date: string | null
  ncbi_url: string
  wikipedia_id: string | null
  wikipedia_source: string | null
  biomass_gtc: number | null
  biomass_low_gtc: number | null
  biomass_high_gtc: number | null
  biomass_wet_mt: number | null
  biomass_kind: string | null
  body_length_m: number | null
  body_width_m: number | null
  body_mass_g: number | null
  body_volume_m3: number | null
  size_basis: 'species' | 'genus' | 'family' | 'order' | 'class' | 'phylum' | 'domain' | null
  size_source: string | null
  lifespan_years: number | null
  lifespan_basis: 'species' | 'genus' | 'family' | 'order' | 'class' | null
  lifespan_source: string | null
  age_mya?: number | null
  branch_length_mya?: number | null
}

export const SPECIES_SORT_KEYS = [
  'name',
  'domain',
  'phylum',
  'family',
  'assembly',
  'size',
  'gc',
  'genes',
  'coding',
  'noncoding',
  'introns_bp',
  'transposons_bp',
  'repeats_bp',
  'intergenic_bp',
  'noncoding_bp',
  'coding_pct',
  'biomass',
  'body_length',
  'body_volume',
  'lifespan',
  'model3d',
  'geo',
  'accession',
] as const

export type SpeciesSortKey = (typeof SPECIES_SORT_KEYS)[number]
export type SortDir = 'asc' | 'desc'

export interface SpeciesResponse {
  items: SpeciesRow[]
  total: number
  maxGenomeSize: number | null
  limit: number
  offset: number
}

export interface SpeciesIdsResponse {
  ids: number[]
  total: number
  maxGenomeSize: number | null
  generatedAt: string
}

export interface SpeciesBatchResponse {
  species: SpeciesRow[]
}

export interface FacetOption<T extends string = string> {
  value: T
  count: number
}

export interface SpeciesFacetsResponse {
  domain: { options: FacetOption<Domain>[] }
  assemblyLevel: { options: FacetOption[] }
  genomeSize: { min: number | null; max: number | null }
  gcPercent: { min: number | null; max: number | null }
}

export interface TaxonNode {
  taxid: number
  parent_taxid: number
  rank: string | null
  name: string | null
  species_count: number
  total_species_count: number
  child_count: number
  age_mya?: number | null
  branch_length_mya?: number | null
  biomass_gtc?: number | null
  wikipedia_id?: string | null
}

export interface TaxaResponse {
  parent: TaxonNode | null
  children: TaxonNode[]
}

export interface TaxonDetailResponse {
  node: TaxonNode & { wikipedia_id: string | null }
  ancestors: { taxid: number; name: string; rank: string }[]
  children: TaxonNode[]
  stats: {
    sequencedSpecies: number
    minGenomeSizeBp: number | null
    maxGenomeSizeBp: number | null
    medianGenomeSizeBp: number | null
    medianGcPercent: number | null
    medianGeneCount: number | null
    assemblyLevels: { level: string; count: number }[]
    sizedSpecies: number
    minBodyLengthM: number | null
    maxBodyLengthM: number | null
    medianBodyLengthM: number | null
    minBodyVolumeM3: number | null
    maxBodyVolumeM3: number | null
    medianBodyVolumeM3: number | null
    lifespanSpecies: number
    minLifespanYears: number | null
    maxLifespanYears: number | null
    medianLifespanYears: number | null
  }
}

export interface HistogramBin {
  min: number
  max: number
  label: string
  tickLabel?: string
  count: number
  selectedCount?: number
}

export interface HistogramRange {
  min: number
  max: number
  label?: string
}

export interface HistogramStats {
  count: number
  min: number | null
  median: number | null
  mean: number | null
  max: number | null
}

export interface HistogramData {
  bins: HistogramBin[]
  stats: HistogramStats
  scale: 'linear' | 'log10'
}

export interface HistogramsResponse {
  domain: Domain | 'all'
  totalSpecies: number
  genomeSize: HistogramData
  codingGenePercent: HistogramData
  estimatedGenomeGenePct: HistogramData
  geneDensity: HistogramData
  geneFootprint: HistogramData
  gcContent: HistogramData
  biomass: HistogramData
  bodyLength: HistogramData
  lifespan: HistogramData
}

export interface SpeciesCompareRow {
  species_taxid: number
  scientific_name: string
  domain: Domain
  best_accession: string
  genome_size_bp: number
  total_gene_count: number | null
  protein_coding_gene_count: number | null
  gc_percent: number | null
  bp_per_gene: number | null
  genes_per_mb: number | null
  est_genome_gene_pct: number | null
  coding_gene_share_pct: number | null
  ncbi_url: string
  wikipedia_id: string | null
  wikipedia_source: string | null
}

export interface SpeciesCompareResponse {
  items: SpeciesCompareRow[]
}

export interface GeoSpanSelection {
  label: string
  kind: 'Period' | 'Era' | 'Eon'
  startMya: number
  endMya: number
  color: string
  wikipediaTitle: string
}

export function isDomain(value: unknown): value is Domain {
  return typeof value === 'string' && (DOMAINS as readonly string[]).includes(value)
}
