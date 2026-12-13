/**
 * Enrich data/genomes.db with individual organism physical dimensions:
 *   - body_length_m (REAL, meters)
 *   - body_width_m  (REAL, meters)
 *   - body_mass_g   (REAL, grams)
 *   - body_volume_m3 (REAL, cubic meters)
 *   - size_basis    (TEXT, 'species' | 'genus' | 'family')
 *   - size_source   (TEXT, citation key)
 *
 * Raw datasets are cached under data/size-sources/ (gitignored).
 * Usage: pnpm exec tsx scripts/enrich-organism-size.ts
 */

import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import Database from 'better-sqlite3'

const DB_PATH = join(process.cwd(), 'data/genomes.db')
const CACHE_DIR = join(process.cwd(), 'data/size-sources')

const MADIN_URL =
  'https://raw.githubusercontent.com/bacteria-archaea-traits/bacteria-archaea-traits/master/output/condensed_species_NCBI.csv'
const COMBINE_REPORTED_URL = 'https://ndownloader.figshare.com/files/27703263'
const COMBINE_IMPUTED_URL = 'https://ndownloader.figshare.com/files/27703266'
const AVONET_ZIP_URL = 'https://ndownloader.figshare.com/files/38429873'
const FISHBASE_PARQUET_URL =
  'https://huggingface.co/datasets/cboettig/fishbase/resolve/main/data/fb/v24.07/parquet/species.parquet'
const AMPHIBIO_ZIP_URL = 'https://ndownloader.figshare.com/files/8828578'
const REPT_TRAITS_XLSX_URL = 'https://ndownloader.figshare.com/files/45408133'
const GIFT_API_URL = 'https://gift.uni-goettingen.de/api/extended/index.php'
const FUNGAL_TRAITS_FUN_URL =
  'https://raw.githubusercontent.com/traitecoevo/fungaltraits/master/funtothefun.csv'
const FUNGAL_TRAITS_POLME_URL =
  'https://raw.githubusercontent.com/ewmorr/FungalTraits_Polme/master/Polme_FungalTraits_1.2_ver_16Dec_2020.csv'
const WORMS_API_URL = 'https://www.marinespecies.org/rest'
const WIKIDATA_SPARQL_URL = 'https://query.wikidata.org/sparql'

type SizeBasis = 'species' | 'genus' | 'family'

const BASIS_PRIORITY: Record<SizeBasis, number> = {
  family: 1,
  genus: 2,
  species: 3,
}

function hasAnyNumericSize(rec: SizeRecord): boolean {
  return (
    rec.body_length_m != null ||
    rec.body_width_m != null ||
    rec.body_mass_g != null ||
    rec.body_volume_m3 != null
  )
}

function setSizeRecord(
  results: Map<number, SizeRecord>,
  taxid: number,
  rec: SizeRecord,
  overwriteSameTier = false
): boolean {
  if (!hasAnyNumericSize(rec)) return false
  const existing = results.get(taxid)
  if (existing) {
    const existingRank = BASIS_PRIORITY[existing.size_basis]
    const newRank = BASIS_PRIORITY[rec.size_basis]
    if (existingRank > newRank) return false
    if (existingRank === newRank && !overwriteSameTier) return false
  }
  results.set(taxid, rec)
  return true
}

interface SizeRecord {
  body_length_m: number | null
  body_width_m: number | null
  body_mass_g: number | null
  body_volume_m3: number | null
  size_basis: SizeBasis
  size_source: string
}

interface SpeciesDbRow {
  species_taxid: number
  scientific_name: string
  ncbi_group: string | null
  family: string | null
  genus: string | null
  class: string | null
}

// ---------------------------------------------------------------------------
// Helpers: HTTP Cache & RFC 4180 CSV Parser
// ---------------------------------------------------------------------------

async function ensureCachedFile(url: string, filename: string): Promise<string> {
  mkdirSync(CACHE_DIR, { recursive: true })
  const dest = join(CACHE_DIR, filename)
  if (existsSync(dest) && statSync(dest).size > 0) {
    return dest
  }
  console.log(`Downloading ${filename} from ${url} ...`)
  const res = await fetch(url, {
    headers: { 'User-Agent': 'TreeOfLife-Enricher/1.0' },
  })
  if (!res.ok) {
    throw new Error(`Failed to download ${url}: HTTP ${res.status} ${res.statusText}`)
  }
  const buf = Buffer.from(await res.arrayBuffer())
  writeFileSync(dest, buf)
  console.log(`  Cached ${filename} (${(buf.byteLength / 1024 / 1024).toFixed(2)} MB)`)
  return dest
}

function parseCsvRows(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let inQuotes = false
  let i = 0
  const len = text.length

  while (i < len) {
    const ch = text[i]!
    if (inQuotes) {
      if (ch === '"') {
        if (i + 1 < len && text[i + 1] === '"') {
          field += '"'
          i += 2
          continue
        }
        inQuotes = false
        i++
        continue
      }
      field += ch
      i++
    } else {
      if (ch === '"') {
        inQuotes = true
        i++
      } else if (ch === ',') {
        row.push(field)
        field = ''
        i++
      } else if (ch === '\r') {
        if (i + 1 < len && text[i + 1] === '\n') i++
        row.push(field)
        rows.push(row)
        row = []
        field = ''
        i++
      } else if (ch === '\n') {
        row.push(field)
        rows.push(row)
        row = []
        field = ''
        i++
      } else {
        field += ch
        i++
      }
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field)
    rows.push(row)
  }
  return rows
}

function parsePositiveFloat(raw: string | undefined): number | null {
  if (!raw) return null
  const s = raw.trim()
  if (!s || s === 'NA' || s === 'NaN' || s === 'null' || s === '-999' || s === '-999.00') {
    return null
  }
  const n = Number(s)
  return Number.isFinite(n) && n > 0 ? n : null
}

function normalizeName(name: string | null | undefined): string {
  if (!name) return ''
  return name.trim().toLowerCase().replace(/\s+/g, ' ')
}

function median(values: number[]): number | null {
  if (!values.length) return null
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 0 ? (sorted[mid - 1]! + sorted[mid]!) / 2 : sorted[mid]!
}

function computeMicrobeVolume(
  lengthM: number,
  widthM: number | null,
  shape: string | null
): number {
  const s = (shape ?? '').toLowerCase()
  const d = widthM ?? lengthM
  if (s.includes('coccus') || s.includes('sphere') || Math.abs(lengthM - d) < 1e-12) {
    return (Math.PI / 6) * d ** 3
  }
  if (
    s.includes('filament') ||
    s.includes('spiral') ||
    s.includes('spirochete') ||
    s.includes('helical') ||
    s.includes('pleomorphic') ||
    s.includes('vibrio')
  ) {
    return (Math.PI / 4) * d ** 2 * lengthM
  }
  const L = Math.max(lengthM, d)
  const w = Math.min(lengthM, d)
  return (Math.PI / 4) * w ** 2 * (L - w) + (Math.PI / 6) * w ** 3
}

// ---------------------------------------------------------------------------
// 1. Madin et al. (2020) — Bacteria & Archaea
// ---------------------------------------------------------------------------

async function loadMadinProkaryotes(
  speciesByTaxid: Map<number, SpeciesDbRow>,
  results: Map<number, SizeRecord>
): Promise<{ speciesMatched: number; genusMatched: number }> {
  const csvPath = await ensureCachedFile(MADIN_URL, 'condensed_species_NCBI.csv')
  const rows = parseCsvRows(readFileSync(csvPath, 'utf8'))
  if (rows.length < 2) throw new Error('Madin CSV is empty')

  const header = rows[0]!.map(h => h.trim())
  const idx = {
    taxid: header.indexOf('species_tax_id'),
    shape: header.indexOf('cell_shape'),
    d1Lo: header.indexOf('d1_lo'),
    d1Up: header.indexOf('d1_up'),
    d2Lo: header.indexOf('d2_lo'),
    d2Up: header.indexOf('d2_up'),
  }
  if (idx.taxid < 0 || idx.d1Lo < 0 || idx.d2Lo < 0) {
    throw new Error('Unexpected Madin CSV header columns')
  }

  let speciesMatched = 0
  const genusBuckets = new Map<
    string,
    { lengths: number[]; widths: number[]; volumes: number[]; masses: number[] }
  >()

  for (let i = 1; i < rows.length; i++) {
    const r = rows[i]!
    if (r.length < header.length) continue
    const taxid = Number.parseInt(r[idx.taxid] ?? '', 10)
    if (!Number.isInteger(taxid) || taxid <= 0) continue

    const d1Lo = parsePositiveFloat(r[idx.d1Lo])
    const d1Up = parsePositiveFloat(r[idx.d1Up])
    const d2Lo = parsePositiveFloat(r[idx.d2Lo])
    const d2Up = parsePositiveFloat(r[idx.d2Up])

    const d1 = d1Lo != null && d1Up != null ? (d1Lo + d1Up) / 2 : (d1Lo ?? d1Up)
    const d2 = d2Lo != null && d2Up != null ? (d2Lo + d2Up) / 2 : (d2Lo ?? d2Up)
    if (d1 == null && d2 == null) continue

    let lengthUm: number
    let widthUm: number | null
    if (d1 != null && d2 != null) {
      lengthUm = Math.max(d1, d2)
      widthUm = Math.min(d1, d2)
    } else if (d2 != null) {
      lengthUm = d2
      widthUm = null
    } else {
      lengthUm = d1!
      widthUm = d1!
    }

    // Filter out extreme parsing artifacts (> 10 cm)
    if (lengthUm > 1e5 || (widthUm != null && widthUm > 1e5)) continue

    const lengthM = lengthUm * 1e-6
    const widthM = widthUm != null ? widthUm * 1e-6 : null
    const shape = r[idx.shape] ?? null
    const volumeM3 = computeMicrobeVolume(lengthM, widthM, shape)
    const massG = volumeM3 * 1.05e6

    const sp = speciesByTaxid.get(taxid)
    if (sp && (sp.ncbi_group === 'bacteria' || sp.ncbi_group === 'archaea')) {
      results.set(taxid, {
        body_length_m: lengthM,
        body_width_m: widthM,
        body_mass_g: massG,
        body_volume_m3: volumeM3,
        size_basis: 'species',
        size_source: 'madin-2020',
      })
      speciesMatched++

      if (sp.genus) {
        const g = sp.genus.toLowerCase()
        let bucket = genusBuckets.get(g)
        if (!bucket) {
          bucket = { lengths: [], widths: [], volumes: [], masses: [] }
          genusBuckets.set(g, bucket)
        }
        bucket.lengths.push(lengthM)
        if (widthM != null) bucket.widths.push(widthM)
        bucket.volumes.push(volumeM3)
        bucket.masses.push(massG)
      }
    }
  }

  let genusMatched = 0
  for (const [taxid, sp] of speciesByTaxid) {
    if (results.has(taxid)) continue
    if (sp.ncbi_group !== 'bacteria' && sp.ncbi_group !== 'archaea') continue
    if (!sp.genus) continue
    const bucket = genusBuckets.get(sp.genus.toLowerCase())
    if (!bucket || !bucket.lengths.length) continue

    const lengthM = median(bucket.lengths)!
    const widthM = median(bucket.widths)
    const volumeM3 = median(bucket.volumes)!
    const massG = median(bucket.masses)!
    results.set(taxid, {
      body_length_m: lengthM,
      body_width_m: widthM,
      body_mass_g: massG,
      body_volume_m3: volumeM3,
      size_basis: 'genus',
      size_source: 'madin-2020',
    })
    genusMatched++
  }

  return { speciesMatched, genusMatched }
}

