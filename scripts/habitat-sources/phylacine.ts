import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import AdmZip from 'adm-zip'
import { fromArrayBuffer } from 'geotiff'
import type { HabitatRangeFeature, LinearRing } from '#shared/types/habitats'
import { HABITAT_SOURCES, formatHabitatCitation } from '../../app/utils/habitatSources'
import {
  HABITAT_DATA_DIR,
  cachedFetchBuffer,
  ensureBulkFile,
  githubLimiter,
  todayIsoDate,
} from './cache'
import { clampLat, clampLon, unionPolygons } from './geometry'
import type { AdapterResult, SpeciesTarget } from './types'

const PHYLACINE_ZIP_URL =
  'https://github.com/MegaPast2Future/PHYLACINE_1.2/archive/refs/heads/master.zip'
const PHYLACINE_RAW_BASE =
  'https://raw.githubusercontent.com/MegaPast2Future/PHYLACINE_1.2/master/Data/Ranges/Current'

const EARTH_RADIUS_WGS84 = 6378137
const COS_30 = Math.cos(Math.PI / 6)

let zipEntriesCache: Map<string, AdmZip.IZipEntry> | null = null
let zipInstance: AdmZip | null = null

export async function preloadPhylacineZip(
  expectedMammalCount: number,
  refreshCache = false
): Promise<void> {
  const zipPath = resolve(HABITAT_DATA_DIR, 'phylacine-1.2.zip')
  if (!existsSync(zipPath) && expectedMammalCount <= 25) {
    return
  }

  const file = await ensureBulkFile(
    'phylacine-1.2.zip',
    PHYLACINE_ZIP_URL,
    'PHYLACINE 1.2.1 archive',
    refreshCache
  )
  zipInstance = new AdmZip(file)
  zipEntriesCache = new Map()
  for (const entry of zipInstance.getEntries()) {
    if (
      !entry.isDirectory &&
      entry.entryName.includes('Data/Ranges/Current/') &&
      entry.entryName.endsWith('.tif')
    ) {
      const filename = entry.entryName.split('/').pop()!
      zipEntriesCache.set(filename, entry)
    }
  }
  console.log(`[phylacine] Indexed ${zipEntriesCache.size} mammal range GeoTIFFs from archive.`)
}

function behrmannToWgs84(x: number, y: number, maxX: number): [number, number] {
  const lon = clampLon((x / maxX) * 180)
  const sinLat = Math.max(-1, Math.min(1, (y * COS_30) / EARTH_RADIUS_WGS84))
  const lat = clampLat((Math.asin(sinLat) * 180) / Math.PI)
  return [lon, lat]
}

async function vectorizePhylacineTiff(buf: Buffer): Promise<LinearRing[][]> {
  const arrayBuf = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)
  const tiff = await fromArrayBuffer(arrayBuf)
  const img = await tiff.getImage()
  const width = img.getWidth()
  const height = img.getHeight()
  const [minX, minY, maxX, maxY] = img.getBoundingBox() as [number, number, number, number]
  const resX = (maxX - minX) / width
  const resY = (maxY - minY) / height

  const rasters = await img.readRasters()
  const data = rasters[0] as ArrayLike<number>

  const strips: LinearRing[][] = []

  for (let row = 0; row < height; row++) {
    const yTop = maxY - row * resY
    const yBottom = maxY - (row + 1) * resY
    const [, latTop] = behrmannToWgs84(0, yTop, maxX)
    const [, latBottom] = behrmannToWgs84(0, yBottom, maxX)
    if (Math.abs(latTop - latBottom) < 1e-6) continue

    let col = 0
    while (col < width) {
      if ((data[row * width + col] ?? 0) <= 0) {
        col++
        continue
      }
      const startCol = col
      while (col < width && (data[row * width + col] ?? 0) > 0) {
        col++
      }
      const xLeft = minX + startCol * resX
      const xRight = minX + col * resX
      const [lonLeft] = behrmannToWgs84(xLeft, 0, maxX)
      const [lonRight] = behrmannToWgs84(xRight, 0, maxX)
      if (Math.abs(lonRight - lonLeft) < 1e-6) continue

      strips.push([
        [
          [lonLeft, latBottom],
          [lonRight, latBottom],
          [lonRight, latTop],
          [lonLeft, latTop],
          [lonLeft, latBottom],
        ],
      ])
    }
  }

  return unionPolygons(strips)
}

export async function fetchPhylacineRange(
  species: SpeciesTarget,
  refreshCache = false
): Promise<AdapterResult | null> {
  const parts = species.scientific_name.trim().split(/\s+/)
  if (parts.length < 2) return null
  const binomial = `${parts[0]}_${parts[1]}`
  const filename = `${binomial}.tif`

  let tifBuffer: Buffer | null = null
  if (zipEntriesCache) {
    const entry = zipEntriesCache.get(filename)
    if (!entry) return null
    tifBuffer = entry.getData()
  } else {
    tifBuffer = await cachedFetchBuffer(
      'phylacine',
      binomial,
      `${PHYLACINE_RAW_BASE}/${encodeURIComponent(filename)}`,
      {
        limiter: githubLimiter,
        allow404: true,
        refreshCache,
      }
    )
  }

  if (!tifBuffer) return null

  const polygons = await vectorizePhylacineTiff(tifBuffer)
  if (polygons.length === 0) return null

  const ref = HABITAT_SOURCES['phylacine-1.2']
  const feature: HabitatRangeFeature = {
    type: 'Feature',
    properties: {
      presence: 'native',
      origin: 'native',
      sourceId: 'phylacine-1.2',
      geometryKind: 'expert_polygon',
    },
    geometry:
      polygons.length === 1
        ? { type: 'Polygon', coordinates: polygons[0]! }
        : { type: 'MultiPolygon', coordinates: polygons },
  }

  const matchedBinomial = `${parts[0]} ${parts[1]}`
  return {
    features: [feature],
    realms: ['terrestrial'],
    quality: 'expert',
    provenance: {
      sourceId: 'phylacine-1.2',
      role: 'range',
      sourceName: ref.name,
      shortLabel: ref.shortLabel,
      sourceUrl: `${ref.url}/blob/master/Data/Ranges/Current/${filename}`,
      license: ref.license,
      licenseUrl: ref.licenseUrl,
      datasetVersion: ref.datasetVersion,
      fetchedAt: todayIsoDate(),
      matchMethod: 'exact_binomial',
      externalTaxonKey: binomial,
      matchedName: matchedBinomial,
      granularity: '96.5 km Behrmann equal-area grid vectorized to WGS84',
      citation: formatHabitatCitation('phylacine-1.2', matchedBinomial, binomial),
    },
  }
}
