import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs'
import { resolve } from 'node:path'
import Database from 'better-sqlite3'
import type {
  HabitatGeometryKind,
  HabitatManifest,
  HabitatProvenance,
  HabitatRealm,
  HabitatSourceId,
  HabitatSummary,
  SpeciesHabitatAsset,
} from '#shared/types/habitats'
import { ROOT_DIR, HABITAT_DATA_DIR } from './habitat-sources/cache'
import { fetchGbifRange } from './habitat-sources/gbif'
import {
  computeAreaKm2,
  computeBbox,
  computeCentroid,
  countVertices,
  simplifyAndNormalizeFeatures,
} from './habitat-sources/geometry'
import { fetchObisRange } from './habitat-sources/obis'
import { fetchPhylacineRange, preloadPhylacineZip } from './habitat-sources/phylacine'
import type {
  AdapterResult,
  BuildOptions,
  SourceName,
  SpeciesTarget,
} from './habitat-sources/types'
import { fetchWcvpRange, preloadWcvpTdwg } from './habitat-sources/wcvpTdwg'
import { fetchWikidataEnrichments } from './habitat-sources/wikidata'

const PUBLIC_HABITATS_DIR = resolve(ROOT_DIR, 'public/habitats')
const PUBLIC_TAXA_DIR = resolve(PUBLIC_HABITATS_DIR, 'taxa')
const MANIFEST_PATH = resolve(PUBLIC_HABITATS_DIR, 'manifest.json')
const GEO_IDS_TS_PATH = resolve(ROOT_DIR, 'shared/utils/geoSpeciesIds.ts')
const GENOMES_DB_PATH = resolve(ROOT_DIR, 'data/genomes.db')
const CHECKPOINT_DB_PATH = resolve(HABITAT_DATA_DIR, 'checkpoint.sqlite')

const MANIFEST_SOURCES: HabitatSourceId[] = [
  'phylacine-1.2',
  'kew-wcvp-tdwg',
  'obis-v3',
  'gbif-v2',
  'wikidata',
  'iucn-local',
]

const MANIFEST_KINDS: HabitatGeometryKind[] = [
  'expert_polygon',
  'region_polygon',
  'occurrence_grid',
]

const MARINE_FIRST_CLASSES = new Set([
  'Actinopteri',
  'Chondrichthyes',
  'Myxini',
  'Hyperoartia',
  'Cladistia',
  'Coelacanthi',
  'Dipnoi',
  'Ascidiacea',
  'Thaliacea',
  'Appendicularia',
  'Cephalopoda',
  'Anthozoa',
  'Scyphozoa',
  'Hydrozoa',
  'Cubozoa',
  'Asteroidea',
  'Echinoidea',
  'Holothuroidea',
  'Ophiuroidea',
  'Crinoidea',
  'Demospongiae',
  'Hexactinellida',
  'Calcarea',
])

const MARINE_FIRST_PHYLA = new Set([
  'Cnidaria',
  'Echinodermata',
  'Porifera',
  'Ctenophora',
  'Brachiopoda',
  'Bryozoa',
  'Chaetognatha',
  'Chlorophyta',
  'Rhodophyta',
  'Phaeophyceae',
])

function parseArgs(argv: string[]): BuildOptions {
  const opts: BuildOptions = {
    domains: ['eukaryota'],
    groups: null,
    taxids: null,
    sources: new Set<SourceName>(['phylacine', 'wcvp', 'obis', 'gbif', 'wikidata']),
    limit: null,
    resume: true,
    force: false,
    refreshCache: false,
    concurrency: 4,
    maxVertices: 1200,
    dryRun: false,
    reportPath: null,
  }

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!
    const next = argv[i + 1]
    if (arg === '--domains' && next) {
      opts.domains = next
        .split(',')
        .map(s => s.trim().toLowerCase())
        .filter(Boolean)
      i++
    } else if (arg === '--groups' && next) {
      opts.groups = next
        .split(',')
        .map(s => s.trim())
        .filter(Boolean)
      i++
    } else if (arg === '--taxids' && next) {
      opts.taxids = next
        .split(',')
        .map(s => Number(s.trim()))
        .filter(n => Number.isInteger(n) && n > 0)
      i++
    } else if (arg === '--sources' && next) {
      opts.sources = new Set(
        next
          .split(',')
          .map(s => s.trim().toLowerCase() as SourceName)
          .filter(Boolean)
      )
      i++
    } else if (arg === '--limit' && next) {
      opts.limit = Math.max(1, Number(next))
      i++
    } else if (arg === '--concurrency' && next) {
      opts.concurrency = Math.max(1, Math.min(16, Number(next)))
      i++
    } else if (arg === '--max-vertices' && next) {
      opts.maxVertices = Math.max(100, Number(next))
      i++
    } else if (arg === '--report' && next) {
      opts.reportPath = resolve(next)
      i++
    } else if (arg === '--force') {
      opts.force = true
      opts.resume = false
    } else if (arg === '--no-resume') {
      opts.resume = false
    } else if (arg === '--resume') {
      opts.resume = true
    } else if (arg === '--refresh-cache') {
      opts.refreshCache = true
    } else if (arg === '--dry-run') {
      opts.dryRun = true
    }
  }

  return opts
}

