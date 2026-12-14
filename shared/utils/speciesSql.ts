import { DOMAINS, SPECIES_SORT_KEYS, isDomain } from '#shared/types/genomes'
import { GEO_SPECIES_IDS } from './geoSpeciesIds'
import type {
  Domain,
  HistogramBin,
  HistogramData,
  HistogramsResponse,
  HistogramStats,
  SortDir,
  SpeciesSortKey,
} from '#shared/types/genomes'

export const SPECIES_BIOMASS_MAX_GTC = 5.5

export const DOMAIN_GROUPS: Record<Domain, string[]> = {
  Bacteria: ['bacteria'],
  Eukaryota: [
    'fungi',
    'invertebrate',
    'plant',
    'protozoa',
    'vertebrate_mammalian',
    'vertebrate_other',
  ],
  Archaea: ['archaea'],
  Viruses: ['viral'],
}

export const DOMAIN_SQL = `CASE
  WHEN ncbi_group = 'bacteria' THEN 'Bacteria'
  WHEN ncbi_group = 'archaea' THEN 'Archaea'
  WHEN ncbi_group = 'viral' THEN 'Viruses'
  ELSE 'Eukaryota'
END`

export const NCBI_URL_SQL = `CASE
  WHEN best_accession != '' THEN 'https://www.ncbi.nlm.nih.gov/datasets/genome/' || best_accession || '/'
  ELSE 'https://www.ncbi.nlm.nih.gov/datasets/taxonomy/' || species_taxid || '/'
END`

export const SPECIES_SELECT_COLUMNS = `
  species_taxid,
  scientific_name,
  ${DOMAIN_SQL} AS domain,
  phylum,
  class,
  family,
  genus,
  best_accession,
  assembly_name,
  assembly_level,
  refseq_category,
  assembly_count,
  genome_size_bp,
  gc_percent,
  total_gene_count,
  protein_coding_gene_count,
  release_date,
  ${NCBI_URL_SQL} AS ncbi_url,
  wikipedia_id,
  wikipedia_source,
  biomass_gtc,
  biomass_low_gtc,
  biomass_high_gtc,
  biomass_wet_mt,
  biomass_kind,
  body_length_m,
  body_width_m,
  body_mass_g,
  body_volume_m3,
  size_basis,
  size_source,
  lifespan_years,
  lifespan_basis,
  lifespan_source,
  age_mya,
  branch_length_mya
`

export function deriveFtpPath(
  bestAccession: string | null | undefined,
  assemblyName: string | null | undefined,
  overridePath?: string | null
): string | null {
  if (overridePath) return overridePath
  if (!bestAccession || !assemblyName) return null
  const acc = bestAccession.trim()
  if (acc.length < 13) return null
  const p1 = acc.slice(0, 3)
  const p2 = acc.slice(4, 7)
  const p3 = acc.slice(7, 10)
  const p4 = acc.slice(10, 13)
  const asm = assemblyName.trim().replace(/ /g, '_')
  return `https://ftp.ncbi.nlm.nih.gov/genomes/all/${p1}/${p2}/${p3}/${p4}/${acc}_${asm}/`
}

export function parseExcludeOutliers(raw: unknown): boolean {
  if (typeof raw === 'boolean') return raw
  const val = (Array.isArray(raw) ? raw[0] : raw)?.toString().trim().toLowerCase()
  return val === '1' || val === 'true'
}

export function parseCladeTaxid(raw: unknown): number | null {
  const val = Number(Array.isArray(raw) ? raw[0] : raw)
  return Number.isSafeInteger(val) && val > 1 ? val : null
}

export function parseDomainParam(raw: unknown): Domain | 'all' {
  const value = (Array.isArray(raw) ? raw[0] : raw)?.toString().trim().toLowerCase()
  if (!value || value === 'all') return 'all'
  const matched = DOMAINS.find(d => d.toLowerCase() === value)
  return matched ?? 'all'
}

export interface NumericRange {
  min: number
  max: number
}

export function parseNumericRanges(raw: unknown): NumericRange[] {
  const str = (Array.isArray(raw) ? raw[0] : raw)?.toString().trim()
  if (!str) return []
  const out: NumericRange[] = []
  for (const part of str.split(',')) {
    const [a, b] = part.split(':')
    const min = Number(a)
    const max = Number(b)
    if (Number.isFinite(min) && Number.isFinite(max) && max >= min) {
      out.push({ min, max })
    }
  }
  return out
}

