import { defineEventHandler, getQuery } from 'h3'
import { useGenomesDb } from '#server/utils/db'
import {
  applyOutlierCutoff,
  buildSpeciesWhere,
  parseCladeTaxid,
  parseExcludeOutliers,
  parseNumericRanges,
} from '#server/utils/speciesQuery'
import type { NumericRange } from '#server/utils/speciesQuery'
import { DOMAINS } from '#shared/types/genomes'
import type {
  Domain,
  HistogramBin,
  HistogramData,
  HistogramsResponse,
  HistogramStats,
} from '#shared/types/genomes'

interface SpeciesMetricRow {
  genome_size_bp: number | null
  gc_percent: number | null
  total_gene_count: number | null
  protein_coding_gene_count: number | null
}

function parseDomainParam(raw: unknown): Domain | 'all' {
  const value = (Array.isArray(raw) ? raw[0] : raw)?.toString().trim().toLowerCase()
  if (!value || value === 'all') return 'all'
  const matched = DOMAINS.find(d => d.toLowerCase() === value)
  return matched ?? 'all'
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

export default defineEventHandler((event): HistogramsResponse => {
  const query = getQuery(event)
  const domain = parseDomainParam(query.domain)
  const q = (Array.isArray(query.q) ? query.q[0] : query.q)?.toString().trim() ?? ''
  const cladeTaxid = parseCladeTaxid(query.clade)
  const excludeOutliers = parseExcludeOutliers(query.excludeOutliers)

  // Normalize the (case-insensitive) domain param to its canonical name for buildSpeciesWhere.
  const base = buildSpeciesWhere(q, domain === 'all' ? undefined : domain, { cladeTaxid })
  const db = useGenomesDb()
  const { whereSql, params } = excludeOutliers
    ? applyOutlierCutoff(db, base.whereSql, base.params)
    : base

  const rows = db
    .prepare(
      `SELECT genome_size_bp, gc_percent, total_gene_count, protein_coding_gene_count
       FROM species ${whereSql}`
    )
    .all(...params) as SpeciesMetricRow[]

  const sizeRanges = parseNumericRanges(query.sizeRanges)
  const codingShareRanges = parseNumericRanges(query.codingShareRanges)
  const geneDensityRanges = parseNumericRanges(query.geneDensityRanges)
  const bpPerGeneRanges = parseNumericRanges(query.bpPerGeneRanges)
  const genePctRanges = parseNumericRanges(query.genePctRanges)
  const gcRanges = parseNumericRanges(query.gcRanges)
  const hasSelection =
    sizeRanges.length > 0 ||
    codingShareRanges.length > 0 ||
    geneDensityRanges.length > 0 ||
    bpPerGeneRanges.length > 0 ||
    genePctRanges.length > 0 ||
    gcRanges.length > 0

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

  for (const row of rows) {
    const size = row.genome_size_bp != null && row.genome_size_bp > 0 ? row.genome_size_bp : null
    const gc = row.gc_percent != null ? row.gc_percent : null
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
        inAnyRange(gc, gcRanges))

    if (size != null) genomeSizes.push({ value: size, selected })
    if (gc != null) gcValues.push({ value: gc, selected })
    if (codingPct != null) codingPercents.push({ value: codingPct, selected })
    if (density != null) geneDensities.push({ value: density, selected })
    if (footprint != null) geneFootprints.push({ value: footprint, selected })
    if (estPct != null) estimatedGenomeGenePcts.push({ value: estPct, selected })
  }

  return {
    domain,
    totalSpecies: rows.length,
    // 10^2 (100 bp) to 10^11 (100 Gb), 3 bins per decade = 27 bins
    genomeSize: buildLogHistogram(genomeSizes, 2, 11, 3, formatBpCompact, hasSelection),
    // 0% to 100%, 20 bins (5% each)
    codingGenePercent: buildLinearHistogram(codingPercents, 0, 100, 20, 20, '%', hasSelection),
    // 0% to 100%, 20 bins (5% each) assuming ~1,000 bp coding sequence per gene
    estimatedGenomeGenePct: buildLinearHistogram(
      estimatedGenomeGenePcts,
      0,
      100,
      20,
      20,
      '%',
      hasSelection
    ),
    // 1 to 10,000+ genes/Mb, 5 bins per decade = 20 bins
    geneDensity: buildLogHistogram(
      geneDensities,
      0,
      4,
      5,
      formatDensityCompact,
      hasSelection,
      ' genes/Mb'
    ),
    // 100 bp to 1 Mb+, 5 bins per decade = 20 bins
    geneFootprint: buildLogHistogram(
      geneFootprints,
      2,
      6,
      5,
      formatBpCompact,
      hasSelection,
      '/gene'
    ),
    // 0% to 100%, 25 bins (4% each)
    gcContent: buildLinearHistogram(gcValues, 0, 100, 25, 20, '%', hasSelection),
  }
})