function loadTargetSpecies(opts: BuildOptions): SpeciesTarget[] {
  const db = new Database(GENOMES_DB_PATH, { readonly: true })
  try {
    const clauses: string[] = []
    const params: Array<string | number> = []

    if (opts.taxids && opts.taxids.length > 0) {
      clauses.push(`species_taxid IN (${opts.taxids.map(() => '?').join(',')})`)
      params.push(...opts.taxids)
    } else {
      if (!opts.domains.includes('all')) {
        clauses.push(`LOWER(domain) IN (${opts.domains.map(() => '?').join(',')})`)
        params.push(...opts.domains)
      }
      if (opts.groups && opts.groups.length > 0) {
        clauses.push(`ncbi_group IN (${opts.groups.map(() => '?').join(',')})`)
        params.push(...opts.groups)
      }
    }

    const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : ''
    const sql = `
      SELECT species_taxid, scientific_name, domain, kingdom, phylum, class, tax_order, family, genus, ncbi_group
      FROM species
      ${where}
      ORDER BY species_taxid ASC
    `
    return db.prepare(sql).all(...params) as SpeciesTarget[]
  } finally {
    db.close()
  }
}

function openCheckpointDb(): Database.Database {
  mkdirSync(HABITAT_DATA_DIR, { recursive: true })
  const db = new Database(CHECKPOINT_DB_PATH)
  db.exec(`
    CREATE TABLE IF NOT EXISTS habitat_checkpoints (
      taxid INTEGER PRIMARY KEY,
      status TEXT NOT NULL,
      primary_source TEXT,
      vertices INTEGER,
      bytes INTEGER,
      error TEXT,
      updated_at TEXT NOT NULL
    )
  `)
  return db
}

function realmBitmask(realms: HabitatRealm[]): number {
  let mask = 0
  for (const r of realms) {
    if (r === 'terrestrial') mask |= 1
    else if (r === 'marine') mask |= 2
    else if (r === 'freshwater') mask |= 4
    else if (r === 'brackish') mask |= 8
    else if (r === 'mixed') mask |= 3
  }
  return mask || 1
}

function primaryRealm(realms: HabitatRealm[]): HabitatSummary['realm'] {
  const unique = new Set(realms.filter(r => r !== 'mixed'))
  if (unique.size === 0) return 'terrestrial'
  if (unique.size > 1) return 'mixed'
  const only = [...unique][0]!
  if (only === 'brackish') return 'marine'
  return only
}

function isMarineCandidate(sp: SpeciesTarget): boolean {
  if (sp.class && MARINE_FIRST_CLASSES.has(sp.class)) return true
  if (sp.phylum && MARINE_FIRST_PHYLA.has(sp.phylum)) return true
  if (
    sp.class === 'Mammalia' &&
    (sp.family === 'Delphinidae' ||
      sp.family === 'Balaenopteridae' ||
      sp.family === 'Phocidae' ||
      sp.family === 'Otariidae' ||
      sp.family === 'Trichechidae' ||
      sp.family === 'Dugongidae')
  ) {
    return true
  }
  return false
}