export interface HistogramFilterParams {
  sizeRanges?: NumericRange[]
  codingShareRanges?: NumericRange[]
  geneDensityRanges?: NumericRange[]
  bpPerGeneRanges?: NumericRange[]
  genePctRanges?: NumericRange[]
  gcRanges?: NumericRange[]
  biomassRanges?: NumericRange[]
  bodyLengthRanges?: NumericRange[]
  lifespanRanges?: NumericRange[]
}

function appendRangeClause(
  expr: string,
  ranges: NumericRange[] | undefined,
  where: string[],
  params: (string | number)[]
) {
  if (!ranges?.length) return
  const parts: string[] = []
  for (const r of ranges) {
    parts.push(`((${expr}) >= ? AND (${expr}) <= ?)`)
    params.push(r.min, r.max)
  }
  where.push(`(${parts.join(' OR ')})`)
}

const REST_PCT_SQL =
  'CASE WHEN genome_size_bp > 0 AND total_gene_count IS NOT NULL THEN MAX(0.0, 100.0 - MIN(100.0, total_gene_count * 100000.0 / genome_size_bp)) ELSE NULL END'

const REST_BP_SQL =
  'CASE WHEN genome_size_bp IS NOT NULL AND total_gene_count IS NOT NULL THEN MAX(0, genome_size_bp - total_gene_count * 1000) ELSE NULL END'

const IS_EUKARYOTE_SQL =
  "ncbi_group IN ('fungi', 'invertebrate', 'plant', 'protozoa', 'vertebrate_mammalian', 'vertebrate_other')"

const BIOMASS_SQL = 'biomass_gtc'

const MODEL_3D_SPECIES_IDS =
  '3483,4081,4577,6454,6465,6550,6565,6579,6596,6850,6978,7091,7445,7460,7957,7962,8030,8049,8090,8128,8237,8245,8496,8502,8801,8839,8932,8962,9031,9103,9233,9258,9354,9361,9365,9509,9598,9606,9612,9614,9626,9627,9644,9646,9689,9690,9694,9696,9733,9739,9771,9773,9785,9791,9793,9796,9807,9818,9823,9838,9874,9894,9901,9925,9940,10116,13146,13397,29073,30640,32536,32538,38626,40151,51338,52644,52904,55040,56313,61384,64459,66420,69302,75329,76717,80972,109280,146911,161469,215402,310915,352831,419612,1574408,1983395'

const MODEL_3D_SQL = `CASE WHEN species_taxid IN (${MODEL_3D_SPECIES_IDS}) THEN 1 ELSE 0 END`

const GEO_SQL = `CASE WHEN species_taxid IN (${GEO_SPECIES_IDS || '0'}) THEN 1 ELSE 0 END`

export const SORT_EXPRESSIONS: Record<SpeciesSortKey, string> = {
  name: 'scientific_name',
  domain: DOMAIN_SQL,
  phylum: 'phylum',
  family: 'family',
  assembly:
    "CASE assembly_level WHEN 'Complete Genome' THEN 4 WHEN 'Chromosome' THEN 3 WHEN 'Scaffold' THEN 2 WHEN 'Contig' THEN 1 ELSE 0 END",
  size: 'genome_size_bp',
  gc: 'gc_percent',
  genes: 'total_gene_count',
  coding:
    'CASE WHEN genome_size_bp > 0 AND protein_coding_gene_count IS NOT NULL THEN MIN(100.0, protein_coding_gene_count * 100000.0 / genome_size_bp) ELSE NULL END',
  noncoding:
    'CASE WHEN genome_size_bp > 0 AND total_gene_count IS NOT NULL THEN MIN(100.0, MAX(0, total_gene_count - COALESCE(protein_coding_gene_count, 0)) * 100000.0 / genome_size_bp) ELSE NULL END',
  introns_bp: `CASE WHEN (${REST_PCT_SQL}) IS NULL THEN NULL WHEN ${IS_EUKARYOTE_SQL} THEN (${REST_PCT_SQL}) * 0.28 ELSE 0 END`,
  transposons_bp: `CASE WHEN (${REST_PCT_SQL}) IS NULL THEN NULL ELSE (${REST_PCT_SQL}) * (CASE WHEN ${IS_EUKARYOTE_SQL} THEN 0.42 ELSE 0.15 END) END`,
  repeats_bp: `CASE WHEN (${REST_PCT_SQL}) IS NULL THEN NULL ELSE (${REST_PCT_SQL}) * (CASE WHEN ${IS_EUKARYOTE_SQL} THEN 0.10 ELSE 0.05 END) END`,
  intergenic_bp: `CASE WHEN (${REST_PCT_SQL}) IS NULL THEN NULL ELSE (${REST_PCT_SQL}) * (CASE WHEN ${IS_EUKARYOTE_SQL} THEN 0.20 ELSE 0.80 END) END`,
  noncoding_bp: REST_BP_SQL,
  coding_pct:
    'CASE WHEN genome_size_bp > 0 AND total_gene_count IS NOT NULL THEN MIN(100.0, total_gene_count * 100000.0 / genome_size_bp) ELSE NULL END',
  biomass: BIOMASS_SQL,
  body_length: 'body_length_m',
  body_volume: 'body_volume_m3',
  lifespan: 'lifespan_years',
  model3d: MODEL_3D_SQL,
  geo: GEO_SQL,
  accession: 'best_accession',
}