// ---------------------------------------------------------------------------
// 2. COMBINE (2021) — Mammals
// ---------------------------------------------------------------------------

async function loadCombineMammals(
  speciesByName: Map<string, SpeciesDbRow[]>,
  results: Map<number, SizeRecord>
): Promise<number> {
  const reportedPath = await ensureCachedFile(
    COMBINE_REPORTED_URL,
    'combine_trait_data_reported.csv'
  )
  const imputedPath = await ensureCachedFile(COMBINE_IMPUTED_URL, 'combine_trait_data_imputed.csv')

  const traitByName = new Map<string, { massG: number | null; lengthM: number | null }>()

  const ingestCombineCsv = (csvPath: string, overwrite: boolean) => {
    const rows = parseCsvRows(readFileSync(csvPath, 'utf8'))
    if (rows.length < 2) return
    const header = rows[0]!.map(h => h.trim())
    const idx = {
      genus: header.indexOf('genus'),
      species: header.indexOf('species'),
      iucn: header.indexOf('iucn2020_binomial'),
      phylacine: header.indexOf('phylacine_binomial'),
      mass: header.indexOf('adult_mass_g'),
      lengthMm: header.indexOf('adult_body_length_mm'),
    }

    for (let i = 1; i < rows.length; i++) {
      const r = rows[i]!
      if (r.length < header.length) continue
      const massG = parsePositiveFloat(r[idx.mass])
      const lengthMm = parsePositiveFloat(r[idx.lengthMm])
      if (massG == null && lengthMm == null) continue
      const lengthM = lengthMm != null ? lengthMm / 1000 : null

      const names = new Set<string>()
      const g = r[idx.genus]?.trim()
      const s = r[idx.species]?.trim()
      if (g && s && g !== 'NA' && s !== 'NA') names.add(normalizeName(`${g} ${s}`))
      const iucn = r[idx.iucn]?.trim()
      if (iucn && iucn !== 'NA') names.add(normalizeName(iucn))
      const phyl = r[idx.phylacine]?.trim()
      if (phyl && phyl !== 'NA') names.add(normalizeName(phyl))

      for (const n of names) {
        if (!n) continue
        const existing = traitByName.get(n)
        if (!existing) {
          traitByName.set(n, { massG, lengthM })
        } else if (overwrite) {
          traitByName.set(n, {
            massG: massG ?? existing.massG,
            lengthM: lengthM ?? existing.lengthM,
          })
        } else {
          traitByName.set(n, {
            massG: existing.massG ?? massG,
            lengthM: existing.lengthM ?? lengthM,
          })
        }
      }
    }
  }

  // Load imputed first, then overlay reported values so reported always wins
  ingestCombineCsv(imputedPath, false)
  ingestCombineCsv(reportedPath, true)

  let matched = 0
  for (const [name, trait] of traitByName) {
    const candidates = speciesByName.get(name)
    if (!candidates) continue
    for (const sp of candidates) {
      if (results.get(sp.species_taxid)?.size_basis === 'species') continue
      const massG = trait.massG
      const volumeM3 = massG != null ? massG * 1e-6 : null
      results.set(sp.species_taxid, {
        body_length_m: trait.lengthM,
        body_width_m: null,
        body_mass_g: massG,
        body_volume_m3: volumeM3,
        size_basis: 'species',
        size_source: 'combine-2021',
      })
      matched++
    }
  }
  return matched
}

// ---------------------------------------------------------------------------
// 3. AVONET (2022) — Birds
// ---------------------------------------------------------------------------

async function loadAvonetBirds(
  speciesByName: Map<string, SpeciesDbRow[]>,
  results: Map<number, SizeRecord>
): Promise<number> {
  const csvDest = join(CACHE_DIR, 'AVONET1_BirdLife.csv')
  if (!existsSync(csvDest) || statSync(csvDest).size === 0) {
    const zipPath = await ensureCachedFile(AVONET_ZIP_URL, 'ELEData.zip')
    console.log('Extracting AVONET1_BirdLife.csv from ELEData.zip ...')
    const csvBuf = execFileSync(
      'unzip',
      ['-p', zipPath, 'ELEData/TraitData/AVONET1_BirdLife.csv'],
      {
        maxBuffer: 20 * 1024 * 1024,
      }
    )
    writeFileSync(csvDest, csvBuf)
  }

  const rows = parseCsvRows(readFileSync(csvDest, 'utf8'))
  if (rows.length < 2) return 0
  const header = rows[0]!.map(h => h.trim())
  const idx = {
    species: header.indexOf('Species1'),
    beak: header.indexOf('Beak.Length_Culmen'),
    wing: header.indexOf('Wing.Length'),
    tail: header.indexOf('Tail.Length'),
    mass: header.indexOf('Mass'),
  }
  if (idx.species < 0 || idx.mass < 0) {
    throw new Error('Unexpected AVONET1_BirdLife.csv header columns')
  }

  let matched = 0
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i]!
    if (r.length < header.length) continue
    const name = normalizeName(r[idx.species])
    if (!name) continue
    const candidates = speciesByName.get(name)
    if (!candidates) continue

    const massG = parsePositiveFloat(r[idx.mass])
    const beakMm = parsePositiveFloat(r[idx.beak]) ?? 0
    const wingMm = parsePositiveFloat(r[idx.wing]) ?? 0
    const tailMm = parsePositiveFloat(r[idx.tail]) ?? 0
    const approxLengthM = wingMm > 0 ? (beakMm + wingMm + tailMm) / 1000 : null
    if (massG == null && approxLengthM == null) continue

    for (const sp of candidates) {
      if (results.get(sp.species_taxid)?.size_basis === 'species') continue
      results.set(sp.species_taxid, {
        body_length_m: approxLengthM,
        body_width_m: wingMm > 0 ? (wingMm * 2) / 1000 : null,
        body_mass_g: massG,
        body_volume_m3: massG != null ? massG * 1e-6 : null,
        size_basis: 'species',
        size_source: 'avonet-2022',
      })
      matched++
    }
  }
  return matched
}

// ---------------------------------------------------------------------------
// 4. ViralZone / ICTV Family- & Class-Level Virion Morphology Table
// ---------------------------------------------------------------------------

interface ViralMorphology {
  lengthNm: number
  widthNm: number | null
  shape: 'sphere' | 'rod' | 'filament'
}

const VIRAL_MORPHOLOGY: Record<string, ViralMorphology> = {
  // Tailed bacteriophages (Caudoviricetes & families)
  Caudoviricetes: { lengthNm: 200, widthNm: 60, shape: 'rod' },
  Myoviridae: { lengthNm: 220, widthNm: 85, shape: 'rod' },
  Straboviridae: { lengthNm: 230, widthNm: 85, shape: 'rod' },
  Herelleviridae: { lengthNm: 220, widthNm: 85, shape: 'rod' },
  Peduoviridae: { lengthNm: 180, widthNm: 60, shape: 'rod' },
  Siphoviridae: { lengthNm: 220, widthNm: 60, shape: 'rod' },
  Drexlerviridae: { lengthNm: 200, widthNm: 60, shape: 'rod' },
  Demerecviridae: { lengthNm: 240, widthNm: 75, shape: 'rod' },
  Aliceevansviridae: { lengthNm: 200, widthNm: 60, shape: 'rod' },
  Podoviridae: { lengthNm: 80, widthNm: 60, shape: 'rod' },
  Autographiviridae: { lengthNm: 80, widthNm: 60, shape: 'rod' },
  Autotranscriptaviridae: { lengthNm: 80, widthNm: 60, shape: 'rod' },
  Schitoviridae: { lengthNm: 110, widthNm: 70, shape: 'rod' },
  Sarkviridae: { lengthNm: 200, widthNm: 60, shape: 'rod' },
  // Small icosahedral phages & ssDNA/ssRNA viruses
  Leviviricetes: { lengthNm: 26, widthNm: 26, shape: 'sphere' },
  Fiersviridae: { lengthNm: 26, widthNm: 26, shape: 'sphere' },
  Steitzviridae: { lengthNm: 26, widthNm: 26, shape: 'sphere' },
  Microviridae: { lengthNm: 30, widthNm: 30, shape: 'sphere' },
  Inoviridae: { lengthNm: 800, widthNm: 7, shape: 'filament' },
  Circoviridae: { lengthNm: 17, widthNm: 17, shape: 'sphere' },
  Anelloviridae: { lengthNm: 30, widthNm: 30, shape: 'sphere' },
  Genomoviridae: { lengthNm: 22, widthNm: 22, shape: 'sphere' },
  Geminiviridae: { lengthNm: 38, widthNm: 22, shape: 'rod' },
  Tolecusatellitidae: { lengthNm: 20, widthNm: 20, shape: 'sphere' },
  Alphasatellitidae: { lengthNm: 20, widthNm: 20, shape: 'sphere' },
  Parvoviridae: { lengthNm: 25, widthNm: 25, shape: 'sphere' },
  // Animal & Human dsDNA / ssDNA
  Poxviridae: { lengthNm: 360, widthNm: 220, shape: 'rod' },
  Herpesviridae: { lengthNm: 180, widthNm: 180, shape: 'sphere' },
  Orthoherpesviridae: { lengthNm: 180, widthNm: 180, shape: 'sphere' },
  Adenoviridae: { lengthNm: 90, widthNm: 90, shape: 'sphere' },
  Papillomaviridae: { lengthNm: 55, widthNm: 55, shape: 'sphere' },
  Polyomaviridae: { lengthNm: 45, widthNm: 45, shape: 'sphere' },
  Hepadnaviridae: { lengthNm: 42, widthNm: 42, shape: 'sphere' },
  Baculoviridae: { lengthNm: 300, widthNm: 50, shape: 'rod' },
  Iridoviridae: { lengthNm: 160, widthNm: 160, shape: 'sphere' },
  Phycodnaviridae: { lengthNm: 190, widthNm: 190, shape: 'sphere' },
  Mimiviridae: { lengthNm: 750, widthNm: 750, shape: 'sphere' },
  // RNA viruses
  Coronaviridae: { lengthNm: 120, widthNm: 120, shape: 'sphere' },
  Orthomyxoviridae: { lengthNm: 100, widthNm: 100, shape: 'sphere' },
  Paramyxoviridae: { lengthNm: 180, widthNm: 180, shape: 'sphere' },
  Filoviridae: { lengthNm: 970, widthNm: 80, shape: 'filament' },
  Rhabdoviridae: { lengthNm: 180, widthNm: 75, shape: 'rod' },
  Retroviridae: { lengthNm: 100, widthNm: 100, shape: 'sphere' },
  Flaviviridae: { lengthNm: 50, widthNm: 50, shape: 'sphere' },
  Picornaviridae: { lengthNm: 30, widthNm: 30, shape: 'sphere' },
  Picornavirales: { lengthNm: 30, widthNm: 30, shape: 'sphere' },
  Reoviridae: { lengthNm: 80, widthNm: 80, shape: 'sphere' },
  Spinareoviridae: { lengthNm: 80, widthNm: 80, shape: 'sphere' },
  Sedoreoviridae: { lengthNm: 80, widthNm: 80, shape: 'sphere' },
  Togaviridae: { lengthNm: 70, widthNm: 70, shape: 'sphere' },
  Caliciviridae: { lengthNm: 38, widthNm: 38, shape: 'sphere' },
  Astroviridae: { lengthNm: 30, widthNm: 30, shape: 'sphere' },
  Nairoviridae: { lengthNm: 100, widthNm: 100, shape: 'sphere' },
  Hantaviridae: { lengthNm: 100, widthNm: 100, shape: 'sphere' },
  Peribunyaviridae: { lengthNm: 100, widthNm: 100, shape: 'sphere' },
  Phenuiviridae: { lengthNm: 90, widthNm: 90, shape: 'sphere' },
  Arenaviridae: { lengthNm: 120, widthNm: 120, shape: 'sphere' },
  // Plant & Fungal RNA/DNA viruses
  Potyviridae: { lengthNm: 750, widthNm: 13, shape: 'filament' },
  Betaflexiviridae: { lengthNm: 700, widthNm: 13, shape: 'filament' },
  Virgaviridae: { lengthNm: 300, widthNm: 18, shape: 'rod' },
  Tombusviridae: { lengthNm: 30, widthNm: 30, shape: 'sphere' },
  Bromoviridae: { lengthNm: 28, widthNm: 28, shape: 'sphere' },
  Solemoviridae: { lengthNm: 30, widthNm: 30, shape: 'sphere' },
  Secoviridae: { lengthNm: 30, widthNm: 30, shape: 'sphere' },
  Caulimoviridae: { lengthNm: 50, widthNm: 50, shape: 'sphere' },
  Botourmiaviridae: { lengthNm: 30, widthNm: 30, shape: 'sphere' },
  Mitoviridae: { lengthNm: 30, widthNm: 30, shape: 'sphere' },
}

