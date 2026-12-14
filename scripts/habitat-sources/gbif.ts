import { VectorTile } from '@mapbox/vector-tile'
import { PbfReader } from 'pbf'
import type { HabitatRangeFeature, LinearRing, TaxonMatchMethod } from '#shared/types/habitats'
import { HABITAT_SOURCES, formatHabitatCitation } from '../../app/utils/habitatSources'
import { cachedFetchBuffer, cachedFetchJson, gbifLimiter, todayIsoDate } from './cache'
import { clampLat, clampLon, unionPolygons } from './geometry'
import type { AdapterResult, SpeciesTarget } from './types'

interface GbifSpeciesMatch {
  usageKey?: number
  acceptedUsageKey?: number
  scientificName?: string
  canonicalName?: string
  matchType?: 'EXACT' | 'FUZZY' | 'HIGHERRANK' | 'NONE'
  status?: 'ACCEPTED' | 'SYNONYM' | 'DOUBTFUL'
  confidence?: number
  kingdom?: string
}

interface GbifFacetCount {
  name: string
  count: number
}

interface GbifSearchSummary {
  count?: number
  facets?: Array<{
    field: string
    counts: GbifFacetCount[]
  }>
}

function mvtPointToLonLat(
  px: number,
  py: number,
  tileX: number,
  tileY: number,
  zoom: number,
  extent: number
): [number, number] {
  const worldSize = extent * (1 << zoom)
  const worldX = tileX * extent + px
  const worldY = tileY * extent + py
  const lon = clampLon((worldX / worldSize) * 360 - 180)
  const n = Math.PI - (2 * Math.PI * worldY) / worldSize
  const lat = clampLat((Math.atan(Math.sinh(n)) * 180) / Math.PI)
  return [lon, lat]
}

function cellCenter(ring: LinearRing): [number, number] {
  let sx = 0
  let sy = 0
  const n = Math.max(1, ring.length - 1)
  for (let i = 0; i < n; i++) {
    sx += ring[i]![0]
    sy += ring[i]![1]
  }
  return [sx / n, sy / n]
}

function pruneSingletons(
  cells: Array<{ ring: LinearRing; count: number; center: [number, number] }>,
  totalCount: number
) {
  if (totalCount < 50 || cells.length <= 5) return cells

  return cells.filter((cell, idx) => {
    if (cell.count > 1) return true
    const [cx, cy] = cell.center
    for (let j = 0; j < cells.length; j++) {
      if (j === idx) continue
      const [ox, oy] = cells[j]!.center
      if (Math.abs(cx - ox) <= 3.0 && Math.abs(cy - oy) <= 3.0) {
        return true
      }
    }
    return false
  })
}