export function parseSort(raw: unknown): SpeciesSortKey {
  const val = typeof raw === 'string' ? raw.trim() : ''
  return (SPECIES_SORT_KEYS as readonly string[]).includes(val) ? (val as SpeciesSortKey) : 'name'
}

export function parseDir(raw: unknown, sort: SpeciesSortKey): SortDir {
  if (raw === 'asc' || raw === 'desc') return raw
  return sort === 'name' ||
    sort === 'domain' ||
    sort === 'phylum' ||
    sort === 'family' ||
    sort === 'accession'
    ? 'asc'
    : 'desc'
}

const NOT_NULL_COLUMN_SQL: Record<string, string> = {
  phylum: "phylum IS NOT NULL AND phylum != ''",
  family: "family IS NOT NULL AND family != ''",
  assembly: "assembly_level IS NOT NULL AND assembly_level != ''",
  size: 'genome_size_bp IS NOT NULL',
  gc: 'gc_percent IS NOT NULL',
  biomass: 'biomass_gtc IS NOT NULL',
  body_length: 'body_length_m IS NOT NULL',
  body_volume: 'body_volume_m3 IS NOT NULL',
  lifespan: 'lifespan_years IS NOT NULL',
  model3d: `species_taxid IN (${MODEL_3D_SPECIES_IDS})`,
  geo: `species_taxid IN (${GEO_SPECIES_IDS || '0'})`,
}

/** Table column keys whose values can be empty and therefore support a not-null filter. */
export const NULLABLE_COLUMN_KEYS: readonly string[] = Object.keys(NOT_NULL_COLUMN_SQL)

export function parseNotNullColumns(raw: unknown): string[] {
  if (typeof raw !== 'string' || !raw.trim()) return []
  return raw
    .split(',')
    .map(s => s.trim())
    .filter(s => s in NOT_NULL_COLUMN_SQL)
}