function loadViralMorphology(
  db: Database.Database,
  speciesByTaxid: Map<number, SpeciesDbRow>,
  results: Map<number, SizeRecord>
): number {
  const taxaRows = db.prepare('SELECT taxid, parent_taxid, name FROM taxa_nodes').all() as {
    taxid: number
    parent_taxid: number | null
    name: string | null
  }[]
  const taxaMap = new Map<number, { parent: number | null; name: string | null }>()
  for (const t of taxaRows) taxaMap.set(t.taxid, { parent: t.parent_taxid, name: t.name })

  let matched = 0
  for (const [taxid, sp] of speciesByTaxid) {
    if (sp.ncbi_group !== 'viral') continue
    if (results.get(taxid)?.size_basis === 'species') continue

    let morph: ViralMorphology | undefined
    if (sp.family && VIRAL_MORPHOLOGY[sp.family]) {
      morph = VIRAL_MORPHOLOGY[sp.family]
    } else if (sp.class && VIRAL_MORPHOLOGY[sp.class]) {
      morph = VIRAL_MORPHOLOGY[sp.class]
    } else {
      let cur: number | null = taxid
      const visited = new Set<number>()
      while (cur != null && !visited.has(cur)) {
        visited.add(cur)
        const node = taxaMap.get(cur)
        if (!node) break
        if (node.name && VIRAL_MORPHOLOGY[node.name]) {
          morph = VIRAL_MORPHOLOGY[node.name]
          break
        }
        cur = node.parent
      }
    }

    if (!morph) continue
    const lengthM = morph.lengthNm * 1e-9
    const widthM = morph.widthNm != null ? morph.widthNm * 1e-9 : null
    const volumeM3 = computeMicrobeVolume(lengthM, widthM, morph.shape)
    const massG = volumeM3 * 1.05e6

    if (
      setSizeRecord(results, taxid, {
        body_length_m: lengthM,
        body_width_m: widthM,
        body_mass_g: massG,
        body_volume_m3: volumeM3,
        size_basis: 'family',
        size_source: 'viralzone-ictv',
      })
    ) {
      matched++
    }
  }
  return matched
}

// ---------------------------------------------------------------------------
// 5. FishBase (v24.07) — Actinopteri, Chondrichthyes, Jawless & Lobe-finned Fish
// ---------------------------------------------------------------------------

const FISH_CLASSES = new Set([
  'Actinopteri',
  'Chondrichthyes',
  'Cladistia',
  'Hyperoartia',
  'Myxini',
])
const FISH_FAMILIES = new Set([
  'Coelacanthidae',
  'Protopteridae',
  'Lepidosirenidae',
  'Ceratodontidae',
])

function isFishSpecies(sp: SpeciesDbRow): boolean {
  if (sp.ncbi_group !== 'vertebrate_other') return false
  if (sp.class && FISH_CLASSES.has(sp.class)) return true
  if (sp.family && FISH_FAMILIES.has(sp.family)) return true
  return false
}

async function loadFishBase(
  speciesByName: Map<string, SpeciesDbRow[]>,
  speciesByTaxid: Map<number, SpeciesDbRow>,
  results: Map<number, SizeRecord>
): Promise<{ speciesMatched: number; genusMatched: number }> {
  const csvDest = join(CACHE_DIR, 'fishbase_species.csv')
  if (!existsSync(csvDest) || statSync(csvDest).size === 0) {
    const pqPath = await ensureCachedFile(FISHBASE_PARQUET_URL, 'fishbase_species.parquet')
    console.log('Converting fishbase_species.parquet -> fishbase_species.csv via duckdb ...')
    execFileSync(
      'uv',
      [
        'run',
        '--with',
        'duckdb',
        'python',
        '-c',
        `import duckdb; duckdb.connect().execute("COPY (SELECT SpecCode, Genus, Species, Length, LTypeMaxM, CommonLength, Weight, WeightFemale FROM '${pqPath.replace(/'/g, "''")}') TO '${csvDest.replace(/'/g, "''")}' (HEADER, DELIMITER ',')")`,
      ],
      { stdio: 'inherit' }
    )
  }

  const rows = parseCsvRows(readFileSync(csvDest, 'utf8'))
  if (rows.length < 2) return { speciesMatched: 0, genusMatched: 0 }
  const header = rows[0]!.map(h => h.trim())
  const idx = {
    genus: header.indexOf('Genus'),
    species: header.indexOf('Species'),
    length: header.indexOf('Length'),
    commonLength: header.indexOf('CommonLength'),
    weight: header.indexOf('Weight'),
    weightFemale: header.indexOf('WeightFemale'),
  }

  const genusBuckets = new Map<string, { lengths: number[]; masses: number[] }>()
  let speciesMatched = 0

  for (let i = 1; i < rows.length; i++) {
    const r = rows[i]!
    if (r.length < header.length) continue
    const genus = r[idx.genus]?.trim()
    const species = r[idx.species]?.trim()
    if (!genus || !species) continue

    const commonLenCm = parsePositiveFloat(r[idx.commonLength])
    const maxLenCm = parsePositiveFloat(r[idx.length])
    const lengthCm = commonLenCm ?? maxLenCm
    const rawWeightG = parsePositiveFloat(r[idx.weight]) ?? parsePositiveFloat(r[idx.weightFemale])

    if (lengthCm == null && rawWeightG == null) continue

    const lengthM = lengthCm != null ? lengthCm / 100 : null
    const massG = rawWeightG ?? (lengthCm != null ? 0.01 * lengthCm ** 3 : null)
    const volumeM3 = massG != null ? massG * 1e-6 : null

    const gKey = genus.toLowerCase()
    let bucket = genusBuckets.get(gKey)
    if (!bucket) {
      bucket = { lengths: [], masses: [] }
      genusBuckets.set(gKey, bucket)
    }
    if (lengthM != null) bucket.lengths.push(lengthM)
    if (massG != null) bucket.masses.push(massG)

    const fullName = normalizeName(`${genus} ${species}`)
    const candidates = speciesByName.get(fullName)
    if (candidates) {
      for (const sp of candidates) {
        if (
          setSizeRecord(results, sp.species_taxid, {
            body_length_m: lengthM,
            body_width_m: null,
            body_mass_g: massG,
            body_volume_m3: volumeM3,
            size_basis: 'species',
            size_source: 'fishbase',
          })
        ) {
          speciesMatched++
        }
      }
    }
  }

  let genusMatched = 0
  for (const [taxid, sp] of speciesByTaxid) {
    if (!isFishSpecies(sp)) continue
    if (results.has(taxid)) continue
    if (!sp.genus) continue
    const bucket = genusBuckets.get(sp.genus.toLowerCase())
    if (!bucket || (!bucket.lengths.length && !bucket.masses.length)) continue
    const lengthM = median(bucket.lengths)
    const massG = median(bucket.masses)
    const volumeM3 = massG != null ? massG * 1e-6 : null
    if (
      setSizeRecord(results, taxid, {
        body_length_m: lengthM,
        body_width_m: null,
        body_mass_g: massG,
        body_volume_m3: volumeM3,
        size_basis: 'genus',
        size_source: 'fishbase',
      })
    ) {
      genusMatched++
    }
  }

  return { speciesMatched, genusMatched }
}

// ---------------------------------------------------------------------------
// 6. AmphiBIO (2017) — Amphibians
// ---------------------------------------------------------------------------

async function loadAmphiBio(
  speciesByName: Map<string, SpeciesDbRow[]>,
  speciesByTaxid: Map<number, SpeciesDbRow>,
  results: Map<number, SizeRecord>
): Promise<{ speciesMatched: number; genusMatched: number }> {
  const csvDest = join(CACHE_DIR, 'AmphiBIO_v1.csv')
  if (!existsSync(csvDest) || statSync(csvDest).size === 0) {
    const zipPath = await ensureCachedFile(AMPHIBIO_ZIP_URL, 'AmphiBIO_v1.zip')
    console.log('Extracting AmphiBIO_v1.csv from AmphiBIO_v1.zip ...')
    const csvBuf = execFileSync('unzip', ['-p', zipPath, 'AmphiBIO_v1.csv'], {
      maxBuffer: 20 * 1024 * 1024,
    })
    writeFileSync(csvDest, csvBuf)
  }

  const rows = parseCsvRows(readFileSync(csvDest, 'utf8'))
  if (rows.length < 2) return { speciesMatched: 0, genusMatched: 0 }
  const header = rows[0]!.map(h => h.trim())
  const idx = {
    genus: header.indexOf('Genus'),
    species: header.indexOf('Species'),
    massG: header.indexOf('Body_mass_g'),
    sizeMm: header.indexOf('Body_size_mm'),
  }

  const genusBuckets = new Map<string, { lengths: number[]; masses: number[] }>()
  let speciesMatched = 0

  for (let i = 1; i < rows.length; i++) {
    const r = rows[i]!
    if (r.length < header.length) continue
    const spName = normalizeName(r[idx.species])
    const genus = r[idx.genus]?.trim()
    const sizeMm = parsePositiveFloat(r[idx.sizeMm])
    const rawMassG = parsePositiveFloat(r[idx.massG])
    if (sizeMm == null && rawMassG == null) continue

    const lengthM = sizeMm != null ? sizeMm / 1000 : null
    const massG = rawMassG ?? (sizeMm != null ? 0.05 * (sizeMm / 10) ** 3 : null)
    const volumeM3 = massG != null ? massG * 1e-6 : null

    if (genus) {
      const gKey = genus.toLowerCase()
      let bucket = genusBuckets.get(gKey)
      if (!bucket) {
        bucket = { lengths: [], masses: [] }
        genusBuckets.set(gKey, bucket)
      }
      if (lengthM != null) bucket.lengths.push(lengthM)
      if (massG != null) bucket.masses.push(massG)
    }

    if (spName) {
      const candidates = speciesByName.get(spName)
      if (candidates) {
        for (const sp of candidates) {
          if (
            setSizeRecord(results, sp.species_taxid, {
              body_length_m: lengthM,
              body_width_m: null,
              body_mass_g: massG,
              body_volume_m3: volumeM3,
              size_basis: 'species',
              size_source: 'amphibio-2017',
            })
          ) {
            speciesMatched++
          }
        }
      }
    }
  }

  let genusMatched = 0
  for (const [taxid, sp] of speciesByTaxid) {
    if (sp.class !== 'Amphibia' || results.has(taxid) || !sp.genus) continue
    const bucket = genusBuckets.get(sp.genus.toLowerCase())
    if (!bucket || (!bucket.lengths.length && !bucket.masses.length)) continue
    const lengthM = median(bucket.lengths)
    const massG = median(bucket.masses)
    const volumeM3 = massG != null ? massG * 1e-6 : null
    if (
      setSizeRecord(results, taxid, {
        body_length_m: lengthM,
        body_width_m: null,
        body_mass_g: massG,
        body_volume_m3: volumeM3,
        size_basis: 'genus',
        size_source: 'amphibio-2017',
      })
    ) {
      genusMatched++
    }
  }

  return { speciesMatched, genusMatched }
}

