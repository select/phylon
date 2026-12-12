import { createGunzip } from 'node:zlib'
import { Readable } from 'node:stream'
import { createInterface } from 'node:readline'
import { createError, defineEventHandler, getQuery } from 'h3'
import { useGenomesDb } from '#server/utils/db'
import type { HistogramBin, HistogramData } from '#shared/types/genomes'

export interface SpeciesGeneLengthResponse {
  taxid: number
  available: boolean
  histogram: HistogramData | null
}

function formatLenLabel(bp: number): string {
  if (bp >= 1e6) return `${(bp / 1e6).toFixed(bp >= 1e7 ? 0 : 1)} Mb`
  if (bp >= 1e3) return `${(bp / 1e3).toFixed(bp >= 1e4 ? 0 : 1)} kb`
  return `${Math.round(bp)} bp`
}

function buildGeneLengthHistogram(lengths: number[]): HistogramData {
  // Log10 bins from 100 bp (10^2) to 10 Mb (10^7) across 20 bins (0.25 log10 step)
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

export default defineEventHandler(async (event): Promise<SpeciesGeneLengthResponse> => {
  const taxid = Number(getQuery(event).taxid)
  if (!Number.isSafeInteger(taxid) || taxid < 1) {
    throw createError({ statusCode: 400, statusMessage: 'taxid must be a positive integer' })
  }

  const db = useGenomesDb()
  db.exec(
    `CREATE TABLE IF NOT EXISTS gene_length_histograms (
      species_taxid INTEGER PRIMARY KEY,
      histogram_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`
  )

  const cached = db
    .prepare('SELECT histogram_json FROM gene_length_histograms WHERE species_taxid = ?')
    .get(taxid) as { histogram_json: string } | undefined

  if (cached) {
    return {
      taxid,
      available: true,
      histogram: JSON.parse(cached.histogram_json) as HistogramData,
    }
  }

  const row = db.prepare('SELECT ftp_path FROM species WHERE species_taxid = ?').get(taxid) as
    | { ftp_path: string | null }
    | undefined

  if (!row?.ftp_path) {
    return { taxid, available: false, histogram: null }
  }

  const trimmed = row.ftp_path.replace(/\/+$/, '')
  const dirName = trimmed.split('/').pop()
  if (!dirName) {
    return { taxid, available: false, histogram: null }
  }

  const featureUrl = `${trimmed.replace(/^ftp:\/\//, 'https://')}/${dirName}_feature_table.txt.gz`

  try {
    const res = await fetch(featureUrl, { signal: AbortSignal.timeout(15_000) })
    if (!res.ok || !res.body) {
      return { taxid, available: false, histogram: null }
    }

    const nodeStream = Readable.fromWeb(res.body as Parameters<typeof Readable.fromWeb>[0])
    const gunzip = createGunzip()
    const rl = createInterface({
      input: nodeStream.pipe(gunzip),
      crlfDelay: Infinity,
    })

    const lengths: number[] = []
    let startIdx = 7
    let endIdx = 8
    let featureIdx = 0

    for await (const line of rl) {
      if (line.startsWith('#')) {
        const cols = line.slice(1).trim().split('\t')
        const fIdx = cols.indexOf('feature')
        const sIdx = cols.indexOf('start')
        const eIdx = cols.indexOf('end')
        if (fIdx >= 0) featureIdx = fIdx
        if (sIdx >= 0) startIdx = sIdx
        if (eIdx >= 0) endIdx = eIdx
        continue
      }
      const cols = line.split('\t')
      if (cols[featureIdx] !== 'gene') continue
      const start = Number(cols[startIdx])
      const end = Number(cols[endIdx])
      if (Number.isFinite(start) && Number.isFinite(end) && end >= start) {
        const len = end - start + 1
        if (len > 0) lengths.push(len)
      }
    }

    if (!lengths.length) {
      return { taxid, available: false, histogram: null }
    }

    const histogram = buildGeneLengthHistogram(lengths)
    db.prepare(
      `INSERT OR REPLACE INTO gene_length_histograms (species_taxid, histogram_json, updated_at)
       VALUES (?, ?, datetime('now'))`
    ).run(taxid, JSON.stringify(histogram))

    return { taxid, available: true, histogram }
  } catch {
    return { taxid, available: false, histogram: null }
  }
})
