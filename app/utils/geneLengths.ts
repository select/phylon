import type { SpeciesGeneLengthResponse } from '#shared/types/worker'
import { buildGeneLengthHistogram } from '#shared/utils/speciesSql'

const GENE_LENGTHS_CACHE_NAME = 'tree-of-life-gene-lengths-v1'

/**
 * Fetch and bin gene lengths directly in the browser from an NCBI
 * `*_feature_table.txt.gz` file, caching computed histograms in Cache API.
 */
export async function fetchGeneLengths(
  taxid: number,
  ftpPath: string | null
): Promise<SpeciesGeneLengthResponse> {
  if (!ftpPath) {
    return { taxid, available: false, histogram: null }
  }

  const trimmed = ftpPath.replace(/\/+$/, '')
  const dirName = trimmed.split('/').pop()
  if (!dirName) {
    return { taxid, available: false, histogram: null }
  }

  const httpsBase = trimmed.replace(/^ftp:\/\//, 'https://')
  const featureUrl = `${httpsBase}/${dirName}_feature_table.txt.gz`

  const cache =
    typeof caches !== 'undefined'
      ? await caches.open(GENE_LENGTHS_CACHE_NAME).catch(() => null)
      : null

  if (cache) {
    const cached = await cache.match(featureUrl).catch(() => undefined)
    if (cached) {
      const parsed = (await cached.json().catch(() => null)) as SpeciesGeneLengthResponse | null
      if (parsed && parsed.taxid === taxid && parsed.available && parsed.histogram) {
        return parsed
      }
    }
  }

  try {
    const res = await fetch(featureUrl, { signal: AbortSignal.timeout(15_000) })
    if (!res.ok || !res.body) {
      return { taxid, available: false, histogram: null }
    }

    const decompressed = res.body.pipeThrough(new DecompressionStream('gzip'))
    const reader = decompressed.getReader()
    const decoder = new TextDecoder()
    let buffer = ''

    const lengths: number[] = []
    let startIdx = 7
    let endIdx = 8
    let featureIdx = 0

    const processLine = (rawLine: string) => {
      const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine
      if (!line) return
      if (line.startsWith('#')) {
        const cols = line.slice(1).trim().split('\t')
        const fIdx = cols.indexOf('feature')
        const sIdx = cols.indexOf('start')
        const eIdx = cols.indexOf('end')
        if (fIdx >= 0) featureIdx = fIdx
        if (sIdx >= 0) startIdx = sIdx
        if (eIdx >= 0) endIdx = eIdx
        return
      }
      const cols = line.split('\t')
      if (cols[featureIdx] !== 'gene') return
      const start = Number(cols[startIdx])
      const end = Number(cols[endIdx])
      if (Number.isFinite(start) && Number.isFinite(end) && end >= start) {
        const len = end - start + 1
        if (len > 0) lengths.push(len)
      }
    }

    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      let nlIdx = buffer.indexOf('\n')
      while (nlIdx !== -1) {
        processLine(buffer.slice(0, nlIdx))
        buffer = buffer.slice(nlIdx + 1)
        nlIdx = buffer.indexOf('\n')
      }
    }

    buffer += decoder.decode()
    if (buffer) {
      processLine(buffer)
    }

    if (!lengths.length) {
      return { taxid, available: false, histogram: null }
    }

    const result: SpeciesGeneLengthResponse = {
      taxid,
      available: true,
      histogram: buildGeneLengthHistogram(lengths),
    }

    if (cache) {
      await cache
        .put(
          featureUrl,
          new Response(JSON.stringify(result), {
            headers: { 'Content-Type': 'application/json' },
          })
        )
        .catch(() => {})
    }

    return result
  } catch {
    return { taxid, available: false, histogram: null }
  }
}