// ---------------------------------------------------------------------------
// 7. ReptTraits (Oskyrko et al. 2024) — Lizards, Snakes, Turtles, Crocodilians
// ---------------------------------------------------------------------------

const REPTILE_FAMILIES = new Set([
  'Cheloniidae',
  'Emydidae',
  'Trionychidae',
  'Dermochelyidae',
  'Carettochelyidae',
  'Alligatoridae',
  'Crocodylidae',
  'Gavialidae',
  'Testudinidae',
  'Geoemydidae',
  'Kinosternidae',
  'Podocnemididae',
  'Pelomedusidae',
  'Chelydridae',
  'Sphenodontidae',
])

function isReptileSpecies(sp: SpeciesDbRow): boolean {
  if (sp.ncbi_group !== 'vertebrate_other') return false
  if (sp.class === 'Lepidosauria') return true
  if (sp.family && REPTILE_FAMILIES.has(sp.family)) return true
  return false
}

async function loadReptTraits(
  speciesByName: Map<string, SpeciesDbRow[]>,
  speciesByTaxid: Map<number, SpeciesDbRow>,
  results: Map<number, SizeRecord>
): Promise<{ speciesMatched: number; genusMatched: number }> {
  const csvDest = join(CACHE_DIR, 'ReptTraits_v1-2.csv')
  if (!existsSync(csvDest) || statSync(csvDest).size === 0) {
    const xlsxPath = await ensureCachedFile(REPT_TRAITS_XLSX_URL, 'ReptTraits_v1-2.xlsx')
    console.log('Converting ReptTraits_v1-2.xlsx -> ReptTraits_v1-2.csv via openpyxl ...')
    execFileSync(
      'uv',
      [
        'run',
        '--with',
        'openpyxl',
        'python',
        '-c',
        `import openpyxl, csv
wb = openpyxl.load_workbook('${xlsxPath.replace(/'/g, "''")}', read_only=True)
ws = wb['Data']
rows = ws.iter_rows(values_only=True)
with open('${csvDest.replace(/'/g, "''")}', 'w', newline='', encoding='utf-8') as f:
    w = csv.writer(f)
    for r in rows:
        w.writerow(r)`,
      ],
      { stdio: 'inherit' }
    )
  }

  const rows = parseCsvRows(readFileSync(csvDest, 'utf8'))
  if (rows.length < 2) return { speciesMatched: 0, genusMatched: 0 }
  const header = rows[0]!.map(h => h.trim())
  const idx = {
    species: header.indexOf('Species'),
    genus: header.indexOf('Genus'),
    massG: header.indexOf('Maximum body mass (g)'),
    tlMm: header.indexOf('Maximum total length ("TL", mm)'),
    svlMm: header.indexOf(
      'Maximum length ("SVL", mm)/straight carapace length for turtles ("SCL", mm)'
    ),
  }

  const genusBuckets = new Map<string, { lengths: number[]; masses: number[] }>()
  let speciesMatched = 0

  for (let i = 1; i < rows.length; i++) {
    const r = rows[i]!
    if (r.length < header.length) continue
    const spName = normalizeName(r[idx.species])
    const genus = r[idx.genus]?.trim()
    const massG = parsePositiveFloat(r[idx.massG])
    const tlMm = parsePositiveFloat(r[idx.tlMm])
    const svlMm = parsePositiveFloat(r[idx.svlMm])
    const lengthMm = tlMm ?? svlMm
    if (lengthMm == null && massG == null) continue

    const lengthM = lengthMm != null ? lengthMm / 1000 : null
    const volumeM3 = massG != null ? massG * 1e-6 : null

    if (genus) {
      const gKey = genus.toLowerCase()
      let bucket = genusBuckets.get(gKey)
      if (!bucket) {
        bucket = { lengths: [], masses: [] }
        genusBuckets.set(gKey, bucket)
      }
      if (lengthM != null) bucket.lengths.push(lengthM)
      if (massG != null) bucket.masses.push(massG)
    }

    if (spName) {
      const candidates = speciesByName.get(spName)
      if (candidates) {
        for (const sp of candidates) {
          if (
            setSizeRecord(results, sp.species_taxid, {
              body_length_m: lengthM,
              body_width_m: null,
              body_mass_g: massG,
              body_volume_m3: volumeM3,
              size_basis: 'species',
              size_source: 'repttraits-2024',
            })
          ) {
            speciesMatched++
          }
        }
      }
    }
  }

  let genusMatched = 0
  for (const [taxid, sp] of speciesByTaxid) {
    if (!isReptileSpecies(sp) || results.has(taxid) || !sp.genus) continue
    const bucket = genusBuckets.get(sp.genus.toLowerCase())
    if (!bucket || (!bucket.lengths.length && !bucket.masses.length)) continue
    const lengthM = median(bucket.lengths)
    const massG = median(bucket.masses)
    const volumeM3 = massG != null ? massG * 1e-6 : null
    if (
      setSizeRecord(results, taxid, {
        body_length_m: lengthM,
        body_width_m: null,
        body_mass_g: massG,
        body_volume_m3: volumeM3,
        size_basis: 'genus',
        size_source: 'repttraits-2024',
      })
    ) {
      genusMatched++
    }
  }

  return { speciesMatched, genusMatched }
}

// ---------------------------------------------------------------------------
// 8. GIFT (Global Inventory of Floras and Traits) — Vascular Plants
// ---------------------------------------------------------------------------

interface GiftCache {
  species: Record<string, number>
  genus: Record<string, number>
}

async function fetchGiftPaginated<T>(query: string, extra = ''): Promise<T[]> {
  const all: T[] = []
  let startat = 0
  while (true) {
    const url = `${GIFT_API_URL}?query=${query}${extra}&startat=${startat}`
    const res = await fetch(url, { headers: { 'User-Agent': 'TreeOfLife-Enricher/1.0' } })
    if (!res.ok) throw new Error(`GIFT ${query} failed: HTTP ${res.status}`)
    const page = (await res.json()) as T[]
    if (!Array.isArray(page) || page.length === 0) break
    all.push(...page)
    startat += page.length
    if (page.length < 10000) break
  }
  return all
}

async function loadGiftPlants(
  speciesByName: Map<string, SpeciesDbRow[]>,
  speciesByTaxid: Map<number, SpeciesDbRow>,
  results: Map<number, SizeRecord>
): Promise<{ speciesMatched: number; genusMatched: number }> {
  const cachePath = join(CACHE_DIR, 'gift_plant_heights.json')
  let cache: GiftCache

  if (existsSync(cachePath) && statSync(cachePath).size > 0) {
    cache = JSON.parse(readFileSync(cachePath, 'utf8')) as GiftCache
  } else {
    console.log('Downloading GIFT plant species & height traits (1.6.3 mean, 1.6.2 max) ...')
    const [spRows, meanRows, maxRows] = await Promise.all([
      fetchGiftPaginated<{ work_ID: number; work_genus: string; work_species: string }>('species'),
      fetchGiftPaginated<{ work_ID: number; trait_value: string }>('traits', '&traitid=1.6.3'),
      fetchGiftPaginated<{ work_ID: number; trait_value: string }>('traits', '&traitid=1.6.2'),
    ])

    const heightById = new Map<number, number>()
    for (const r of maxRows) {
      const v = parsePositiveFloat(r.trait_value)
      if (v != null && v <= 120) heightById.set(r.work_ID, v)
    }
    for (const r of meanRows) {
      const v = parsePositiveFloat(r.trait_value)
      if (v != null && v <= 120) heightById.set(r.work_ID, v)
    }

    const spMap: Record<string, number> = {}
    const genusLists = new Map<string, number[]>()
    for (const sp of spRows) {
      const h = heightById.get(sp.work_ID)
      if (h == null) continue
      const norm = normalizeName(sp.work_species)
      if (norm) spMap[norm] = h
      if (sp.work_genus) {
        const g = sp.work_genus.toLowerCase()
        let arr = genusLists.get(g)
        if (!arr) {
          arr = []
          genusLists.set(g, arr)
        }
        arr.push(h)
      }
    }

    const genusMap: Record<string, number> = {}
    for (const [g, arr] of genusLists) {
      const m = median(arr)
      if (m != null) genusMap[g] = m
    }

    cache = { species: spMap, genus: genusMap }
    mkdirSync(CACHE_DIR, { recursive: true })
    writeFileSync(cachePath, JSON.stringify(cache))
    console.log(
      `  Cached gift_plant_heights.json (${Object.keys(spMap).length} species, ${Object.keys(genusMap).length} genera)`
    )
  }

  let speciesMatched = 0
  let genusMatched = 0

  for (const [taxid, sp] of speciesByTaxid) {
    if (sp.ncbi_group !== 'plant') continue
    const norm = normalizeName(sp.scientific_name)
    const spH = cache.species[norm]
    if (spH != null) {
      if (
        setSizeRecord(results, taxid, {
          body_length_m: spH,
          body_width_m: null,
          body_mass_g: null,
          body_volume_m3: null,
          size_basis: 'species',
          size_source: 'gift-2020',
        })
      ) {
        speciesMatched++
      }
      continue
    }
    if (sp.genus) {
      const gH = cache.genus[sp.genus.toLowerCase()]
      if (gH != null && !results.has(taxid)) {
        if (
          setSizeRecord(results, taxid, {
            body_length_m: gH,
            body_width_m: null,
            body_mass_g: null,
            body_volume_m3: null,
            size_basis: 'genus',
            size_source: 'gift-2020',
          })
        ) {
          genusMatched++
        }
      }
    }
  }

  return { speciesMatched, genusMatched }
}

// ---------------------------------------------------------------------------
// 9. FungalTraits (Põlme et al. 2020 + traitecoevo/fungaltraits) — Fungi
// ---------------------------------------------------------------------------