export function buildSpeciesWhere(
  q: string,
  domainRaw: unknown,
  options?: {
    includeDomain?: boolean
    cladeTaxid?: number | null
    histogramFilters?: HistogramFilterParams
    notNullColumns?: string[]
    /** When true, species rows store parent_taxid directly and taxa_nodes holds higher nodes. */
    shardedSchema?: boolean
  }
): { whereSql: string; params: (string | number)[] } {
  const where: string[] = []
  const params: (string | number)[] = []

  if (q) {
    const escaped = q.replace(/[\\%_]/g, match => `\\${match}`)
    where.push(
      `(scientific_name LIKE ? ESCAPE '\\' OR genus LIKE ? ESCAPE '\\' OR best_accession LIKE ? ESCAPE '\\')`
    )
    params.push(`%${escaped}%`, `${escaped}%`, `${escaped}%`)
  }

  if (options?.includeDomain !== false && isDomain(domainRaw)) {
    const groups = DOMAIN_GROUPS[domainRaw] ?? []
    where.push(`ncbi_group IN (${groups.map(() => '?').join(', ')})`)
    params.push(...groups)
  }

  if (options?.cladeTaxid != null && options.cladeTaxid > 1) {
    if (options.shardedSchema) {
      where.push(`(species_taxid = ? OR parent_taxid IN (
        WITH RECURSIVE clade(taxid) AS (
          SELECT ?
          UNION ALL
          SELECT t.taxid FROM taxa_nodes t JOIN clade c ON t.parent_taxid = c.taxid WHERE t.taxid != c.taxid
        )
        SELECT taxid FROM clade
      ))`)
      params.push(options.cladeTaxid, options.cladeTaxid)
    } else {
      where.push(`species_taxid IN (
        WITH RECURSIVE clade(taxid) AS (
          SELECT ?
          UNION ALL
          SELECT t.taxid FROM taxa_nodes t JOIN clade c ON t.parent_taxid = c.taxid WHERE t.taxid != c.taxid
        )
        SELECT taxid FROM clade
      )`)
      params.push(options.cladeTaxid)
    }
  }

  const hf = options?.histogramFilters
  if (hf) {
    appendRangeClause('genome_size_bp', hf.sizeRanges, where, params)
    appendRangeClause(
      'CASE WHEN total_gene_count > 0 AND protein_coding_gene_count IS NOT NULL THEN (protein_coding_gene_count * 100.0 / total_gene_count) ELSE NULL END',
      hf.codingShareRanges,
      where,
      params
    )
    appendRangeClause(
      'CASE WHEN genome_size_bp > 0 AND total_gene_count > 0 THEN (total_gene_count * 1000000.0 / genome_size_bp) ELSE NULL END',
      hf.geneDensityRanges,
      where,
      params
    )
    appendRangeClause(
      'CASE WHEN genome_size_bp > 0 AND total_gene_count > 0 THEN (genome_size_bp * 1.0 / total_gene_count) ELSE NULL END',
      hf.bpPerGeneRanges,
      where,
      params
    )
    appendRangeClause(
      'CASE WHEN genome_size_bp > 0 AND total_gene_count > 0 THEN MIN(100.0, total_gene_count * 100000.0 / genome_size_bp) ELSE NULL END',
      hf.genePctRanges,
      where,
      params
    )
    appendRangeClause('gc_percent', hf.gcRanges, where, params)
    appendRangeClause('biomass_gtc', hf.biomassRanges, where, params)
    appendRangeClause('body_length_m', hf.bodyLengthRanges, where, params)
    appendRangeClause('lifespan_years', hf.lifespanRanges, where, params)
  }

  if (options?.notNullColumns?.length) {
    for (const col of options.notNullColumns) {
      const clause = NOT_NULL_COLUMN_SQL[col]
      if (clause) where.push(`(${clause})`)
    }
  }

  return {
    whereSql: where.length ? `WHERE ${where.join(' AND ')}` : '',
    params,
  }
}

export interface SpeciesMetricRow {
  genome_size_bp: number | null
  gc_percent: number | null
  total_gene_count: number | null
  protein_coding_gene_count: number | null
  biomass_gtc?: number | null
  body_length_m?: number | null
  lifespan_years?: number | null
}

function computeStats(values: number[]): HistogramStats {
  const count = values.length
  if (count === 0) {
    return { count: 0, min: null, median: null, mean: null, max: null }
  }
  const sorted = [...values].sort((a, b) => a - b)
  let sum = 0
  for (let i = 0; i < count; i++) {
    sum += sorted[i]!
  }
  const mid = Math.floor(count / 2)
  const median = count % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2
  return {
    count,
    min: sorted[0]!,
    median,
    mean: sum / count,
    max: sorted[count - 1]!,
  }
}

function formatBpCompact(bp: number): string {
  if (bp >= 1e9) {
    const v = bp / 1e9
    return `${v >= 10 || Math.abs(v - Math.round(v)) < 0.05 ? Math.round(v) : v.toFixed(1)} Gb`
  }
  if (bp >= 1e6) {
    const v = bp / 1e6
    return `${v >= 10 || Math.abs(v - Math.round(v)) < 0.05 ? Math.round(v) : v.toFixed(1)} Mb`
  }
  if (bp >= 1e3) {
    const v = bp / 1e3
    return `${v >= 10 || Math.abs(v - Math.round(v)) < 0.05 ? Math.round(v) : v.toFixed(1)} kb`
  }
  return `${Math.round(bp)} bp`
}

