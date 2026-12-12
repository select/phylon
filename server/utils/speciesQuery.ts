import type Database from 'better-sqlite3'
import { DOMAIN_GROUPS, DOMAIN_SQL } from '#server/utils/db'
import { SPECIES_SORT_KEYS, isDomain } from '#shared/types/genomes'
import type { SortDir, SpeciesSortKey } from '#shared/types/genomes'

export function parseExcludeOutliers(raw: unknown): boolean {
  const val = (Array.isArray(raw) ? raw[0] : raw)?.toString().trim().toLowerCase()
  return val === '1' || val === 'true'
}

export function parseCladeTaxid(raw: unknown): number | null {
  const val = Number(Array.isArray(raw) ? raw[0] : raw)
  return Number.isSafeInteger(val) && val > 1 ? val : null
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

export function applyOutlierCutoff(
  db: Database.Database,
  whereSql: string,
  params: (string | number)[]
): { whereSql: string; params: (string | number)[]; cutoffBp: number | null } {
  const baseWhere = whereSql ? `${whereSql} AND genome_size_bp > 0` : 'WHERE genome_size_bp > 0'

  const domainCounts = db
    .prepare(`SELECT ${DOMAIN_SQL} AS dom, COUNT(*) AS cnt FROM species ${baseWhere} GROUP BY dom`)
    .all(...params) as { dom: string; cnt: number }[]

  const totalCnt = domainCounts.reduce((sum, r) => sum + r.cnt, 0)
  if (totalCnt < 20) {
    return { whereSql, params, cutoffBp: null }
  }

  let cutoffBp: number | null = null
  if (domainCounts.length <= 1) {
    const offset = Math.max(0, Math.floor(totalCnt * 0.95) - 1)
    const row = db
      .prepare(
        `SELECT genome_size_bp FROM species ${baseWhere} ORDER BY genome_size_bp ASC LIMIT 1 OFFSET ?`
      )
      .get(...params, offset) as { genome_size_bp: number } | undefined
    cutoffBp = row?.genome_size_bp ?? null
  } else {
    // When spanning multiple domains (e.g. Life), use the largest per-domain P95 so
    // small-genome domains (Bacteria/Viruses) do not truncate normal Eukaryote genomes.
    const stmt = db.prepare(
      `SELECT genome_size_bp FROM species ${baseWhere} AND (${DOMAIN_SQL}) = ? ORDER BY genome_size_bp ASC LIMIT 1 OFFSET ?`
    )
    for (const d of domainCounts) {
      if (d.cnt < 20) continue
      const offset = Math.max(0, Math.floor(d.cnt * 0.95) - 1)
      const row = stmt.get(...params, d.dom, offset) as { genome_size_bp: number } | undefined
      if (row && (cutoffBp == null || row.genome_size_bp > cutoffBp)) {
        cutoffBp = row.genome_size_bp
      }
    }
  }

  if (cutoffBp == null) {
    return { whereSql, params, cutoffBp: null }
  }
  const nextWhere = whereSql ? `${whereSql} AND genome_size_bp <= ?` : 'WHERE genome_size_bp <= ?'
  return {
    whereSql: nextWhere,
    params: [...params, cutoffBp],
    cutoffBp,
  }
}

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
  ncbi_url,
  wikipedia_id,
  wikipedia_source
`

const REST_PCT_SQL =
  'CASE WHEN genome_size_bp > 0 AND total_gene_count IS NOT NULL THEN MAX(0.0, 100.0 - MIN(100.0, total_gene_count * 100000.0 / genome_size_bp)) ELSE NULL END'

const REST_BP_SQL =
  'CASE WHEN genome_size_bp IS NOT NULL AND total_gene_count IS NOT NULL THEN MAX(0, genome_size_bp - total_gene_count * 1000) ELSE NULL END'

const IS_EUKARYOTE_SQL =
  "ncbi_group IN ('fungi', 'invertebrate', 'plant', 'protozoa', 'vertebrate_mammalian', 'vertebrate_other')"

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

export function buildSpeciesWhere(
  q: string,
  domainRaw: unknown,
  options?: {
    includeDomain?: boolean
    cladeTaxid?: number | null
    histogramFilters?: HistogramFilterParams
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
  }

  return {
    whereSql: where.length ? `WHERE ${where.join(' AND ')}` : '',
    params,
  }
}