const FUNGAL_CLASS_MORPHOLOGY: Record<string, { lengthUm: number; widthUm: number }> = {
  // Yeasts & dimorphic yeasts (single-cell unicellular fungi)
  Saccharomycetes: { lengthUm: 6, widthUm: 4.5 },
  Pichiomycetes: { lengthUm: 6, widthUm: 4 },
  Schizosaccharomycetes: { lengthUm: 9, widthUm: 3.5 },
  Lipomycetes: { lengthUm: 6.5, widthUm: 5 },
  Dipodascomycetes: { lengthUm: 7, widthUm: 4.5 },
  Malasseziomycetes: { lengthUm: 4.5, widthUm: 3 },
  Tremellomycetes: { lengthUm: 6, widthUm: 5 },
  Cystobasidiomycetes: { lengthUm: 6, widthUm: 4 },
  Microbotryomycetes: { lengthUm: 6, widthUm: 4 },
  Saitoellomycetes: { lengthUm: 6, widthUm: 4 },
  Pneumocystomycetes: { lengthUm: 5, widthUm: 4 },
  Taphrinomycetes: { lengthUm: 7, widthUm: 4.5 },
  // Filamentous Ascomycota (typical conidium / hyphal cell unit)
  Eurotiomycetes: { lengthUm: 8, widthUm: 5 },
  Sordariomycetes: { lengthUm: 10, widthUm: 5 },
  Dothideomycetes: { lengthUm: 14, widthUm: 6 },
  Leotiomycetes: { lengthUm: 10, widthUm: 4.5 },
  Orbiliomycetes: { lengthUm: 12, widthUm: 4 },
  Xylonomycetes: { lengthUm: 10, widthUm: 4 },
  Lecanoromycetes: { lengthUm: 20000, widthUm: 10000 }, // lichen thallus ~2 cm
  Pezizomycetes: { lengthUm: 25000, widthUm: 15000 }, // cup-fungus apothecium ~2.5 cm
  // Macro-Basidiomycota (sporocarp) & rusts/smuts
  Agaricomycetes: { lengthUm: 50000, widthUm: 35000 }, // mushroom sporocarp ~5 cm
  Dacrymycetes: { lengthUm: 15000, widthUm: 8000 }, // jelly fungus ~1.5 cm
  Ustilaginomycetes: { lengthUm: 10, widthUm: 9 },
  Exobasidiomycetes: { lengthUm: 12, widthUm: 4 },
  Pucciniomycetes: { lengthUm: 25, widthUm: 18 },
  Mixiomycetes: { lengthUm: 8, widthUm: 5 },
  Wallemiomycetes: { lengthUm: 4, widthUm: 3.5 },
  // Mucoromycota, Chytridiomycota, Glomeromycota (sporangia / spores)
  Mucoromycetes: { lengthUm: 25, widthUm: 20 },
  Mortierellomycetes: { lengthUm: 15, widthUm: 12 },
  Umbelopsidomycetes: { lengthUm: 10, widthUm: 8 },
  Calcarisporiellomycetes: { lengthUm: 12, widthUm: 8 },
  Kickxellomycetes: { lengthUm: 15, widthUm: 5 },
  Chytridiomycetes: { lengthUm: 25, widthUm: 25 },
  Glomeromycetes: { lengthUm: 120, widthUm: 120 },
}

const MACRO_FRUITBODY_LENGTH_M: Record<string, number> = {
  agaricoid: 0.06,
  boletioid: 0.09,
  cantharelloid: 0.05,
  clavarioid: 0.05,
  corticioid: 0.03,
  cyphelloid: 0.005,
  gasteroid: 0.04,
  hydnoid: 0.06,
  phalloid: 0.1,
  polyporoid: 0.08,
  ramarioid: 0.07,
  tremelloid: 0.03,
  apothecium: 0.015,
  stroma: 0.02,
}

async function loadFungalTraits(
  speciesByName: Map<string, SpeciesDbRow[]>,
  speciesByTaxid: Map<number, SpeciesDbRow>,
  results: Map<number, SizeRecord>
): Promise<{ speciesMatched: number; genusMatched: number; familyMatched: number }> {
  const [funPath, polmePath] = await Promise.all([
    ensureCachedFile(FUNGAL_TRAITS_FUN_URL, 'funtothefun.csv'),
    ensureCachedFile(FUNGAL_TRAITS_POLME_URL, 'Polme_FungalTraits_1.2.csv'),
  ])

  // 1. Parse funtothefun.csv (spore_length, spore_width, fruiting_body_size)
  const funRows = parseCsvRows(readFileSync(funPath, 'utf8'))
  const funSpTraits = new Map<
    string,
    { sporeLenUm: number[]; sporeWidUm: number[]; fruitMm2: number[] }
  >()
  const funGenusTraits = new Map<
    string,
    { sporeLenUm: number[]; sporeWidUm: number[]; fruitMm2: number[] }
  >()

  if (funRows.length > 1) {
    const hdr = funRows[0]!.map(h => h.trim())
    const iSp = hdr.indexOf('speciesMatched')
    const iTrait = hdr.indexOf('trait_name')
    const iVal = hdr.indexOf('value')
    for (let i = 1; i < funRows.length; i++) {
      const r = funRows[i]!
      if (r.length <= Math.max(iSp, iTrait, iVal)) continue
      const spName = normalizeName(r[iSp])
      const trait = r[iTrait]?.trim()
      const val = parsePositiveFloat(r[iVal])
      if (!spName || !trait || val == null) continue
      if (trait !== 'spore_length' && trait !== 'spore_width' && trait !== 'fruiting_body_size') {
        continue
      }

      const genus = spName.split(' ')[0]!
      for (const [map, key] of [
        [funSpTraits, spName],
        [funGenusTraits, genus],
      ] as const) {
        let entry = map.get(key)
        if (!entry) {
          entry = { sporeLenUm: [], sporeWidUm: [], fruitMm2: [] }
          map.set(key, entry)
        }
        if (trait === 'spore_length') entry.sporeLenUm.push(val)
        else if (trait === 'spore_width') entry.sporeWidUm.push(val)
        else if (trait === 'fruiting_body_size') entry.fruitMm2.push(val)
      }
    }
  }

  let speciesMatched = 0
  for (const [spName, t] of funSpTraits) {
    const candidates = speciesByName.get(spName)
    if (!candidates) continue
    const fruitMm2 = median(t.fruitMm2)
    const spLenUm = median(t.sporeLenUm)
    const spWidUm = median(t.sporeWidUm)
    const lengthM =
      fruitMm2 != null ? Math.sqrt(fruitMm2) / 1000 : spLenUm != null ? spLenUm * 1e-6 : null
    const widthM = spWidUm != null ? spWidUm * 1e-6 : null
    if (lengthM == null) continue
    const volumeM3 =
      fruitMm2 != null
        ? (Math.PI / 6) * lengthM ** 3 * 0.15
        : computeMicrobeVolume(lengthM, widthM, 'rod')
    const massG = volumeM3 * 1.05e6

    for (const sp of candidates) {
      if (sp.ncbi_group !== 'fungi') continue
      if (
        setSizeRecord(results, sp.species_taxid, {
          body_length_m: lengthM,
          body_width_m: widthM,
          body_mass_g: massG,
          body_volume_m3: volumeM3,
          size_basis: 'species',
          size_source: 'fungaltraits-2020',
        })
      ) {
        speciesMatched++
      }
    }
  }

  // 2. Parse Polme_FungalTraits_1.2.csv (genus Growth_form & Fruitbody_type)
  const polmeRows = parseCsvRows(readFileSync(polmePath, 'utf8'))
  const polmeGenus = new Map<string, { growth: string; fruit: string }>()
  if (polmeRows.length > 1) {
    const hdr = polmeRows[0]!.map(h => h.trim())
    const iGen = hdr.indexOf('GENUS')
    const iGrowth = hdr.indexOf('Growth_form_template')
    const iFruit = hdr.indexOf('Fruitbody_type_template')
    for (let i = 1; i < polmeRows.length; i++) {
      const r = polmeRows[i]!
      if (r.length <= Math.max(iGen, iGrowth, iFruit)) continue
      const g = r[iGen]?.trim().toLowerCase()
      if (!g) continue
      polmeGenus.set(g, {
        growth: (r[iGrowth] ?? '').trim().toLowerCase(),
        fruit: (r[iFruit] ?? '').trim().toLowerCase(),
      })
    }
  }

  let genusMatched = 0
  let familyMatched = 0

  for (const [taxid, sp] of speciesByTaxid) {
    if (sp.ncbi_group !== 'fungi' || results.has(taxid)) continue

    const gKey = sp.genus?.toLowerCase()
    if (gKey) {
      const ft = funGenusTraits.get(gKey)
      if (ft && (ft.fruitMm2.length || ft.sporeLenUm.length)) {
        const fruitMm2 = median(ft.fruitMm2)
        const spLenUm = median(ft.sporeLenUm)
        const spWidUm = median(ft.sporeWidUm)
        const lengthM = fruitMm2 != null ? Math.sqrt(fruitMm2) / 1000 : spLenUm! * 1e-6
        const widthM = spWidUm != null ? spWidUm * 1e-6 : null
        const volumeM3 =
          fruitMm2 != null
            ? (Math.PI / 6) * lengthM ** 3 * 0.15
            : computeMicrobeVolume(lengthM, widthM, 'rod')
        if (
          setSizeRecord(results, taxid, {
            body_length_m: lengthM,
            body_width_m: widthM,
            body_mass_g: volumeM3 * 1.05e6,
            body_volume_m3: volumeM3,
            size_basis: 'genus',
            size_source: 'fungaltraits-2020',
          })
        ) {
          genusMatched++
          continue
        }
      }

      const polme = polmeGenus.get(gKey)
      if (polme) {
        let lengthM: number | null = null
        let widthM: number | null = null
        let volumeM3: number | null = null
        if (polme.fruit && MACRO_FRUITBODY_LENGTH_M[polme.fruit]) {
          lengthM = MACRO_FRUITBODY_LENGTH_M[polme.fruit]!
          widthM = lengthM * 0.6
          volumeM3 = (Math.PI / 6) * lengthM ** 3 * 0.15
        } else if (polme.growth.includes('yeast')) {
          lengthM = 6e-6
          widthM = 4.5e-6
          volumeM3 = computeMicrobeVolume(lengthM, widthM, 'rod')
        } else if (polme.growth.includes('zoospor')) {
          lengthM = 20e-6
          widthM = 20e-6
          volumeM3 = computeMicrobeVolume(lengthM, widthM, 'sphere')
        } else if (polme.growth) {
          lengthM = 10e-6
          widthM = 5e-6
          volumeM3 = computeMicrobeVolume(lengthM, widthM, 'rod')
        }
        if (lengthM != null && volumeM3 != null) {
          if (
            setSizeRecord(results, taxid, {
              body_length_m: lengthM,
              body_width_m: widthM,
              body_mass_g: volumeM3 * 1.05e6,
              body_volume_m3: volumeM3,
              size_basis: 'genus',
              size_source: 'fungaltraits-2020',
            })
          ) {
            genusMatched++
            continue
          }
        }
      }
    }

    // Class / family fallback
    const morph = (sp.class && FUNGAL_CLASS_MORPHOLOGY[sp.class]) ?? { lengthUm: 8, widthUm: 5 }
    const lengthM = morph.lengthUm * 1e-6
    const widthM = morph.widthUm * 1e-6
    const volumeM3 =
      morph.lengthUm >= 1000
        ? (Math.PI / 6) * lengthM * widthM ** 2 * 0.15
        : computeMicrobeVolume(lengthM, widthM, 'rod')
    if (
      setSizeRecord(results, taxid, {
        body_length_m: lengthM,
        body_width_m: widthM,
        body_mass_g: volumeM3 * 1.05e6,
        body_volume_m3: volumeM3,
        size_basis: 'family',
        size_source: 'fungaltraits-2020',
      })
    ) {
      familyMatched++
    }
  }

  return { speciesMatched, genusMatched, familyMatched }
}

// ---------------------------------------------------------------------------
// 10. Invertebrates — WoRMS REST API + Rainford et al. (2016) / Family Table
// ---------------------------------------------------------------------------

const MARINE_INV_CLASSES = new Set([
  'Bivalvia',
  'Malacostraca',
  'Anthozoa',
  'Gastropoda',
  'Ascidiacea',
  'Branchiopoda',
  'Leptocardii',
  'Echinoidea',
  'Hydrozoa',
  'Copepoda',
  'Asteroidea',
  'Demospongiae',
  'Crinoidea',
  'Cephalopoda',
  'Thecostraca',
  'Merostomata',
  'Homoscleromorpha',
  'Thaliacea',
  'Tentaculata',
  'Scyphozoa',
  'Priapulimorpha',
  'Polyplacophora',
  'Pilidiophora',
  'Palaeonemertea',
  'Ophiuroidea',
  'Lingulata',
  'Holothuroidea',
  'Gymnolaemata',
  'Calcarea',
  'Appendicularia',
])

