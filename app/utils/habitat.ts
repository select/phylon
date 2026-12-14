import { geoArea, geoBounds, geoCentroid, geoDistance } from 'd3-geo'
import { formatNumber } from '~/utils/format'
import type {
  GeoJsonPolygon,
  HabitatPresence,
  HabitatProvenance,
  HabitatSeason,
  HabitatSourceId,
  HabitatSummary,
  LonLat,
  SpeciesHabitatAsset,
} from '#shared/types/habitats'

export const EARTH_RADIUS_KM = 6371.0088
const RAD_TO_DEG = 180 / Math.PI

export interface HabitatComponent {
  id: string
  presence: HabitatPresence
  season?: HabitatSeason
  sourceId: HabitatSourceId
  name?: string
  geometry: GeoJsonPolygon
  bbox: [number, number, number, number]
  centroid: LonLat
  areaKm2: number
  angularRadiusDeg: number
  tiny: boolean
}

export interface HabitatPoint {
  lon: number
  lat: number
  sourceId: HabitatSourceId
  year?: number
  name?: string
}

export interface HabitatRender {
  components: HabitatComponent[]
  points: HabitatPoint[]
  bounds: [[number, number], [number, number]]
  centroid: LonLat
  angularRadiusDeg: number
  sources: HabitatProvenance[]
  presences: HabitatPresence[]
}

const PRESENCE_DRAW_ORDER: Record<HabitatPresence, number> = {
  extinct: 0,
  uncertain: 1,
  introduced: 2,
  reintroduced: 3,
  native: 4,
}

function fixPolygonWinding(poly: GeoJsonPolygon): GeoJsonPolygon {
  const area = geoArea(poly)
  if (area > 2 * Math.PI) {
    return {
      type: 'Polygon',
      coordinates: poly.coordinates.map(ring => [...ring].reverse()),
    }
  }
  return poly
}

function safeCentroid(poly: GeoJsonPolygon): LonLat {
  const c = geoCentroid(poly)
  if (Number.isFinite(c[0]) && Number.isFinite(c[1])) {
    return [c[0], c[1]]
  }
  const ring = poly.coordinates[0]
  if (ring && ring.length > 0) {
    let sumLon = 0
    let sumLat = 0
    for (const pt of ring) {
      sumLon += pt[0]
      sumLat += pt[1]
    }
    return [sumLon / ring.length, sumLat / ring.length]
  }
  return [0, 0]
}

function componentAngularRadiusDeg(poly: GeoJsonPolygon, centroid: LonLat): number {
  let maxRad = 0
  const ring = poly.coordinates[0]
  if (!ring) return 0
  for (const pt of ring) {
    const d = geoDistance(centroid, pt)
    if (Number.isFinite(d) && d > maxRad) maxRad = d
  }
  return maxRad * RAD_TO_DEG
}

