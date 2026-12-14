import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { IucnCategory } from '#shared/types/habitats'
import { HABITAT_SOURCES, formatHabitatCitation } from '../../app/utils/habitatSources'
import { API_CACHE_DIR, fetchWithRetry, todayIsoDate, wikidataLimiter } from './cache'
import type { SpeciesTarget, WikidataEnrichment } from './types'

const WIKIDATA_SPARQL_ENDPOINT = 'https://query.wikidata.org/sparql'
const VALID_IUCN = new Set<IucnCategory>(['LC', 'NT', 'VU', 'EN', 'CR', 'EW', 'EX', 'DD', 'NE'])

interface SparqlBindingValue {
  type: string
  value: string
}

interface SparqlResponse {
  results?: {
    bindings?: Array<Record<string, SparqlBindingValue>>
  }
}

function getCachePath(taxid: number): string {
  const dir = resolve(API_CACHE_DIR, 'wikidata')
  mkdirSync(dir, { recursive: true })
  return resolve(dir, `${taxid}.json`)
}

export async function fetchWikidataEnrichments(
  speciesList: SpeciesTarget[],
  refreshCache = false
): Promise<Map<number, WikidataEnrichment>> {
  const result = new Map<number, WikidataEnrichment>()
  const pending: SpeciesTarget[] = []

  for (const sp of speciesList) {
    const cacheFile = getCachePath(sp.species_taxid)
    if (!refreshCache && existsSync(cacheFile)) {
      const raw = readFileSync(cacheFile, 'utf8')
      if (raw !== 'null') {
        result.set(sp.species_taxid, JSON.parse(raw) as WikidataEnrichment)
      }
      continue
    }
    pending.push(sp)
  }

  if (pending.length === 0) return result

  const speciesByTaxid = new Map<number, SpeciesTarget>(pending.map(sp => [sp.species_taxid, sp]))

  const BATCH_SIZE = 150
  for (let i = 0; i < pending.length; i += BATCH_SIZE) {
    const batch = pending.slice(i, i + BATCH_SIZE)
    const values = batch.map(sp => `"${sp.species_taxid}"`).join(' ')
    const sparql = `SELECT ?taxid ?item ?taxonName ?iucnCode ?habitatLabel ?endemicLabel ?rangeLabel WHERE {
  VALUES ?taxid { ${values} }
  ?item wdt:P685 ?taxid .
  OPTIONAL { ?item wdt:P225 ?taxonName . }
  OPTIONAL { ?item wdt:P141 ?iucn . ?iucn wdt:P1813 ?iucnCode . }
  OPTIONAL { ?item wdt:P2974 ?habitat . }
  OPTIONAL { ?item wdt:P183 ?endemic . }
  OPTIONAL { ?item wdt:P9714 ?range . }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }
}`

    const res = await fetchWithRetry(WIKIDATA_SPARQL_ENDPOINT, {
      method: 'POST',
      limiter: wikidataLimiter,
      timeoutMs: 45_000,
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/sparql-results+json',
      },
      body: `query=${encodeURIComponent(sparql)}`,
    })

    const json = (await res.json()) as SparqlResponse
    const bindings = json.results?.bindings ?? []

    const grouped = new Map<
      number,
      {
        qid: string
        matchedName: string
        iucnStatus: IucnCategory | null
        habitats: Set<string>
        endemics: Set<string>
        ranges: Set<string>
      }
    >()

    for (const row of bindings) {
      const taxidStr = row.taxid?.value
      const itemUri = row.item?.value
      if (!taxidStr || !itemUri) continue
      const taxid = Number(taxidStr)
      if (!Number.isFinite(taxid)) continue

      const qid = itemUri.split('/').pop() ?? ''
      if (!qid) continue

      const existing = grouped.get(taxid) ?? {
        qid,
        matchedName: row.taxonName?.value ?? speciesByTaxid.get(taxid)?.scientific_name ?? '',
        iucnStatus: null,
        habitats: new Set<string>(),
        endemics: new Set<string>(),
        ranges: new Set<string>(),
      }

      const iucnRaw = row.iucnCode?.value?.trim().toUpperCase() as IucnCategory | undefined
      if (iucnRaw && VALID_IUCN.has(iucnRaw) && !existing.iucnStatus) {
        existing.iucnStatus = iucnRaw
      }
      if (row.habitatLabel?.value && !row.habitatLabel.value.startsWith('Q')) {
        existing.habitats.add(row.habitatLabel.value)
      }
      if (row.endemicLabel?.value && !row.endemicLabel.value.startsWith('Q')) {
        existing.endemics.add(row.endemicLabel.value)
      }
      if (row.rangeLabel?.value && !row.rangeLabel.value.startsWith('Q')) {
        existing.ranges.add(row.rangeLabel.value)
      }

      grouped.set(taxid, existing)
    }

    const ref = HABITAT_SOURCES.wikidata
    const fetchedAt = todayIsoDate()

    for (const sp of batch) {
      const hit = grouped.get(sp.species_taxid)
      const cacheFile = getCachePath(sp.species_taxid)
      if (!hit) {
        writeFileSync(cacheFile, 'null', 'utf8')
        continue
      }

      const enrichment: WikidataEnrichment = {
        taxid: sp.species_taxid,
        qid: hit.qid,
        matchedName: hit.matchedName || sp.scientific_name,
        iucnStatus: hit.iucnStatus,
        habitats: [...hit.habitats].sort(),
        endemicTo: hit.endemics.size > 0 ? [...hit.endemics].sort().join(', ') : null,
        rangeRegions: [...hit.ranges].sort(),
        provenance: {
          sourceId: 'wikidata',
          role: 'metadata',
          sourceName: ref.name,
          shortLabel: ref.shortLabel,
          sourceUrl: `https://www.wikidata.org/wiki/${hit.qid}`,
          license: ref.license,
          licenseUrl: ref.licenseUrl,
          datasetVersion: ref.datasetVersion,
          fetchedAt,
          matchMethod: 'ncbi_taxid',
          externalTaxonKey: hit.qid,
          matchedName: hit.matchedName || sp.scientific_name,
          granularity: 'Entity statements (P685 → P141, P2974, P9714, P183)',
          citation: formatHabitatCitation(
            'wikidata',
            hit.matchedName || sp.scientific_name,
            hit.qid
          ),
        },
      }
      writeFileSync(cacheFile, JSON.stringify(enrichment), 'utf8')
      result.set(sp.species_taxid, enrichment)
    }
  }

  return result
}