function parseWormsUnitToMeters(val: number, unit: string | undefined): number | null {
  const u = (unit ?? '').trim().toLowerCase()
  if (u === 'm' || u === 'meter' || u === 'meters') return val
  if (u === 'cm' || u === 'centimeter' || u === 'centimeters') return val * 1e-2
  if (u === 'mm' || u === 'millimeter' || u === 'millimeters') return val * 1e-3
  if (u === 'µm' || u === 'um' || u === 'micrometer' || u === 'micrometers') return val * 1e-6
  return null
}

async function loadWormsInvertebrates(
  speciesByTaxid: Map<number, SpeciesDbRow>,
  results: Map<number, SizeRecord>
): Promise<number> {
  mkdirSync(CACHE_DIR, { recursive: true })
  const cachePath = join(CACHE_DIR, 'worms_cache.json')
  let cache: Record<string, number | null> = {}
  if (existsSync(cachePath)) {
    try {
      cache = JSON.parse(readFileSync(cachePath, 'utf8')) as Record<string, number | null>
    } catch {
      cache = {}
    }
  }

  const targets: SpeciesDbRow[] = []
  for (const [taxid, sp] of speciesByTaxid) {
    if (sp.ncbi_group !== 'invertebrate' || results.has(taxid)) continue
    if (sp.class && MARINE_INV_CLASSES.has(sp.class)) {
      targets.push(sp)
    }
  }

  const uncached = targets.filter(sp => !(sp.scientific_name in cache))
  if (uncached.length > 0) {
    console.log(`Querying WoRMS REST API for ${uncached.length} marine invertebrates ...`)
    const CONCURRENCY = 8
    for (let i = 0; i < uncached.length; i += CONCURRENCY) {
      const batch = uncached.slice(i, i + CONCURRENCY)
      await Promise.all(
        batch.map(async sp => {
          let bestLengthM: number | null = null
          try {
            const idRes = await fetch(
              `${WORMS_API_URL}/AphiaIDByName/${encodeURIComponent(sp.scientific_name)}?marine_only=false`,
              { signal: AbortSignal.timeout(8000) }
            )
            if (idRes.ok && idRes.status !== 204) {
              const aphiaId = Number.parseInt(await idRes.text(), 10)
              if (Number.isInteger(aphiaId) && aphiaId > 0) {
                const attrRes = await fetch(
                  `${WORMS_API_URL}/AphiaAttributesByAphiaID/${aphiaId}?include_inherited=false`,
                  { signal: AbortSignal.timeout(8000) }
                )
                if (attrRes.ok && attrRes.status !== 204) {
                  const attrs = (await attrRes.json()) as Array<{
                    measurementTypeID?: number
                    measurementValue?: string
                    children?: Array<{ measurementTypeID?: number; measurementValue?: string }>
                  }>
                  const sizes: number[] = []
                  for (const a of attrs) {
                    if (a.measurementTypeID !== 15) continue
                    const v = parsePositiveFloat(a.measurementValue)
                    if (v == null) continue
                    const unitChild = a.children?.find(c => c.measurementTypeID === 17)
                    const m = parseWormsUnitToMeters(v, unitChild?.measurementValue)
                    if (m != null && m > 0 && m < 30) sizes.push(m)
                  }
                  bestLengthM = median(sizes)
                }
              }
            }
          } catch {
            // ignore transient network errors
          }
          cache[sp.scientific_name] = bestLengthM
        })
      )
      writeFileSync(cachePath, JSON.stringify(cache))
    }
  }

  let matched = 0
  for (const sp of targets) {
    const lenM = cache[sp.scientific_name]
    if (lenM == null) continue
    if (
      setSizeRecord(results, sp.species_taxid, {
        body_length_m: lenM,
        body_width_m: null,
        body_mass_g: null,
        body_volume_m3: null,
        size_basis: 'species',
        size_source: 'worms',
      })
    ) {
      matched++
    }
  }
  return matched
}

// Insect family body lengths (mm) from Rainford et al. (2016) & entomological references
const INSECT_FAMILY_MM: Record<string, number> = {
  Drosophilidae: 2.5,
  Culicidae: 5.5,
  Formicidae: 5.0,
  Apidae: 13.0,
  Tephritidae: 5.0,
  Nymphalidae: 24.0,
  Aphididae: 2.2,
  Braconidae: 4.5,
  Pieridae: 22.0,
  Vespidae: 15.0,
  Curculionidae: 6.5,
  Tortricidae: 8.5,
  Acrididae: 32.0,
  Halictidae: 8.0,
  Chrysomelidae: 6.0,
  Colletidae: 9.0,
  Diprionidae: 8.0,
  Muscidae: 7.0,
  Noctuidae: 18.0,
  Tenebrionidae: 11.0,
  Papilionidae: 32.0,
  Pyralidae: 11.0,
  Andrenidae: 10.0,
  Megachilidae: 11.0,
  Ichneumonidae: 11.0,
  Chironomidae: 4.0,
  Cecidomyiidae: 2.5,
  Calliphoridae: 9.0,
  Sarcophagidae: 10.0,
  Syrphidae: 10.0,
  Tabanidae: 14.0,
  Simuliidae: 3.0,
  Psychodidae: 2.5,
  Ceratopogonidae: 2.0,
  Triatomidae: 22.0,
  Reduviidae: 16.0,
  Pentatomidae: 11.0,
  Lygaeidae: 6.0,
  Miridae: 5.0,
  Cicadellidae: 5.0,
  Delphacidae: 3.5,
  Psyllidae: 2.5,
  Aleyrodidae: 1.5,
  Coccidae: 3.0,
  Carabidae: 11.0,
  Staphylinidae: 6.5,
  Scarabaeidae: 16.0,
  Cerambycidae: 18.0,
  Coccinellidae: 5.5,
  Elateridae: 10.0,
  Buprestidae: 12.0,
  Silphidae: 16.0,
  Lampyridae: 11.0,
  Dermestidae: 4.0,
  Bostrichidae: 5.0,
  Nitidulidae: 3.5,
  Geometridae: 16.0,
  Sphingidae: 40.0,
  Saturniidae: 38.0,
  Crambidae: 12.0,
  Plutellidae: 7.0,
  Bombycidae: 22.0,
  Hesperiidae: 16.0,
  Lycaenidae: 13.0,
  Tenthredinidae: 8.5,
  Cynipidae: 3.0,
  Chalcididae: 4.5,
  Pteromalidae: 2.5,
  Trichogrammatidae: 0.6,
  Bethylidae: 3.5,
  Sphecidae: 18.0,
  Crabronidae: 10.0,
  Pompilidae: 14.0,
  Blattidae: 28.0,
  Ectobiidae: 13.0,
  Termitidae: 6.0,
  Rhinotermitidae: 5.5,
  Gryllidae: 20.0,
  Tettigoniidae: 30.0,
  Libellulidae: 42.0,
  Coenagrionidae: 32.0,
  Baetidae: 7.0,
  Hydropsychidae: 10.0,
  Pulicidae: 2.5,
  Pediculidae: 2.5,
  Thripidae: 1.5,
}

// Non-insect invertebrate family/class fallback lengths (mm)
const INVERTEBRATE_CLASS_MM: Record<string, number> = {
  Insecta: 8.0,
  Arachnida: 6.0,
  Bivalvia: 55.0,
  Malacostraca: 45.0,
  Anthozoa: 40.0,
  Gastropoda: 30.0,
  Ascidiacea: 45.0,
  Chromadorea: 1.2,
  Branchiopoda: 2.5,
  Leptocardii: 45.0,
  Echinoidea: 55.0,
  Hydrozoa: 15.0,
  Copepoda: 1.5,
  Asteroidea: 100.0,
  Trematoda: 5.0,
  Enteropneusta: 120.0,
  Demospongiae: 100.0,
  Crinoidea: 120.0,
  Cephalopoda: 200.0,
  Thecostraca: 15.0,
  Merostomata: 350.0,
  Homoscleromorpha: 50.0,
  Uniplacotomia: 2.0,
  Thaliacea: 40.0,
  Tentaculata: 40.0,
  Scyphozoa: 150.0,
  Priapulimorpha: 80.0,
  Polyplacophora: 35.0,
  Pilidiophora: 80.0,
  Palaeonemertea: 80.0,
  Ophiuroidea: 80.0,
  Lingulata: 35.0,
  Holothuroidea: 150.0,
  Gymnolaemata: 20.0,
  Gordioida: 150.0,
  Eutardigrada: 0.4,
  Enoplea: 2.0,
  Collembola: 1.5,
  Clitellata: 80.0,
  Cestoda: 200.0,
  Calcarea: 30.0,
  Appendicularia: 5.0,
}

function loadInvertebrateFamilies(
  speciesByTaxid: Map<number, SpeciesDbRow>,
  results: Map<number, SizeRecord>
): number {
  let matched = 0
  for (const [taxid, sp] of speciesByTaxid) {
    if (sp.ncbi_group !== 'invertebrate' || results.has(taxid)) continue

    let lengthMm: number | null = null
    let source = 'invertebrate-family'
    if (sp.family && INSECT_FAMILY_MM[sp.family] != null) {
      lengthMm = INSECT_FAMILY_MM[sp.family]!
      source = 'rainford-2016'
    } else if (sp.class && INVERTEBRATE_CLASS_MM[sp.class] != null) {
      lengthMm = INVERTEBRATE_CLASS_MM[sp.class]!
      source = sp.class === 'Insecta' ? 'rainford-2016' : 'invertebrate-family'
    }
    if (lengthMm == null) continue

    const lengthM = lengthMm / 1000
    const massG = 0.03 * (lengthMm / 10) ** 2.7
    const volumeM3 = massG * 1e-6
    if (
      setSizeRecord(results, taxid, {
        body_length_m: lengthM,
        body_width_m: null,
        body_mass_g: massG,
        body_volume_m3: volumeM3,
        size_basis: 'family',
        size_source: source,
      })
    ) {
      matched++
    }
  }
  return matched
}

// ---------------------------------------------------------------------------
// 11. Protozoa / Protists — Curated Cell Size & Biovolume Table (BNID / Nordic Microalgae)
// ---------------------------------------------------------------------------

interface ProtistMorphology {
  lengthUm: number
  widthUm: number
  shape: 'sphere' | 'rod' | 'filament'
}

