import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { createInterface } from 'node:readline'
import type {
  GeoJsonMultiPolygon,
  GeoJsonPolygon,
  HabitatRangeFeature,
  LinearRing,
  TaxonMatchMethod,
} from '#shared/types/habitats'
import { HABITAT_SOURCES, formatHabitatCitation } from '../../app/utils/habitatSources'
import { ensureBulkFile, todayIsoDate } from './cache'
import { unionPolygons } from './geometry'
import type { AdapterResult, SpeciesTarget } from './types'

const WCVP_ZIP_URL = 'https://sftp.kew.org/pub/data-repositories/WCVP/wcvp.zip'
const TDWG_L3_URL = 'https://raw.githubusercontent.com/tdwg/wgsrpd/master/geojson/level3.geojson'

interface TdwgFeature {
  code: string
  name: string
  polygons: LinearRing[][]
}

interface WcvpTaxonMatch {
  acceptedId: string
  matchedName: string
  matchMethod: TaxonMatchMethod
  nativeCodes: Set<string>
  introducedCodes: Set<string>
}

const tdwgByCode = new Map<string, TdwgFeature>()
const wcvpMatchesByBinomial = new Map<string, WcvpTaxonMatch>()
let preloaded = false

async function streamZipCsv(
  zipPath: string,
  entryName: string,
  onLine: (cols: string[], headerIndex: Map<string, number>) => void
): Promise<void> {
  const child = spawn('unzip', ['-p', zipPath, entryName], { stdio: ['ignore', 'pipe', 'pipe'] })
  let stderr = ''
  child.stderr.on('data', chunk => {
    stderr += chunk.toString()
  })

  const rl = createInterface({ input: child.stdout, crlfDelay: Infinity })
  let headerIndex: Map<string, number> | null = null

  for await (const line of rl) {
    if (!line) continue
    const cols = line.split('|')
    if (!headerIndex) {
      headerIndex = new Map()
      for (let i = 0; i < cols.length; i++) {
        headerIndex.set(cols[i]!.trim().replace(/^"|"$/g, ''), i)
      }
      continue
    }
    onLine(cols, headerIndex)
  }

  await new Promise<void>((resolvePromise, rejectPromise) => {
    child.on('close', code => {
      if (code === 0) resolvePromise()
      else rejectPromise(new Error(`unzip -p ${entryName} exited with code ${code}: ${stderr}`))
    })
  })
}

export async function preloadWcvpTdwg(
  targetPlantNames: Set<string>,
  refreshCache = false
): Promise<void> {
  if (preloaded || targetPlantNames.size === 0) return

  const [tdwgPath, wcvpZipPath] = await Promise.all([
    ensureBulkFile('tdwg-level3.geojson', TDWG_L3_URL, 'TDWG WGSRPD Level 3 GeoJSON', refreshCache),
    ensureBulkFile('wcvp.zip', WCVP_ZIP_URL, 'Kew WCVP bulk zip (88 MB)', refreshCache),
  ])

  const gj = JSON.parse(readFileSync(tdwgPath, 'utf8')) as {
    features: Array<{
      properties: { LEVEL3_COD: string; LEVEL3_NAM: string }
      geometry: GeoJsonPolygon | GeoJsonMultiPolygon
    }>
  }

  for (const f of gj.features) {
    const code = f.properties.LEVEL3_COD
    const name = f.properties.LEVEL3_NAM
    const polygons =
      f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates
    tdwgByCode.set(code, { code, name, polygons })
  }

  const normalizedTargets = new Set<string>()
  for (const name of targetPlantNames) {
    normalizedTargets.add(name.trim().toLowerCase())
  }

  const candidateMatches = new Map<
    string,
    { acceptedId: string; matchedName: string; matchMethod: TaxonMatchMethod; isAccepted: boolean }
  >()

  await streamZipCsv(wcvpZipPath, 'wcvp_names.csv', (cols, idx) => {
    const taxonRank = cols[idx.get('taxon_rank') ?? -1] ?? ''
    if (taxonRank !== 'Species') return

    const taxonName = (cols[idx.get('taxon_name') ?? -1] ?? '').trim()
    const key = taxonName.toLowerCase()
    if (!normalizedTargets.has(key)) return

    const taxonStatus = cols[idx.get('taxon_status') ?? -1] ?? ''
    const plantNameId = cols[idx.get('plant_name_id') ?? -1] ?? ''
    const acceptedId = (cols[idx.get('accepted_plant_name_id') ?? -1] ?? '') || plantNameId

    const isAccepted = taxonStatus === 'Accepted'
    const existing = candidateMatches.get(key)
    if (existing && existing.isAccepted && !isAccepted) return

    candidateMatches.set(key, {
      acceptedId,
      matchedName: taxonName,
      matchMethod: isAccepted ? 'exact_binomial' : 'synonym_accepted',
      isAccepted,
    })
  })

  const byAcceptedId = new Map<string, WcvpTaxonMatch[]>()
  for (const [key, m] of candidateMatches.entries()) {
    const rec: WcvpTaxonMatch = {
      acceptedId: m.acceptedId,
      matchedName: m.matchedName,
      matchMethod: m.matchMethod,
      nativeCodes: new Set(),
      introducedCodes: new Set(),
    }
    wcvpMatchesByBinomial.set(key, rec)
    const list = byAcceptedId.get(m.acceptedId) ?? []
    list.push(rec)
    byAcceptedId.set(m.acceptedId, list)
  }

  if (byAcceptedId.size > 0) {
    await streamZipCsv(wcvpZipPath, 'wcvp_distribution.csv', (cols, idx) => {
      const plantNameId = cols[idx.get('plant_name_id') ?? -1] ?? ''
      const matches = byAcceptedId.get(plantNameId)
      if (!matches) return

      const codeL3 = (cols[idx.get('area_code_l3') ?? -1] ?? '').trim()
      if (!codeL3 || !tdwgByCode.has(codeL3)) return

      const doubtful = cols[idx.get('location_doubtful') ?? -1] ?? '0'
      const extinct = cols[idx.get('extinct') ?? -1] ?? '0'
      if (doubtful === '1' || extinct === '1') return

      const introduced = cols[idx.get('introduced') ?? -1] ?? '0'
      for (const m of matches) {
        if (introduced === '1') m.introducedCodes.add(codeL3)
        else m.nativeCodes.add(codeL3)
      }
    })
  }

  preloaded = true
  console.log(
    `[wcvp] Indexed ${tdwgByCode.size} TDWG L3 regions; matched ${wcvpMatchesByBinomial.size} target plant species.`
  )
}