export async function fetchGbifRange(
  species: SpeciesTarget,
  refreshCache = false
): Promise<AdapterResult | null> {
  const parts = species.scientific_name.trim().split(/\s+/)
  if (parts.length < 2) return null
  const binomial = `${parts[0]} ${parts[1]}`

  const kingdomParam = species.kingdom ? `&kingdom=${encodeURIComponent(species.kingdom)}` : ''
  const match = await cachedFetchJson<GbifSpeciesMatch>(
    'gbif-match',
    `${species.species_taxid}`,
    `https://api.gbif.org/v1/species/match?name=${encodeURIComponent(binomial)}${kingdomParam}`,
    { limiter: gbifLimiter, refreshCache }
  )

  if (!match || !match.usageKey || match.matchType === 'NONE' || match.matchType === 'HIGHERRANK') {
    return null
  }
  if (match.matchType === 'FUZZY' && (match.confidence ?? 0) < 95) {
    return null
  }

  const usageKey = match.acceptedUsageKey ?? match.usageKey
  const matchMethod: TaxonMatchMethod =
    match.matchType === 'FUZZY'
      ? 'fuzzy_backbone'
      : match.status === 'SYNONYM' || match.acceptedUsageKey
        ? 'synonym_accepted'
        : 'exact_binomial'

  const wildParams =
    'basisOfRecord=HUMAN_OBSERVATION&basisOfRecord=MACHINE_OBSERVATION&basisOfRecord=OBSERVATION&hasGeospatialIssue=false'
  const wildSearch = await cachedFetchJson<GbifSearchSummary>(
    'gbif-search',
    `${species.species_taxid}_wild`,
    `https://api.gbif.org/v1/occurrence/search?taxonKey=${usageKey}&limit=0&facet=country&facetLimit=50&${wildParams}`,
    { limiter: gbifLimiter, refreshCache }
  )

  let basisParams = wildParams
  let searchSummary = wildSearch
  const wildCount = wildSearch?.count ?? 0

  if (wildCount < 50) {
    const withSpecimensParams = `${wildParams}&basisOfRecord=PRESERVED_SPECIMEN`
    const specimenSearch = await cachedFetchJson<GbifSearchSummary>(
      'gbif-search',
      `${species.species_taxid}_specimens`,
      `https://api.gbif.org/v1/occurrence/search?taxonKey=${usageKey}&limit=0&facet=country&facetLimit=50&${withSpecimensParams}`,
      { limiter: gbifLimiter, refreshCache }
    )
    if ((specimenSearch?.count ?? 0) > wildCount) {
      basisParams = withSpecimensParams
      searchSummary = specimenSearch
    }
  }

  const totalCount = searchSummary?.count ?? 0
  if (totalCount === 0) return null

  const countries = (searchSummary?.facets?.find(f => f.field === 'country')?.counts ?? [])
    .slice(0, 40)
    .map(c => c.name)

  const zoom = 1
  const tileCoords: Array<[number, number]> = [
    [0, 0],
    [1, 0],
    [0, 1],
    [1, 1],
  ]

  const cells: Array<{ ring: LinearRing; count: number; center: [number, number] }> = []

  const tileBuffers = await Promise.all(
    tileCoords.map(([x, y]) =>
      cachedFetchBuffer(
        'gbif-mvt',
        `${species.species_taxid}_${usageKey}_z${zoom}_${x}_${y}`,
        `https://api.gbif.org/v2/map/occurrence/density/${zoom}/${x}/${y}.mvt?taxonKey=${usageKey}&bin=hex&hexPerTile=45&${basisParams}`,
        { limiter: gbifLimiter, allow404: true, refreshCache }
      ).then(buf => ({ x, y, buf }))
    )
  )

  for (const { x, y, buf } of tileBuffers) {
    if (!buf || buf.length === 0) continue
    const vt = new VectorTile(new PbfReader(buf))
    const layer = vt.layers.occurrence
    if (!layer) continue

    for (let i = 0; i < layer.length; i++) {
      const feat = layer.feature(i)
      // Feature type 3 = Polygon in MVT spec
      if (feat.type !== 3) continue
      const count = Number(feat.properties.total ?? 1)
      const geom = feat.loadGeometry()
      const outer = geom[0]
      if (!outer || outer.length < 3) continue

      const ring: LinearRing = outer.map(pt =>
        mvtPointToLonLat(pt.x, pt.y, x, y, zoom, feat.extent)
      )
      const first = ring[0]!
      const last = ring[ring.length - 1]!
      if (first[0] !== last[0] || first[1] !== last[1]) {
        ring.push([first[0], first[1]])
      }
      const center = cellCenter(ring)
      if (Math.abs(center[0]) < 1.5 && Math.abs(center[1]) < 1.5) continue
      cells.push({ ring, count, center })
    }
  }

  if (cells.length === 0) return null

  const filteredCells = pruneSingletons(cells, totalCount)
  const dissolved = unionPolygons(filteredCells.map(c => [c.ring]))
  if (dissolved.length === 0) return null

  const ref = HABITAT_SOURCES['gbif-v2']
  const matchedName = match.canonicalName ?? match.scientificName ?? binomial
  const feature: HabitatRangeFeature = {
    type: 'Feature',
    properties: {
      presence: 'native',
      origin: 'native',
      sourceId: 'gbif-v2',
      geometryKind: 'occurrence_grid',
    },
    geometry:
      dissolved.length === 1
        ? { type: 'Polygon', coordinates: dissolved[0]! }
        : { type: 'MultiPolygon', coordinates: dissolved },
  }

  return {
    features: [feature],
    countries: countries.length > 0 ? countries : undefined,
    occurrenceCount: totalCount,
    quality: 'approximate',
    provenance: {
      sourceId: 'gbif-v2',
      role: 'range',
      sourceName: ref.name,
      shortLabel: ref.shortLabel,
      sourceUrl: `https://www.gbif.org/species/${usageKey}`,
      license: ref.license,
      licenseUrl: ref.licenseUrl,
      datasetVersion: ref.datasetVersion,
      fetchedAt: todayIsoDate(),
      matchMethod,
      externalTaxonKey: String(usageKey),
      matchedName,
      granularity: 'GBIF MVT z=1 hex (~1.8°), wild-only basisOfRecord',
      citation: formatHabitatCitation('gbif-v2', matchedName, String(usageKey)),
      recordCount: totalCount,
      notes: `${filteredCells.length} hex cells (${totalCount.toLocaleString()} wild/filtered occurrences)`,
    },
  }
}