const PROTIST_GENUS_MORPHOLOGY: Record<string, ProtistMorphology> = {
  Plasmodium: { lengthUm: 7, widthUm: 3, shape: 'rod' },
  Leishmania: { lengthUm: 12, widthUm: 3, shape: 'rod' },
  Cryptosporidium: { lengthUm: 5, widthUm: 4.5, shape: 'sphere' },
  Trypanosoma: { lengthUm: 20, widthUm: 2.5, shape: 'filament' },
  Babesia: { lengthUm: 3, widthUm: 2, shape: 'rod' },
  Eimeria: { lengthUm: 22, widthUm: 18, shape: 'rod' },
  Phytophthora: { lengthUm: 35, widthUm: 22, shape: 'rod' },
  Entamoeba: { lengthUm: 25, widthUm: 20, shape: 'sphere' },
  Theileria: { lengthUm: 2, widthUm: 1.5, shape: 'rod' },
  Naegleria: { lengthUm: 18, widthUm: 12, shape: 'rod' },
  Blastocystis: { lengthUm: 10, widthUm: 10, shape: 'sphere' },
  Porospora: { lengthUm: 100, widthUm: 25, shape: 'rod' },
  Dictyostelium: { lengthUm: 10, widthUm: 10, shape: 'sphere' },
  Saprolegnia: { lengthUm: 40, widthUm: 20, shape: 'filament' },
  Aphanomyces: { lengthUm: 12, widthUm: 8, shape: 'filament' },
  Acanthamoeba: { lengthUm: 25, widthUm: 20, shape: 'sphere' },
  Thecamonas: { lengthUm: 7, widthUm: 4, shape: 'rod' },
  Histomonas: { lengthUm: 12, widthUm: 10, shape: 'sphere' },
  Fonticula: { lengthUm: 10, widthUm: 10, shape: 'sphere' },
  Giardia: { lengthUm: 14, widthUm: 8, shape: 'rod' },
  Spironucleus: { lengthUm: 9, widthUm: 5, shape: 'rod' },
  Emiliania: { lengthUm: 6, widthUm: 6, shape: 'sphere' },
  Perkinsus: { lengthUm: 8, widthUm: 8, shape: 'sphere' },
  Monocercomonoides: { lengthUm: 10, widthUm: 6, shape: 'rod' },
  Trichomonas: { lengthUm: 15, widthUm: 8, shape: 'rod' },
  Tritrichomonas: { lengthUm: 15, widthUm: 7, shape: 'rod' },
  Phaeodactylum: { lengthUm: 22, widthUm: 4, shape: 'rod' },
  Cyanidioschyzon: { lengthUm: 2, widthUm: 2, shape: 'sphere' },
  Galdieria: { lengthUm: 6, widthUm: 6, shape: 'sphere' },
  Bigelowiella: { lengthUm: 7, widthUm: 5, shape: 'sphere' },
  Monosiga: { lengthUm: 5, widthUm: 4, shape: 'sphere' },
  Salpingoeca: { lengthUm: 8, widthUm: 5, shape: 'rod' },
  Cyclospora: { lengthUm: 9, widthUm: 9, shape: 'sphere' },
  Gregarina: { lengthUm: 150, widthUm: 40, shape: 'rod' },
  Besnoitia: { lengthUm: 7, widthUm: 2.5, shape: 'rod' },
  Cystoisospora: { lengthUm: 28, widthUm: 14, shape: 'rod' },
  Neospora: { lengthUm: 6, widthUm: 2, shape: 'rod' },
  Toxoplasma: { lengthUm: 6, widthUm: 2, shape: 'rod' },
  Cryptomonas: { lengthUm: 20, widthUm: 10, shape: 'rod' },
  Guillardia: { lengthUm: 12, widthUm: 7, shape: 'rod' },
  Hemiselmis: { lengthUm: 6, widthUm: 4, shape: 'rod' },
  Acytostelium: { lengthUm: 8, widthUm: 8, shape: 'sphere' },
  Heterostelium: { lengthUm: 10, widthUm: 10, shape: 'sphere' },
  Cavenderia: { lengthUm: 10, widthUm: 10, shape: 'sphere' },
  Microchloropsis: { lengthUm: 2.5, widthUm: 2.5, shape: 'sphere' },
  Capsaspora: { lengthUm: 5, widthUm: 5, shape: 'sphere' },
  Chondrus: { lengthUm: 100000, widthUm: 30000, shape: 'rod' }, // Irish moss red macroalga ~10 cm
  Sphaeroforma: { lengthUm: 10, widthUm: 10, shape: 'sphere' },
  Leptomonas: { lengthUm: 12, widthUm: 3, shape: 'rod' },
  Porcisia: { lengthUm: 10, widthUm: 3, shape: 'rod' },
  Ichthyophthirius: { lengthUm: 500, widthUm: 400, shape: 'sphere' },
  Paramecium: { lengthUm: 200, widthUm: 50, shape: 'rod' },
  Tetrahymena: { lengthUm: 50, widthUm: 25, shape: 'rod' },
  Aureococcus: { lengthUm: 2, widthUm: 2, shape: 'sphere' },
  Bremia: { lengthUm: 20, widthUm: 18, shape: 'sphere' },
  Plasmopara: { lengthUm: 22, widthUm: 16, shape: 'rod' },
  Thalassiosira: { lengthUm: 15, widthUm: 15, shape: 'sphere' },
}

const PROTIST_CLASS_MORPHOLOGY: Record<string, ProtistMorphology> = {
  Aconoidasida: { lengthUm: 5, widthUm: 2.5, shape: 'rod' },
  Conoidasida: { lengthUm: 12, widthUm: 6, shape: 'rod' },
  Kinetoplastea: { lengthUm: 15, widthUm: 3, shape: 'rod' },
  Oligohymenophorea: { lengthUm: 100, widthUm: 40, shape: 'rod' },
  Peronosporomycetes: { lengthUm: 25, widthUm: 18, shape: 'rod' },
  Saprolegniomycetes: { lengthUm: 30, widthUm: 15, shape: 'filament' },
  Eumycetozoa: { lengthUm: 10, widthUm: 10, shape: 'sphere' },
  Bacillariophyceae: { lengthUm: 25, widthUm: 8, shape: 'rod' },
  Thalassiosirophyceae: { lengthUm: 20, widthUm: 20, shape: 'sphere' },
  Cryptophyceae: { lengthUm: 12, widthUm: 7, shape: 'rod' },
}

function loadProtozoa(
  speciesByTaxid: Map<number, SpeciesDbRow>,
  results: Map<number, SizeRecord>
): { genusMatched: number; familyMatched: number } {
  let genusMatched = 0
  let familyMatched = 0
  for (const [taxid, sp] of speciesByTaxid) {
    if (sp.ncbi_group !== 'protozoa' || results.has(taxid)) continue

    let morph: ProtistMorphology | undefined
    let basis: SizeBasis = 'genus'
    if (sp.genus && PROTIST_GENUS_MORPHOLOGY[sp.genus]) {
      morph = PROTIST_GENUS_MORPHOLOGY[sp.genus]
      basis = 'genus'
    } else if (sp.class && PROTIST_CLASS_MORPHOLOGY[sp.class]) {
      morph = PROTIST_CLASS_MORPHOLOGY[sp.class]
      basis = 'family'
    }
    if (!morph) continue

    const lengthM = morph.lengthUm * 1e-6
    const widthM = morph.widthUm * 1e-6
    const volumeM3 = computeMicrobeVolume(lengthM, widthM, morph.shape)
    const massG = volumeM3 * 1.05e6

    if (
      setSizeRecord(results, taxid, {
        body_length_m: lengthM,
        body_width_m: widthM,
        body_mass_g: massG,
        body_volume_m3: volumeM3,
        size_basis: basis,
        size_source: 'protist-bnid',
      })
    ) {
      if (basis === 'genus') genusMatched++
      else familyMatched++
    }
  }
  return { genusMatched, familyMatched }
}

// ---------------------------------------------------------------------------
// 5. Wikidata SPARQL (P685) for remaining Eukaryotes
// ---------------------------------------------------------------------------

interface WikidataEntry {
  massKg?: number
  heightM?: number
  lengthM?: number
  widthM?: number
  wingspanM?: number
}

async function loadWikidataEukaryotes(
  speciesByTaxid: Map<number, SpeciesDbRow>,
  results: Map<number, SizeRecord>
): Promise<number> {
  mkdirSync(CACHE_DIR, { recursive: true })
  const cachePath = join(CACHE_DIR, 'wikidata_cache.json')
  let cache: Record<string, WikidataEntry | null> = {}
  if (existsSync(cachePath)) {
    try {
      cache = JSON.parse(readFileSync(cachePath, 'utf8')) as Record<string, WikidataEntry | null>
    } catch {
      cache = {}
    }
  }

  const targetTaxids: number[] = []
  const eukGroups = new Set([
    'plant',
    'vertebrate_other',
    'invertebrate',
    'fungi',
    'protozoa',
    'vertebrate_mammalian',
  ])
  for (const [taxid, sp] of speciesByTaxid) {
    if (results.has(taxid)) continue
    if (!sp.ncbi_group || !eukGroups.has(sp.ncbi_group)) continue
    targetTaxids.push(taxid)
  }

  const uncached = targetTaxids.filter(id => !(String(id) in cache))
  if (uncached.length > 0) {
    console.log(`Querying Wikidata SPARQL for ${uncached.length} unmatched eukaryotes ...`)
    const BATCH_SIZE = 200
    for (let i = 0; i < uncached.length; i += BATCH_SIZE) {
      const batch = uncached.slice(i, i + BATCH_SIZE)
      const values = batch.map(id => `"${id}"`).join(' ')
      const query = `SELECT ?taxid (SAMPLE(?m) AS ?mass) (SAMPLE(?h) AS ?height) (SAMPLE(?l) AS ?length) (SAMPLE(?w) AS ?width) (SAMPLE(?ws) AS ?wingspan) WHERE {
  VALUES ?taxid { ${values} }
  ?item wdt:P685 ?taxid .
  OPTIONAL { ?item p:P2067/psn:P2067/wikibase:quantityAmount ?m . }
  OPTIONAL { ?item p:P2048/psn:P2048/wikibase:quantityAmount ?h . }
  OPTIONAL { ?item p:P2043/psn:P2043/wikibase:quantityAmount ?l . }
  OPTIONAL { ?item p:P2049/psn:P2049/wikibase:quantityAmount ?w . }
  OPTIONAL { ?item p:P2050/psn:P2050/wikibase:quantityAmount ?ws . }
} GROUP BY ?taxid`

      try {
        const res = await fetch(WIKIDATA_SPARQL_URL, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
            Accept: 'application/sparql-results+json',
            'User-Agent': 'TreeOfLife/1.0 (https://github.com/falko/tree-of-life)',
          },
          body: new URLSearchParams({ query }).toString(),
        })
        if (res.ok) {
          const json = (await res.json()) as {
            results?: {
              bindings?: Array<Record<string, { value: string }>>
            }
          }
          const seenInBatch = new Set<string>()
          for (const b of json.results?.bindings ?? []) {
            const tid = b.taxid?.value
            if (!tid) continue
            seenInBatch.add(tid)
            const entry: WikidataEntry = {}
            const m = parsePositiveFloat(b.mass?.value)
            const h = parsePositiveFloat(b.height?.value)
            const l = parsePositiveFloat(b.length?.value)
            const w = parsePositiveFloat(b.width?.value)
            const ws = parsePositiveFloat(b.wingspan?.value)
            if (m != null) entry.massKg = m
            if (h != null) entry.heightM = h
            if (l != null) entry.lengthM = l
            if (w != null) entry.widthM = w
            if (ws != null) entry.wingspanM = ws
            cache[tid] = Object.keys(entry).length > 0 ? entry : null
          }
          for (const id of batch) {
            if (!seenInBatch.has(String(id))) {
              cache[String(id)] = null
            }
          }
        } else {
          console.warn(`  Wikidata batch ${i} failed: HTTP ${res.status}`)
        }
      } catch (err) {
        console.warn(`  Wikidata batch ${i} error:`, err)
      }

      if (i + BATCH_SIZE < uncached.length) {
        await new Promise(resolve => setTimeout(resolve, 500))
      }
    }
    writeFileSync(cachePath, JSON.stringify(cache))
  }

  let matched = 0
  for (const taxid of targetTaxids) {
    const entry = cache[String(taxid)]
    if (!entry) continue
    const lengthM = entry.lengthM ?? entry.heightM ?? null
    const widthM = entry.widthM ?? entry.wingspanM ?? null
    const massG = entry.massKg != null ? entry.massKg * 1000 : null
    if (lengthM == null && widthM == null && massG == null) continue

    const volumeM3 =
      massG != null
        ? massG * 1e-6
        : lengthM != null && widthM != null
          ? (Math.PI / 6) * lengthM * widthM ** 2
          : null

    if (
      setSizeRecord(results, taxid, {
        body_length_m: lengthM,
        body_width_m: widthM,
        body_mass_g: massG,
        body_volume_m3: volumeM3,
        size_basis: 'species',
        size_source: 'wikidata',
      })
    ) {
      matched++
    }
  }
  return matched
}