function buildUnionFeature(
  codes: Set<string>,
  presence: 'native' | 'introduced',
  origin: 'native' | 'introduced'
): HabitatRangeFeature | null {
  if (codes.size === 0) return null
  const inputPolys: LinearRing[][] = []
  for (const code of codes) {
    const feat = tdwgByCode.get(code)
    if (feat) inputPolys.push(...feat.polygons)
  }
  const merged = unionPolygons(inputPolys)
  if (merged.length === 0) return null

  return {
    type: 'Feature',
    properties: {
      presence,
      origin,
      sourceId: 'kew-wcvp-tdwg',
      geometryKind: 'region_polygon',
    },
    geometry:
      merged.length === 1
        ? { type: 'Polygon', coordinates: merged[0]! }
        : { type: 'MultiPolygon', coordinates: merged },
  }
}

export function fetchWcvpRange(species: SpeciesTarget): AdapterResult | null {
  const parts = species.scientific_name.trim().split(/\s+/)
  if (parts.length < 2) return null
  const key = `${parts[0]} ${parts[1]}`.toLowerCase()
  const match = wcvpMatchesByBinomial.get(key)
  if (!match) return null

  const features: HabitatRangeFeature[] = []
  const nativeFeature = buildUnionFeature(match.nativeCodes, 'native', 'native')
  if (nativeFeature) features.push(nativeFeature)

  const introducedFeature = buildUnionFeature(match.introducedCodes, 'introduced', 'introduced')
  if (introducedFeature) features.push(introducedFeature)

  if (features.length === 0) return null

  const nativeNames = [...match.nativeCodes].map(c => tdwgByCode.get(c)?.name ?? c).sort()
  const introducedNames = [...match.introducedCodes].map(c => tdwgByCode.get(c)?.name ?? c).sort()

  const ref = HABITAT_SOURCES['kew-wcvp-tdwg']
  return {
    features,
    realms: ['terrestrial'],
    regions: nativeNames,
    introducedRegions: introducedNames.length > 0 ? introducedNames : undefined,
    tdwgRegions: [...match.nativeCodes, ...match.introducedCodes].sort(),
    quality: 'expert',
    provenance: {
      sourceId: 'kew-wcvp-tdwg',
      role: 'range',
      sourceName: ref.name,
      shortLabel: ref.shortLabel,
      sourceUrl: `https://powo.science.kew.org/taxon/urn:lsid:ipni.org:names:${match.acceptedId}`,
      license: ref.license,
      licenseUrl: ref.licenseUrl,
      datasetVersion: ref.datasetVersion,
      fetchedAt: todayIsoDate(),
      matchMethod: match.matchMethod,
      externalTaxonKey: match.acceptedId,
      matchedName: match.matchedName,
      granularity: 'TDWG Level 3 botanical countries',
      citation: formatHabitatCitation('kew-wcvp-tdwg', match.matchedName, match.acceptedId),
      notes: `${match.nativeCodes.size} native, ${match.introducedCodes.size} introduced TDWG L3 regions`,
    },
  }
}