async function resolveGeometry(
  sp: SpeciesTarget,
  opts: BuildOptions
): Promise<AdapterResult | null> {
  const isMammal = sp.class === 'Mammalia' || sp.ncbi_group === 'vertebrate_mammalian'
  const isPlant = sp.phylum === 'Streptophyta' || sp.ncbi_group === 'plant'
  const marineFirst = isMarineCandidate(sp)

  if (isMammal) {
    if (opts.sources.has('phylacine')) {
      const res = await fetchPhylacineRange(sp, opts.refreshCache)
      if (res) return res
    }
    if (marineFirst && opts.sources.has('obis')) {
      const res = await fetchObisRange(sp, opts.refreshCache)
      if (res) return res
    }
    if (opts.sources.has('gbif')) {
      const res = await fetchGbifRange(sp, opts.refreshCache)
      if (res) return res
    }
    return null
  }

  if (isPlant) {
    if (opts.sources.has('wcvp')) {
      const res = fetchWcvpRange(sp)
      if (res) return res
    }
    if (marineFirst && opts.sources.has('obis')) {
      const res = await fetchObisRange(sp, opts.refreshCache)
      if (res) return res
    }
    if (opts.sources.has('gbif')) {
      const res = await fetchGbifRange(sp, opts.refreshCache)
      if (res) return res
    }
    return null
  }

  if (marineFirst) {
    if (opts.sources.has('obis')) {
      const res = await fetchObisRange(sp, opts.refreshCache)
      if (res) return res
    }
    if (opts.sources.has('gbif')) {
      const res = await fetchGbifRange(sp, opts.refreshCache)
      if (res) return res
    }
    return null
  }

  if (opts.sources.has('gbif')) {
    const res = await fetchGbifRange(sp, opts.refreshCache)
    if (res) return res
  }
  if (opts.sources.has('obis')) {
    const res = await fetchObisRange(sp, opts.refreshCache)
    if (res) return res
  }

  return null
}

function rebuildManifest(): HabitatManifest {
  mkdirSync(PUBLIC_TAXA_DIR, { recursive: true })
  const files = readdirSync(PUBLIC_TAXA_DIR).filter(f => f.endsWith('.json'))
  const entries: Record<string, [number, number, number]> = {}

  for (const file of files.sort((a, b) => parseInt(a, 10) - parseInt(b, 10))) {
    const raw = readFileSync(resolve(PUBLIC_TAXA_DIR, file), 'utf8')
    const asset = JSON.parse(raw) as SpeciesHabitatAsset
    const sourceIdx = Math.max(0, MANIFEST_SOURCES.indexOf(asset.primarySource))
    const kindIdx = Math.max(0, MANIFEST_KINDS.indexOf(asset.geometryKind))
    const mask = realmBitmask(asset.summary.realms)
    entries[String(asset.taxid)] = [sourceIdx, kindIdx, mask]
  }

  const manifest: HabitatManifest = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    count: Object.keys(entries).length,
    sources: MANIFEST_SOURCES,
    kinds: MANIFEST_KINDS,
    entries,
  }

  const tmpPath = `${MANIFEST_PATH}.tmp`
  writeFileSync(tmpPath, JSON.stringify(manifest), 'utf8')
  renameSync(tmpPath, MANIFEST_PATH)

  const sortedIds = Object.keys(entries)
    .map(Number)
    .filter(n => Number.isSafeInteger(n))
    .sort((a, b) => a - b)
  const geoIdsSource = `// Auto-generated by scripts/build-species-habitats.ts from public/habitats/manifest.json\nexport const GEO_SPECIES_IDS = '${sortedIds.join(',')}'\n`
  const tmpGeoPath = `${GEO_IDS_TS_PATH}.tmp`
  writeFileSync(tmpGeoPath, geoIdsSource, 'utf8')
  renameSync(tmpGeoPath, GEO_IDS_TS_PATH)

  return manifest
}

async function runPool<T>(
  items: T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<void>
): Promise<void> {
  let cursor = 0
  const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (true) {
      const idx = cursor++
      if (idx >= items.length) return
      await worker(items[idx]!, idx)
    }
  })
  await Promise.all(runners)
}