// ---------------------------------------------------------------------------
// 6. Curated Landmarks & Model Organisms
// ---------------------------------------------------------------------------

const CURATED_LANDMARKS: Record<number, Omit<SizeRecord, 'size_basis' | 'size_source'>> = {
  // Homo sapiens
  9606: { body_length_m: 1.7, body_width_m: 0.45, body_mass_g: 70000, body_volume_m3: 0.07 },
  // Mus musculus
  10090: { body_length_m: 0.09, body_width_m: 0.03, body_mass_g: 25, body_volume_m3: 2.5e-5 },
  // Danio rerio
  7955: { body_length_m: 0.04, body_width_m: 0.008, body_mass_g: 0.7, body_volume_m3: 7e-7 },
  // Drosophila melanogaster
  7227: { body_length_m: 0.0025, body_width_m: 0.001, body_mass_g: 0.001, body_volume_m3: 1e-9 },
  // Caenorhabditis elegans
  6239: { body_length_m: 0.001, body_width_m: 6e-5, body_mass_g: 3e-6, body_volume_m3: 3e-12 },
  // Arabidopsis thaliana
  3702: { body_length_m: 0.25, body_width_m: 0.08, body_mass_g: 0.5, body_volume_m3: 5e-7 },
  // Saccharomyces cerevisiae
  4932: {
    body_length_m: 6e-6,
    body_width_m: 4.5e-6,
    body_mass_g: 6.7e-11,
    body_volume_m3: 6.36e-17,
  },
  // Escherichia coli
  562: {
    body_length_m: 2e-6,
    body_width_m: 1e-6,
    body_mass_g: 1.37e-12,
    body_volume_m3: 1.31e-18,
  },
  // Balaenoptera musculus (Blue whale)
  9771: { body_length_m: 25, body_width_m: 4, body_mass_g: 1.4e8, body_volume_m3: 140 },
  // Sequoia sempervirens
  28980: { body_length_m: 85, body_width_m: 5, body_mass_g: 5e8, body_volume_m3: 500 },
  // Oryza sativa
  4530: { body_length_m: 1.1, body_width_m: 0.3, body_mass_g: 25, body_volume_m3: 2.5e-5 },
  // Zea mays
  4577: { body_length_m: 2.5, body_width_m: 0.5, body_mass_g: 400, body_volume_m3: 4e-4 },
  // Clytia hemisphaerica
  252671: { body_length_m: 0.01, body_width_m: 0.01, body_mass_g: 0.15, body_volume_m3: 1.5e-7 },
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main() {
  if (!existsSync(DB_PATH)) {
    throw new Error(`Database not found: ${DB_PATH}`)
  }

  const db = new Database(DB_PATH)
  try {
    // 1. Idempotent schema migration
    const cols = db.prepare('PRAGMA table_info(species)').all() as { name: string }[]
    const existingCols = new Set(cols.map(c => c.name))
    const migrations: [string, string][] = [
      ['body_length_m', 'REAL'],
      ['body_width_m', 'REAL'],
      ['body_mass_g', 'REAL'],
      ['body_volume_m3', 'REAL'],
      ['size_basis', 'TEXT'],
      ['size_source', 'TEXT'],
    ]
    for (const [col, sqlType] of migrations) {
      if (!existingCols.has(col)) {
        db.exec(`ALTER TABLE species ADD COLUMN ${col} ${sqlType}`)
        console.log(`Added column species.${col} (${sqlType})`)
      }
    }

    // 2. Load species index
    const allSpecies = db
      .prepare(
        'SELECT species_taxid, scientific_name, ncbi_group, family, genus, class FROM species'
      )
      .all() as SpeciesDbRow[]
    const speciesByTaxid = new Map<number, SpeciesDbRow>()
    const speciesByName = new Map<string, SpeciesDbRow[]>()
    for (const sp of allSpecies) {
      speciesByTaxid.set(sp.species_taxid, sp)
      const norm = normalizeName(sp.scientific_name)
      let arr = speciesByName.get(norm)
      if (!arr) {
        arr = []
        speciesByName.set(norm, arr)
      }
      arr.push(sp)
    }

    const results = new Map<number, SizeRecord>()

    // 3. Ingest datasets (species > genus > family priority enforced by setSizeRecord)
    const madinStats = await loadMadinProkaryotes(speciesByTaxid, results)
    console.log(
      `Madin 2020: ${madinStats.speciesMatched} species + ${madinStats.genusMatched} genus-level`
    )

    const combineCount = await loadCombineMammals(speciesByName, results)
    console.log(`COMBINE 2021: ${combineCount} mammal species`)

    const avonetCount = await loadAvonetBirds(speciesByName, results)
    console.log(`AVONET 2022: ${avonetCount} bird species`)

    const fishStats = await loadFishBase(speciesByName, speciesByTaxid, results)
    console.log(
      `FishBase: ${fishStats.speciesMatched} species + ${fishStats.genusMatched} genus-level`
    )

    const amphiStats = await loadAmphiBio(speciesByName, speciesByTaxid, results)
    console.log(
      `AmphiBIO 2017: ${amphiStats.speciesMatched} species + ${amphiStats.genusMatched} genus-level`
    )

    const reptStats = await loadReptTraits(speciesByName, speciesByTaxid, results)
    console.log(
      `ReptTraits 2024: ${reptStats.speciesMatched} species + ${reptStats.genusMatched} genus-level`
    )

    const giftStats = await loadGiftPlants(speciesByName, speciesByTaxid, results)
    console.log(
      `GIFT 2020: ${giftStats.speciesMatched} plant species + ${giftStats.genusMatched} genus-level`
    )

    const wormsCount = await loadWormsInvertebrates(speciesByTaxid, results)
    console.log(`WoRMS: ${wormsCount} marine invertebrate species`)

    const wikidataCount = await loadWikidataEukaryotes(speciesByTaxid, results)
    console.log(`Wikidata SPARQL: ${wikidataCount} eukaryote species`)

    const fungalStats = await loadFungalTraits(speciesByName, speciesByTaxid, results)
    console.log(
      `FungalTraits: ${fungalStats.speciesMatched} species + ${fungalStats.genusMatched} genus + ${fungalStats.familyMatched} family-level`
    )

    const protoStats = loadProtozoa(speciesByTaxid, results)
    console.log(
      `Protist BNID: ${protoStats.genusMatched} genus + ${protoStats.familyMatched} family-level`
    )

    const invFamCount = loadInvertebrateFamilies(speciesByTaxid, results)
    console.log(`Invertebrate family/class fallback: ${invFamCount} species`)

    const viralCount = loadViralMorphology(db, speciesByTaxid, results)
    console.log(`ViralZone/ICTV: ${viralCount} viral species`)

    let curatedCount = 0
    for (const [taxidStr, data] of Object.entries(CURATED_LANDMARKS)) {
      const taxid = Number(taxidStr)
      if (speciesByTaxid.has(taxid)) {
        setSizeRecord(
          results,
          taxid,
          {
            ...data,
            size_basis: 'species',
            size_source: 'curated',
          },
          true
        )
        curatedCount++
      }
    }
    console.log(`Curated landmarks: ${curatedCount} species`)

    // 4. Write to data/genomes.db (only when at least one numeric field is non-null)
    const clearStmt = db.prepare(`
      UPDATE species SET
        body_length_m = NULL,
        body_width_m = NULL,
        body_mass_g = NULL,
        body_volume_m3 = NULL,
        size_basis = NULL,
        size_source = NULL
    `)
    const updateStmt = db.prepare(`
      UPDATE species SET
        body_length_m = ?,
        body_width_m = ?,
        body_mass_g = ?,
        body_volume_m3 = ?,
        size_basis = ?,
        size_source = ?
      WHERE species_taxid = ?
    `)
    const cleanupNullStmt = db.prepare(`
      UPDATE species SET size_basis = NULL, size_source = NULL
      WHERE body_length_m IS NULL
        AND body_width_m IS NULL
        AND body_mass_g IS NULL
        AND body_volume_m3 IS NULL
        AND (size_basis IS NOT NULL OR size_source IS NOT NULL)
    `)

    db.transaction(() => {
      clearStmt.run()
      for (const [taxid, rec] of results) {
        if (!hasAnyNumericSize(rec)) continue
        updateStmt.run(
          rec.body_length_m,
          rec.body_width_m,
          rec.body_mass_g,
          rec.body_volume_m3,
          rec.size_basis,
          rec.size_source,
          taxid
        )
      }
      cleanupNullStmt.run()
    })()

    // 5. Coverage report
    const groupStats = db
      .prepare(
        `SELECT
          COALESCE(ncbi_group, 'unknown') AS grp,
          COUNT(*) AS total,
          SUM(CASE WHEN size_source IS NOT NULL THEN 1 ELSE 0 END) AS matched
        FROM species
        GROUP BY grp
        ORDER BY total DESC`
      )
      .all() as { grp: string; total: number; matched: number }[]

    const basisStats = db
      .prepare(
        `SELECT size_basis, size_source, COUNT(*) AS cnt
         FROM species
         WHERE size_source IS NOT NULL
         GROUP BY size_basis, size_source
         ORDER BY cnt DESC`
      )
      .all() as { size_basis: string; size_source: string; cnt: number }[]

    const minMax = db
      .prepare(
        `SELECT
          MIN(body_length_m) AS minLen,
          MAX(body_length_m) AS maxLen,
          MIN(body_volume_m3) AS minVol,
          MAX(body_volume_m3) AS maxVol
         FROM species`
      )
      .get() as {
      minLen: number | null
      maxLen: number | null
      minVol: number | null
      maxVol: number | null
    }

    const totalMatched = groupStats.reduce((s, r) => s + r.matched, 0)
    const totalAll = groupStats.reduce((s, r) => s + r.total, 0)

    console.log('\n=== Organism Size Enrichment Coverage Report ===')
    console.log(
      `Total matched: ${totalMatched} / ${totalAll} (${((totalMatched / totalAll) * 100).toFixed(1)}%)\n`
    )
    console.log('Group                   Matched     Total   Coverage')
    console.log('----------------------------------------------------')
    for (const g of groupStats) {
      const pct = ((g.matched / g.total) * 100).toFixed(1)
      console.log(
        `${g.grp.padEnd(22)} ${String(g.matched).padStart(8)}  ${String(g.total).padStart(8)}  ${pct.padStart(7)}%`
      )
    }
    console.log('\nBasis / Source Breakdown:')
    for (const b of basisStats) {
      console.log(`  ${b.size_basis.padEnd(8)} | ${b.size_source.padEnd(16)} | ${b.cnt}`)
    }
    console.log(
      `\nRange: body_length_m = [${minMax.minLen?.toExponential(2)}, ${minMax.maxLen?.toExponential(2)}] m`
    )
    console.log(
      `       body_volume_m3 = [${minMax.minVol?.toExponential(2)}, ${minMax.maxVol?.toExponential(2)}] m³\n`
    )
  } finally {
    db.close()
  }
}

main().catch(err => {
  console.error(err)
  process.exit(1)
})