export function prepareHabitat(asset: SpeciesHabitatAsset): HabitatRender {
  const components: HabitatComponent[] = []
  const points: HabitatPoint[] = []
  const presenceSet = new Set<HabitatPresence>()
  const fixedGeometries: GeoJsonPolygon[] = []

  asset.range.features.forEach((feature, featureIndex) => {
    const props = feature.properties
    const geom = feature.geometry
    if (geom.type === 'Polygon' || geom.type === 'MultiPolygon') {
      const polygons = geom.type === 'Polygon' ? [geom.coordinates] : geom.coordinates
      polygons.forEach((rings, polygonIndex) => {
        if (!rings.length || !rings[0]?.length) return
        const rawPoly: GeoJsonPolygon = { type: 'Polygon', coordinates: rings }
        const poly = fixPolygonWinding(rawPoly)
        fixedGeometries.push(poly)

        const steradians = geoArea(poly)
        const areaKm2 = Math.max(0, steradians * EARTH_RADIUS_KM * EARTH_RADIUS_KM)
        const b = geoBounds(poly)
        const centroid = safeCentroid(poly)
        const angularRadiusDeg = componentAngularRadiusDeg(poly, centroid)

        presenceSet.add(props.presence)
        components.push({
          id: `${featureIndex}:${polygonIndex}`,
          presence: props.presence,
          season: props.season,
          sourceId: props.sourceId,
          name: props.name,
          geometry: poly,
          bbox: [b[0][0], b[0][1], b[1][0], b[1][1]],
          centroid,
          areaKm2,
          angularRadiusDeg,
          tiny: angularRadiusDeg < 0.9,
        })
      })
    } else if (geom.type === 'Point') {
      const [lon, lat] = geom.coordinates
      points.push({
        lon,
        lat,
        sourceId: props.sourceId,
        year: props.year,
        name: props.name,
      })
    } else if (geom.type === 'MultiPoint') {
      for (const [lon, lat] of geom.coordinates) {
        points.push({
          lon,
          lat,
          sourceId: props.sourceId,
          year: props.year,
          name: props.name,
        })
      }
    }
  })

  // Draw native ranges last so they sit on top of introduced/extinct/uncertain layers.
  components.sort((a, b) => PRESENCE_DRAW_ORDER[a.presence] - PRESENCE_DRAW_ORDER[b.presence])

  // Compute overall bounds & centroid from fixed geometries + points.
  const allGeoFeatures: GeoJSON.Feature[] = fixedGeometries.map(g => ({
    type: 'Feature',
    properties: {},
    geometry: g,
  }))
  if (points.length > 0) {
    allGeoFeatures.push({
      type: 'Feature',
      properties: {},
      geometry: {
        type: 'MultiPoint',
        coordinates: points.map(p => [p.lon, p.lat]),
      },
    })
  }

  let bounds: [[number, number], [number, number]] = [
    [-180, -90],
    [180, 90],
  ]
  let centroid: LonLat = asset.centroid ?? [0, 0]

  if (allGeoFeatures.length > 0) {
    const fc: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: allGeoFeatures }
    const b = geoBounds(fc)
    if (
      Number.isFinite(b[0][0]) &&
      Number.isFinite(b[0][1]) &&
      Number.isFinite(b[1][0]) &&
      Number.isFinite(b[1][1])
    ) {
      bounds = b
    }
    if (!Number.isFinite(centroid[0]) || !Number.isFinite(centroid[1])) {
      const c = geoCentroid(fc)
      centroid = Number.isFinite(c[0]) && Number.isFinite(c[1]) ? [c[0], c[1]] : [0, 0]
    }
  }

  let maxRad = 0
  for (const comp of components) {
    const dCenter = geoDistance(centroid, comp.centroid) * RAD_TO_DEG
    maxRad = Math.max(maxRad, dCenter + comp.angularRadiusDeg)
  }
  for (const pt of points) {
    const d = geoDistance(centroid, [pt.lon, pt.lat]) * RAD_TO_DEG
    if (Number.isFinite(d) && d > maxRad) maxRad = d
  }

  return {
    components,
    points,
    bounds,
    centroid,
    angularRadiusDeg: Math.min(180, maxRad),
    sources: asset.provenance.sources,
    presences: Array.from(presenceSet),
  }
}

export function computeHabitatSummary(r: HabitatRender): HabitatSummary {
  let nativeArea = 0
  let introducedArea = 0
  let hasNative = false
  let hasIntroduced = false

  for (const comp of r.components) {
    if (comp.presence === 'native' || comp.presence === 'reintroduced') {
      nativeArea += comp.areaKm2
      hasNative = true
    } else if (comp.presence === 'introduced') {
      introducedArea += comp.areaKm2
      hasIntroduced = true
    }
  }

  const [[west, south], [east, north]] = r.bounds
  return {
    areaKm2: hasNative ? nativeArea : null,
    introducedAreaKm2: hasIntroduced ? introducedArea : null,
    pointCount: r.points.length || undefined,
    bbox: [west, south, east, north],
    centroid: r.centroid,
    realms: [],
    quality: r.components.length === 0 && r.points.length > 0 ? 'points-only' : undefined,
  }
}

export function formatAreaKm2(km2: number): string {
  if (!Number.isFinite(km2) || km2 < 1) return '<1 km²'
  if (km2 >= 1_000_000) {
    const m = km2 / 1_000_000
    return `${Number(m.toFixed(1))}M km²`
  }
  if (km2 >= 10_000) {
    return `${formatNumber(Math.round(km2 / 100) * 100)} km²`
  }
  return `${formatNumber(Math.round(km2))} km²`
}

export function formatLatitude(lat: number, precise = false): string {
  if (precise) {
    const rounded = Number(Math.abs(lat).toFixed(1))
    if (rounded === 0) return '0°'
    return `${rounded}°${lat >= 0 ? 'N' : 'S'}`
  }
  const rounded = Math.round(Math.abs(lat))
  if (rounded === 0) return '0°'
  return `${rounded}°${lat >= 0 ? 'N' : 'S'}`
}