function formatDensityCompact(val: number): string {
  if (val >= 1000) {
    const v = val / 1000
    return `${Math.abs(v - Math.round(v)) < 0.05 ? Math.round(v) : v.toFixed(1)}k`
  }
  if (val >= 10) return String(Math.round(val))
  return Math.abs(val - Math.round(val)) < 0.05 ? String(Math.round(val)) : val.toFixed(1)
}

function formatGtCCompact(gtC: number): string {
  if (gtC >= 1) return `${Number(gtC.toFixed(1))} Gt`
  const mtC = gtC * 1000
  if (mtC >= 1) return `${Math.round(mtC)} Mt`
  const ktC = gtC * 1e6
  if (ktC >= 1) return `${Math.round(ktC)} kt`
  const tC = gtC * 1e9
  if (tC >= 1) return `${Math.round(tC)} t`
  const kgC = gtC * 1e12
  return `${Math.round(kgC)} kg`
}

function formatPhysicalLengthCompact(meters: number): string {
  if (meters >= 1) {
    const v = meters
    return `${v >= 10 || Math.abs(v - Math.round(v)) < 0.05 ? Math.round(v) : v.toFixed(1)} m`
  }
  if (meters >= 1e-2) {
    const v = meters * 1e2
    return `${v >= 10 || Math.abs(v - Math.round(v)) < 0.05 ? Math.round(v) : v.toFixed(1)} cm`
  }
  if (meters >= 1e-3) {
    const v = meters * 1e3
    return `${v >= 10 || Math.abs(v - Math.round(v)) < 0.05 ? Math.round(v) : v.toFixed(1)} mm`
  }
  if (meters >= 1e-6) {
    const v = meters * 1e6
    return `${v >= 10 || Math.abs(v - Math.round(v)) < 0.05 ? Math.round(v) : v.toFixed(1)} µm`
  }
  const v = meters * 1e9
  return `${v >= 10 || Math.abs(v - Math.round(v)) < 0.05 ? Math.round(v) : v.toFixed(1)} nm`
}

interface Sample {
  value: number
  selected: boolean
}

function buildLinearHistogram(
  samples: Sample[],
  min: number,
  max: number,
  binCount: number,
  tickStep: number,
  unit: string,
  hasSelection: boolean
): HistogramData {
  const width = (max - min) / binCount
  const counts = Array.from({ length: binCount }, () => 0)
  const selectedCounts = Array.from({ length: binCount }, () => 0)
  const values: number[] = []

  for (const s of samples) {
    values.push(s.value)
    const idx = Math.min(binCount - 1, Math.max(0, Math.floor((s.value - min) / width)))
    counts[idx]! += 1
    if (s.selected) selectedCounts[idx]! += 1
  }

  const bins: HistogramBin[] = counts.map((count, i) => {
    const bMin = min + i * width
    const bMax = min + (i + 1) * width
    const isMajorTick = bMin % tickStep === 0
    return {
      min: bMin,
      max: bMax,
      label: `${bMin}${unit} – ${bMax}${unit}`,
      ...(isMajorTick ? { tickLabel: `${bMin}${unit}` } : {}),
      count,
      ...(hasSelection ? { selectedCount: selectedCounts[i]! } : {}),
    }
  })

  return {
    bins,
    stats: computeStats(values),
    scale: 'linear',
  }
}

function buildLogHistogram(
  samples: Sample[],
  minExp: number,
  maxExp: number,
  binsPerDecade: number,
  formatVal: (v: number) => string,
  hasSelection: boolean,
  suffix = ''
): HistogramData {
  const binCount = Math.round((maxExp - minExp) * binsPerDecade)
  const counts = Array.from({ length: binCount }, () => 0)
  const selectedCounts = Array.from({ length: binCount }, () => 0)
  const values: number[] = []

  for (const s of samples) {
    if (s.value <= 0) continue
    values.push(s.value)
    const exp = Math.log10(s.value)
    const idx = Math.min(binCount - 1, Math.max(0, Math.floor((exp - minExp) * binsPerDecade)))
    counts[idx]! += 1
    if (s.selected) selectedCounts[idx]! += 1
  }

  const bins: HistogramBin[] = counts.map((count, i) => {
    const expMin = minExp + i / binsPerDecade
    const expMax = minExp + (i + 1) / binsPerDecade
    const bMin = 10 ** expMin
    const bMax = 10 ** expMax
    const isDecadeStart = i % binsPerDecade === 0
    const minStr = formatVal(bMin)
    const maxStr = formatVal(bMax)
    const prefix = i === 0 ? '≤ ' : ''
    const overflow = i === binCount - 1 ? '+' : ''
    return {
      min: bMin,
      max: bMax,
      label:
        i === 0
          ? `${prefix}${maxStr}${suffix} (from ${minStr}${suffix})`
          : `${minStr} – ${maxStr}${overflow}${suffix}`,
      ...(isDecadeStart ? { tickLabel: minStr } : {}),
      count,
      ...(hasSelection ? { selectedCount: selectedCounts[i]! } : {}),
    }
  })

  return {
    bins,
    stats: computeStats(values),
    scale: 'log10',
  }
}