async function main(): Promise<void> {
  const opts = parseArgs(process.argv.slice(2))
  const allTargets = loadTargetSpecies(opts)
  console.log(`[habitats] Loaded ${allTargets.length} target species from data/genomes.db.`)

  const checkpointDb = openCheckpointDb()
  const existingCheckpoints = new Map<number, string>()
  for (const row of checkpointDb
    .prepare('SELECT taxid, status FROM habitat_checkpoints')
    .all() as Array<{ taxid: number; status: string }>) {
    existingCheckpoints.set(row.taxid, row.status)
  }

  let pending = allTargets.filter(sp => {
    if (!opts.resume || opts.force) return true
    const status = existingCheckpoints.get(sp.species_taxid)
    if (status === 'done') {
      return !existsSync(resolve(PUBLIC_TAXA_DIR, `${sp.species_taxid}.json`))
    }
    if (status === 'no_data') return false
    return true
  })

  if (opts.limit !== null) {
    pending = pending.slice(0, opts.limit)
  }

  console.log(`[habitats] Pending species to process: ${pending.length}`)
  if (pending.length === 0) {
    if (!opts.dryRun) {
      const manifest = rebuildManifest()
      console.log(`[habitats] Manifest up to date (${manifest.count} species).`)
    }
    checkpointDb.close()
    return
  }

  const mammalCount = pending.filter(
    sp => sp.class === 'Mammalia' || sp.ncbi_group === 'vertebrate_mammalian'
  ).length
  const plantNames = new Set(
    pending
      .filter(sp => sp.phylum === 'Streptophyta' || sp.ncbi_group === 'plant')
      .map(sp => {
        const parts = sp.scientific_name.trim().split(/\s+/)
        return parts.length >= 2 ? `${parts[0]} ${parts[1]}` : sp.scientific_name
      })
  )

  if (opts.sources.has('phylacine') && mammalCount > 0) {
    await preloadPhylacineZip(mammalCount, opts.refreshCache)
  }
  if (opts.sources.has('wcvp') && plantNames.size > 0) {
    await preloadWcvpTdwg(plantNames, opts.refreshCache)
  }

  const wikidataMap = opts.sources.has('wikidata')
    ? await fetchWikidataEnrichments(pending, opts.refreshCache)
    : new Map()

  if (!opts.dryRun) {
    mkdirSync(PUBLIC_TAXA_DIR, { recursive: true })
  }

  const upsertCheckpoint = checkpointDb.prepare(`
    INSERT INTO habitat_checkpoints (taxid, status, primary_source, vertices, bytes, error, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(taxid) DO UPDATE SET
      status = excluded.status,
      primary_source = excluded.primary_source,
      vertices = excluded.vertices,
      bytes = excluded.bytes,
      error = excluded.error,
      updated_at = excluded.updated_at
  `)

  const stats = {
    matched: 0,
    noData: 0,
    errors: 0,
    bySource: {} as Record<string, number>,
    species: [] as Array<{
      taxid: number
      scientificName: string
      status: 'done' | 'no_data' | 'error'
      primarySource: HabitatSourceId | null
      geometryKind: HabitatGeometryKind | null
      vertices: number
      bytes: number
      areaKm2: number | null
      iucnStatus: string | null
      error?: string
    }>,
  }

  await runPool(pending, opts.concurrency, async (sp, idx) => {
    const now = new Date().toISOString()
    try {
      const geomRes = await resolveGeometry(sp, opts)
      if (!geomRes || geomRes.features.length === 0) {
        stats.noData++
        upsertCheckpoint.run(sp.species_taxid, 'no_data', null, 0, 0, null, now)
        stats.species.push({
          taxid: sp.species_taxid,
          scientificName: sp.scientific_name,
          status: 'no_data',
          primarySource: null,
          geometryKind: null,
          vertices: 0,
          bytes: 0,
          areaKm2: null,
          iucnStatus: null,
        })
        return
      }

      const normalizedFeatures = simplifyAndNormalizeFeatures(geomRes.features, opts.maxVertices)
      if (normalizedFeatures.length === 0) {
        stats.noData++
        upsertCheckpoint.run(
          sp.species_taxid,
          'no_data',
          null,
          0,
          0,
          'Empty after simplification',
          now
        )
        return
      }

      const nativeFeatures = normalizedFeatures.filter(f => f.properties.origin !== 'introduced')
      const introFeatures = normalizedFeatures.filter(f => f.properties.origin === 'introduced')

      const areaKm2 =
        nativeFeatures.length > 0
          ? computeAreaKm2(nativeFeatures)
          : computeAreaKm2(normalizedFeatures)
      const introducedAreaKm2 = introFeatures.length > 0 ? computeAreaKm2(introFeatures) : null
      const bbox = computeBbox(normalizedFeatures)
      const centroid = computeCentroid(normalizedFeatures)
      const vertices = countVertices(normalizedFeatures)

      const wd = wikidataMap.get(sp.species_taxid)
      const provenanceSources: HabitatProvenance[] = [geomRes.provenance]
      if (wd) {
        provenanceSources.push(wd.provenance)
      }

      const realms: HabitatRealm[] =
        isMarineCandidate(sp) && sp.class === 'Mammalia'
          ? ['marine']
          : geomRes.realms && geomRes.realms.length > 0
            ? geomRes.realms
            : isMarineCandidate(sp)
              ? ['marine']
              : ['terrestrial']

      const summary: HabitatSummary = {
        areaKm2,
        ...(introducedAreaKm2 !== null ? { introducedAreaKm2 } : {}),
        bbox,
        centroid,
        realms,
        realm: primaryRealm(realms),
        ...(geomRes.regions ? { regions: geomRes.regions } : {}),
        ...(geomRes.introducedRegions ? { introducedRegions: geomRes.introducedRegions } : {}),
        ...(geomRes.countries ? { countries: geomRes.countries } : {}),
        ...(geomRes.tdwgRegions ? { tdwgRegions: geomRes.tdwgRegions } : {}),
        ...(wd?.habitats.length ? { habitats: wd.habitats } : {}),
        iucnStatus: wd?.iucnStatus ?? geomRes.iucnStatus ?? null,
        ...(wd?.endemicTo ? { endemicTo: wd.endemicTo } : {}),
        quality: geomRes.quality ?? 'approximate',
        ...(geomRes.occurrenceCount !== undefined
          ? { occurrenceCount: geomRes.occurrenceCount }
          : {}),
      }

      const primarySource = geomRes.provenance.sourceId
      const geometryKind = normalizedFeatures[0]!.properties.geometryKind

      const asset: SpeciesHabitatAsset = {
        schemaVersion: 1,
        taxid: sp.species_taxid,
        scientificName: sp.scientific_name,
        primarySource,
        geometryKind,
        bbox,
        centroid,
        summary,
        provenance: {
          sources: provenanceSources,
          method: geomRes.provenance.granularity,
          updated: now.slice(0, 10),
        },
        range: {
          type: 'FeatureCollection',
          features: normalizedFeatures,
        },
      }

      const serialized = JSON.stringify(asset)
      const bytes = Buffer.byteLength(serialized, 'utf8')

      if (!opts.dryRun) {
        const dest = resolve(PUBLIC_TAXA_DIR, `${sp.species_taxid}.json`)
        const tmp = `${dest}.tmp`
        writeFileSync(tmp, serialized, 'utf8')
        renameSync(tmp, dest)
        upsertCheckpoint.run(sp.species_taxid, 'done', primarySource, vertices, bytes, null, now)
      }

      stats.matched++
      stats.bySource[primarySource] = (stats.bySource[primarySource] ?? 0) + 1
      stats.species.push({
        taxid: sp.species_taxid,
        scientificName: sp.scientific_name,
        status: 'done',
        primarySource,
        geometryKind,
        vertices,
        bytes,
        areaKm2,
        iucnStatus: summary.iucnStatus ?? null,
      })

      if ((idx + 1) % 25 === 0 || idx + 1 === pending.length) {
        console.log(
          `[habitats] Progress ${idx + 1}/${pending.length} (matched=${stats.matched}, noData=${stats.noData}, errors=${stats.errors})`
        )
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      stats.errors++
      upsertCheckpoint.run(sp.species_taxid, 'error', null, 0, 0, msg, now)
      stats.species.push({
        taxid: sp.species_taxid,
        scientificName: sp.scientific_name,
        status: 'error',
        primarySource: null,
        geometryKind: null,
        vertices: 0,
        bytes: 0,
        areaKm2: null,
        iucnStatus: null,
        error: msg,
      })
      console.error(`[habitats] Error on ${sp.species_taxid} (${sp.scientific_name}): ${msg}`)
    }
  })

  checkpointDb.close()

  let manifestCount = 0
  if (!opts.dryRun) {
    const manifest = rebuildManifest()
    manifestCount = manifest.count
    console.log(`[habitats] Wrote manifest.json (${manifest.count} total species).`)
  }

  if (opts.reportPath) {
    const report = {
      generatedAt: new Date().toISOString(),
      dryRun: opts.dryRun,
      totalTargets: allTargets.length,
      processed: pending.length,
      matched: stats.matched,
      noData: stats.noData,
      errors: stats.errors,
      manifestCount,
      bySource: stats.bySource,
      species: stats.species.sort((a, b) => a.taxid - b.taxid),
    }
    writeFileSync(opts.reportPath, JSON.stringify(report, null, 2), 'utf8')
    console.log(`[habitats] Wrote QA report -> ${opts.reportPath}`)
  }
}

main().catch(err => {
  console.error('[habitats] Fatal error:', err)
  process.exit(1)
})
