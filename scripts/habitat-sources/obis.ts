import type {
  GeoJsonMultiPolygon,
  GeoJsonPolygon,
  HabitatRangeFeature,
  HabitatRealm,
  LinearRing,
  TaxonMatchMethod,
} from '#shared/types/habitats'
import { HABITAT_SOURCES, formatHabitatCitation } from '../../app/utils/habitatSources'
import { cachedFetchJson, obisLimiter, todayIsoDate } from './cache'
import { unionPolygons } from './geometry'
import type { AdapterResult, SpeciesTarget } from './types'

interface ObisTaxonRecord {
  taxonID: number
  scientificName: string
  ncbi_id?: number
  is_marine?: boolean
  is_brackish?: boolean
  is_freshwater?: boolean
  is_terrestrial?: boolean
  taxonomicStatus?: string
}

interface ObisTaxonResponse {
  results?: ObisTaxonRecord[]
}

interface ObisGridFeature {
  type: 'Feature'
  properties: { n?: number }
  geometry: GeoJsonPolygon | GeoJsonMultiPolygon
}

interface ObisGridResponse {
  type: 'FeatureCollection'
  features?: ObisGridFeature[]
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

function pruneObisSingletons(
  cells: Array<{ rings: LinearRing[]; count: number; center: [number, number] }>,
  totalOccurrences: number
) {
  if (totalOccurrences < 50 || cells.length <= 5) return cells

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

export async function lookupObisTaxon(
  species: SpeciesTarget,
  refreshCache = false
): Promise<{ record: ObisTaxonRecord; matchMethod: TaxonMatchMethod } | null> {
  const parts = species.scientific_name.trim().split(/\s+/)
  if (parts.length < 2) return null
  const binomial = `${parts[0]} ${parts[1]}`

  const data = await cachedFetchJson<ObisTaxonResponse>(
    'obis-taxon',
    `${species.species_taxid}`,
    `https://api.obis.org/v3/taxon/${encodeURIComponent(binomial)}`,
    { limiter: obisLimiter, allow404: true, refreshCache }
  )

  const results = data?.results ?? []
  if (results.length === 0) return null

  const byNcbi = results.find(r => r.ncbi_id === species.species_taxid)
  if (byNcbi) return { record: byNcbi, matchMethod: 'ncbi_taxid' }

  const exact = results.find(r => r.scientificName.toLowerCase() === binomial.toLowerCase())
  if (exact) return { record: exact, matchMethod: 'exact_binomial' }

  return { record: results[0]!, matchMethod: 'synonym_accepted' }
}

export async function fetchObisRange(
  species: SpeciesTarget,
  refreshCache = false
): Promise<AdapterResult | null> {
  const lookup = await lookupObisTaxon(species, refreshCache)
  if (!lookup) return null

  const { record, matchMethod } = lookup
  const grid = await cachedFetchJson<ObisGridResponse>(
    'obis-grid',
    `${species.species_taxid}_${record.taxonID}`,
    `https://api.obis.org/v3/occurrence/grid/3?taxonid=${record.taxonID}`,
    { limiter: obisLimiter, allow404: true, refreshCache }
  )

  const rawFeatures = grid?.features ?? []
  if (rawFeatures.length === 0) return null

  const cells: Array<{ rings: LinearRing[]; count: number; center: [number, number] }> = []
  let totalOccurrences = 0

  for (const f of rawFeatures) {
    const count = f.properties?.n ?? 1
    const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates
    for (const rings of polys) {
      if (rings.length === 0 || rings[0]!.length < 4) continue
      const center = cellCenter(rings[0]!)
      // Exclude null island (0,0)
      if (Math.abs(center[0]) < 1.5 && Math.abs(center[1]) < 1.5) continue
      totalOccurrences += count
      cells.push({ rings, count, center })
    }
  }

  if (cells.length === 0) return null

  const filteredCells = pruneObisSingletons(cells, totalOccurrences)
  const dissolved = unionPolygons(filteredCells.map(c => c.rings))
  if (dissolved.length === 0) return null

  const realms: HabitatRealm[] = []
  if (record.is_marine) realms.push('marine')
  if (record.is_brackish) realms.push('brackish')
  if (record.is_freshwater) realms.push('freshwater')
  if (record.is_terrestrial) realms.push('terrestrial')
  if (realms.length === 0) realms.push('marine')

  const ref = HABITAT_SOURCES['obis-v3']
  const feature: HabitatRangeFeature = {
    type: 'Feature',
    properties: {
      presence: 'native',
      origin: 'native',
      sourceId: 'obis-v3',
      geometryKind: 'occurrence_grid',
    },
    geometry:
      dissolved.length === 1
        ? { type: 'Polygon', coordinates: dissolved[0]! }
        : { type: 'MultiPolygon', coordinates: dissolved },
  }

  return {
    features: [feature],
    realms,
    occurrenceCount: totalOccurrences,
    quality: 'approximate',
    provenance: {
      sourceId: 'obis-v3',
      role: 'range',
      sourceName: ref.name,
      shortLabel: ref.shortLabel,
      sourceUrl: `https://obis.org/taxon/${record.taxonID}`,
      license: ref.license,
      licenseUrl: ref.licenseUrl,
      datasetVersion: ref.datasetVersion,
      fetchedAt: todayIsoDate(),
      matchMethod,
      externalTaxonKey: String(record.taxonID),
      matchedName: record.scientificName,
      granularity: 'OBIS geohash-3 (~1.4° × 1.4°)',
      citation: formatHabitatCitation('obis-v3', record.scientificName, String(record.taxonID)),
      recordCount: totalOccurrences,
      notes: `${filteredCells.length} geohash-3 cells (${totalOccurrences.toLocaleString()} occurrences)`,
    },
  }
}