export function computeHistogramsFromRows(
  rows: SpeciesMetricRow[],
  domain: Domain | 'all',
  filters: HistogramFilterParams
): HistogramsResponse {
  const sizeRanges = filters.sizeRanges ?? []
  const codingShareRanges = filters.codingShareRanges ?? []
  const geneDensityRanges = filters.geneDensityRanges ?? []
  const bpPerGeneRanges = filters.bpPerGeneRanges ?? []
  const genePctRanges = filters.genePctRanges ?? []
  const gcRanges = filters.gcRanges ?? []
  const biomassRanges = filters.biomassRanges ?? []
  const bodyLengthRanges = filters.bodyLengthRanges ?? []
  const lifespanRanges = filters.lifespanRanges ?? []

  const hasSelection =
    sizeRanges.length > 0 ||
    codingShareRanges.length > 0 ||
    geneDensityRanges.length > 0 ||
    bpPerGeneRanges.length > 0 ||
    genePctRanges.length > 0 ||
    gcRanges.length > 0 ||
    biomassRanges.length > 0 ||
    bodyLengthRanges.length > 0 ||
    lifespanRanges.length > 0

  function inAnyRange(val: number | null, ranges: NumericRange[]): boolean {
    if (!ranges.length) return true
    if (val == null) return false
    return ranges.some(r => val >= r.min && val <= r.max)
  }

  const genomeSizes: Sample[] = []
  const codingPercents: Sample[] = []
  const estimatedGenomeGenePcts: Sample[] = []
  const geneDensities: Sample[] = []
  const geneFootprints: Sample[] = []
  const gcValues: Sample[] = []
  const biomassValues: Sample[] = []
  const bodyLengthValues: Sample[] = []
  const lifespanValues: Sample[] = []

  for (const row of rows) {
    const size = row.genome_size_bp != null && row.genome_size_bp > 0 ? row.genome_size_bp : null
    const gc = row.gc_percent != null ? row.gc_percent : null
    const biomass = row.biomass_gtc != null && row.biomass_gtc > 0 ? row.biomass_gtc : null
    const bodyLength = row.body_length_m != null && row.body_length_m > 0 ? row.body_length_m : null
    const lifespan =
      row.lifespan_years != null && row.lifespan_years > 0 ? row.lifespan_years : null
    const codingPct =
      row.total_gene_count != null &&
      row.total_gene_count > 0 &&
      row.protein_coding_gene_count != null
        ? Math.min(100, Math.max(0, (row.protein_coding_gene_count * 100.0) / row.total_gene_count))
        : null
    const density =
      size != null && row.total_gene_count != null && row.total_gene_count > 0
        ? row.total_gene_count / (size / 1e6)
        : null
    const footprint =
      size != null && row.total_gene_count != null && row.total_gene_count > 0
        ? size / row.total_gene_count
        : null
    const estPct =
      size != null && row.total_gene_count != null && row.total_gene_count > 0
        ? Math.min(100, Math.max(0, ((row.total_gene_count * 1000) / size) * 100))
        : null

    const selected =
      !hasSelection ||
      (inAnyRange(size, sizeRanges) &&
        inAnyRange(codingPct, codingShareRanges) &&
        inAnyRange(density, geneDensityRanges) &&
        inAnyRange(footprint, bpPerGeneRanges) &&
        inAnyRange(estPct, genePctRanges) &&
        inAnyRange(gc, gcRanges) &&
        inAnyRange(biomass, biomassRanges) &&
        inAnyRange(bodyLength, bodyLengthRanges) &&
        inAnyRange(lifespan, lifespanRanges))

    if (size != null) genomeSizes.push({ value: size, selected })
    if (gc != null) gcValues.push({ value: gc, selected })
    if (codingPct != null) codingPercents.push({ value: codingPct, selected })
    if (density != null) geneDensities.push({ value: density, selected })
    if (footprint != null) geneFootprints.push({ value: footprint, selected })
    if (estPct != null) estimatedGenomeGenePcts.push({ value: estPct, selected })
    if (biomass != null) biomassValues.push({ value: biomass, selected })
    if (bodyLength != null) bodyLengthValues.push({ value: bodyLength, selected })
    if (lifespan != null) lifespanValues.push({ value: lifespan, selected })
  }

  return {
    domain,
    totalSpecies: rows.length,
    genomeSize: buildLogHistogram(genomeSizes, 2, 11, 3, formatBpCompact, hasSelection),
    codingGenePercent: buildLinearHistogram(codingPercents, 0, 100, 20, 20, '%', hasSelection),
    estimatedGenomeGenePct: buildLinearHistogram(
      estimatedGenomeGenePcts,
      0,
      100,
      20,
      20,
      '%',
      hasSelection
    ),
    geneDensity: buildLogHistogram(
      geneDensities,
      0,
      4,
      5,
      formatDensityCompact,
      hasSelection,
      ' genes/Mb'
    ),
    geneFootprint: buildLogHistogram(
      geneFootprints,
      2,
      6,
      5,
      formatBpCompact,
      hasSelection,
      '/gene'
    ),
    gcContent: buildLinearHistogram(gcValues, 0, 100, 25, 20, '%', hasSelection),
    biomass: buildLogHistogram(biomassValues, -10, 1, 2, formatGtCCompact, hasSelection, ' C'),
    bodyLength: buildLogHistogram(
      bodyLengthValues,
      -8,
      2,
      3,
      formatPhysicalLengthCompact,
      hasSelection
    ),
    lifespan: buildLogHistogram(lifespanValues, -2, 3, 5, formatLifespanCompact, hasSelection),
  }
}

function formatLifespanCompact(years: number): string {
  if (years >= 10) return `${Math.round(years)} yr`
  if (years >= 1) return `${years.toFixed(1).replace(/\.0$/, '')} yr`
  return `${Math.max(1, Math.round(years * 365))} d`
}

function formatLenLabel(bp: number): string {
  if (bp >= 1e6) return `${(bp / 1e6).toFixed(bp >= 1e7 ? 0 : 1)} Mb`
  if (bp >= 1e3) return `${(bp / 1e3).toFixed(bp >= 1e4 ? 0 : 1)} kb`
  return `${Math.round(bp)} bp`
}

export function buildGeneLengthHistogram(lengths: number[]): HistogramData {
  const minLog = 2
  const maxLog = 7
  const numBins = 20
  const step = (maxLog - minLog) / numBins

  const bins: HistogramBin[] = Array.from({ length: numBins }, (_, i) => {
    const l0 = minLog + i * step
    const l1 = l0 + step
    const min = Math.pow(10, l0)
    const max = Math.pow(10, l1)
    const isWholePower = Math.abs(l0 - Math.round(l0)) < 1e-6
    return {
      min,
      max,
      count: 0,
      label: `${formatLenLabel(min)} – ${formatLenLabel(max)}`,
      tickLabel: isWholePower ? formatLenLabel(min) : undefined,
    }
  })

  lengths.sort((a, b) => a - b)
  let sum = 0
  for (const len of lengths) {
    sum += len
    const logVal = Math.log10(Math.max(1, len))
    let idx = Math.floor((logVal - minLog) / step)
    if (idx < 0) idx = 0
    if (idx >= numBins) idx = numBins - 1
    bins[idx]!.count++
  }

  const n = lengths.length
  const mid = Math.floor(n / 2)
  const median =
    n === 0 ? null : n % 2 === 1 ? lengths[mid]! : (lengths[mid - 1]! + lengths[mid]!) / 2

  return {
    bins,
    stats: {
      count: n,
      min: n > 0 ? lengths[0]! : null,
      median: median != null ? Math.round(median) : null,
      mean: n > 0 ? Math.round(sum / n) : null,
      max: n > 0 ? lengths[n - 1]! : null,
    },
    scale: 'log10',
  }
}
