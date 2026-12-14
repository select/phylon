import simplify from '@turf/simplify'
import polygonClipping from 'polygon-clipping'
import type {
  GeoJsonMultiPolygon,
  GeoJsonPolygon,
  HabitatRangeFeature,
  LinearRing,
  LonLat,
} from '#shared/types/habitats'

type PcRing = [number, number][]
type PcPolygon = PcRing[]
type PcMultiPolygon = PcPolygon[]

const EARTH_RADIUS_KM = 6371.0088
const DEG_TO_RAD = Math.PI / 180

export function round2(n: number): number {
  return Math.round(n * 100) / 100
}

export function clampLon(lon: number): number {
  return Math.max(-180, Math.min(180, lon))
}

export function clampLat(lat: number): number {
  return Math.max(-89.9, Math.min(89.9, lat))
}

export function signedRingAreaDeg2(ring: LinearRing): number {
  if (ring.length < 3) return 0
  let sum = 0
  for (let i = 0; i < ring.length - 1; i++) {
    const p1 = ring[i]!
    const p2 = ring[i + 1]!
    sum += p1[0] * p2[1] - p2[0] * p1[1]
  }
  return sum / 2
}

export function ensureClosedRing(ring: LinearRing): LinearRing {
  if (ring.length === 0) return ring
  const first = ring[0]!
  const last = ring[ring.length - 1]!
  if (first[0] !== last[0] || first[1] !== last[1]) {
    return [...ring, [first[0], first[1]]]
  }
  return ring
}

export function quantizeRing(ring: LinearRing): LinearRing | null {
  const out: LinearRing = []
  for (const pt of ring) {
    if (!Number.isFinite(pt[0]) || !Number.isFinite(pt[1])) continue
    const q: LonLat = [round2(clampLon(pt[0])), round2(clampLat(pt[1]))]
    const prev = out[out.length - 1]
    if (!prev || prev[0] !== q[0] || prev[1] !== q[1]) {
      out.push(q)
    }
  }
  if (out.length < 3) return null
  const first = out[0]!
  const last = out[out.length - 1]!
  if (first[0] !== last[0] || first[1] !== last[1]) {
    out.push([first[0], first[1]])
  }
  if (out.length < 4) return null
  if (Math.abs(signedRingAreaDeg2(out)) < 1e-8) return null
  return out
}

export function enforceRfc7946Winding(rings: LinearRing[]): LinearRing[] {
  const result: LinearRing[] = []
  for (let i = 0; i < rings.length; i++) {
    const closed = ensureClosedRing(rings[i]!)
    const area = signedRingAreaDeg2(closed)
    if (i === 0) {
      // Outer ring must be counter-clockwise (positive signed area)
      result.push(area < 0 ? [...closed].reverse() : closed)
    } else {
      // Hole rings must be clockwise (negative signed area)
      result.push(area > 0 ? [...closed].reverse() : closed)
    }
  }
  return result
}

function ringCrossesAntimeridian(ring: LinearRing): boolean {
  for (let i = 0; i < ring.length - 1; i++) {
    if (Math.abs(ring[i + 1]![0] - ring[i]![0]) > 180) {
      return true
    }
  }
  return false
}

function unwrapRing(ring: LinearRing): LinearRing {
  if (ring.length === 0) return ring
  const out: LinearRing = [[ring[0]![0], ring[0]![1]]]
  for (let i = 1; i < ring.length; i++) {
    const prevLon = out[i - 1]![0]
    let lon = ring[i]![0]
    while (lon - prevLon > 180) lon -= 360
    while (lon - prevLon < -180) lon += 360
    out.push([lon, ring[i]![1]])
  }
  return ensureClosedRing(out)
}

function shiftPolygonLon(poly: PcPolygon, deltaLon: number): PcPolygon {
  return poly.map(ring => ring.map(([lon, lat]) => [lon + deltaLon, lat]))
}

export function splitPolygonAntimeridian(rings: LinearRing[]): LinearRing[][] {
  if (rings.length === 0 || !rings.some(ringCrossesAntimeridian)) {
    return [rings]
  }

  const unwrapped: PcPolygon = rings.map(r => unwrapRing(r))
  const bands: Array<{ box: PcPolygon; shift: number }> = [
    {
      box: [
        [
          [-540, -90],
          [-180, -90],
          [-180, 90],
          [-540, 90],
          [-540, -90],
        ],
      ],
      shift: 360,
    },
    {
      box: [
        [
          [-180, -90],
          [180, -90],
          [180, 90],
          [-180, 90],
          [-180, -90],
        ],
      ],
      shift: 0,
    },
    {
      box: [
        [
          [180, -90],
          [540, -90],
          [540, 90],
          [180, 90],
          [180, -90],
        ],
      ],
      shift: -360,
    },
  ]

  const pieces: LinearRing[][] = []
  for (const band of bands) {
    try {
      const clipped = polygonClipping.intersection(unwrapped, band.box)
      for (const poly of clipped) {
        const shifted = band.shift !== 0 ? shiftPolygonLon(poly, band.shift) : poly
        pieces.push(shifted)
      }
    } catch {
      // Fallback: keep original if clipping fails on degenerate ring
    }
  }

  return pieces.length > 0 ? pieces : [rings]
}

export function unionPolygons(polygons: PcPolygon[]): PcMultiPolygon {
  const valid: PcPolygon[] = []
  for (const poly of polygons) {
    if (poly.length === 0) continue
    const outer = ensureClosedRing(poly[0]!)
    if (outer.length >= 4 && Math.abs(signedRingAreaDeg2(outer)) > 1e-10) {
      valid.push([outer, ...poly.slice(1).map(r => ensureClosedRing(r))])
    }
  }

  if (valid.length === 0) return []
  if (valid.length === 1) return [valid[0]!]

  const CHUNK_SIZE = 80
  let current: PcPolygon[] = valid

  while (current.length > 1) {
    const next: PcPolygon[] = []
    for (let i = 0; i < current.length; i += CHUNK_SIZE) {
      const chunk = current.slice(i, i + CHUNK_SIZE)
      if (chunk.length === 1) {
        next.push(chunk[0]!)
        continue
      }
      try {
        const merged = polygonClipping.union(chunk[0]!, ...chunk.slice(1))
        next.push(...merged)
      } catch {
        // Fallback: try pairwise union to isolate any degenerate polygon
        let acc: PcPolygon[] = [chunk[0]!]
        for (let j = 1; j < chunk.length; j++) {
          try {
            acc = polygonClipping.union(acc, chunk[j]!)
          } catch {
            acc.push(chunk[j]!)
          }
        }
        next.push(...acc)
      }
    }
    if (next.length >= current.length) {
      return next
    }
    current = next
  }

  return current
}

export function sphericalRingAreaKm2(ring: LinearRing): number {
  if (ring.length < 4) return 0
  let sum = 0
  for (let i = 0; i < ring.length - 1; i++) {
    const p1 = ring[i]!
    const p2 = ring[i + 1]!
    const lon1 = p1[0] * DEG_TO_RAD
    const lat1 = p1[1] * DEG_TO_RAD
    const lon2 = p2[0] * DEG_TO_RAD
    const lat2 = p2[1] * DEG_TO_RAD
    sum += (lon2 - lon1) * (2 + Math.sin(lat1) + Math.sin(lat2))
  }
  return Math.abs((sum * EARTH_RADIUS_KM * EARTH_RADIUS_KM) / 2)
}

export function polygonAreaKm2(rings: LinearRing[]): number {
  if (rings.length === 0) return 0
  let area = sphericalRingAreaKm2(rings[0]!)
  for (let i = 1; i < rings.length; i++) {
    area -= sphericalRingAreaKm2(rings[i]!)
  }
  return Math.max(0, area)
}

export function computeAreaKm2(features: HabitatRangeFeature[]): number {
  let total = 0
  for (const f of features) {
    if (f.geometry.type === 'Polygon') {
      total += polygonAreaKm2(f.geometry.coordinates)
    } else if (f.geometry.type === 'MultiPolygon') {
      for (const poly of f.geometry.coordinates) {
        total += polygonAreaKm2(poly)
      }
    }
  }
  return Math.round(total)
}

export function countVertices(features: HabitatRangeFeature[]): number {
  let count = 0
  for (const f of features) {
    if (f.geometry.type === 'Point') {
      count += 1
    } else if (f.geometry.type === 'MultiPoint') {
      count += f.geometry.coordinates.length
    } else if (f.geometry.type === 'Polygon') {
      for (const ring of f.geometry.coordinates) count += ring.length
    } else if (f.geometry.type === 'MultiPolygon') {
      for (const poly of f.geometry.coordinates) {
        for (const ring of poly) count += ring.length
      }
    }
  }
  return count
}

export function computeBbox(features: HabitatRangeFeature[]): [number, number, number, number] {
  let minLon = 180
  let minLat = 90
  let maxLon = -180
  let maxLat = -90
  let hasPoint = false

  const visit = (pt: LonLat) => {
    hasPoint = true
    if (pt[0] < minLon) minLon = pt[0]
    if (pt[0] > maxLon) maxLon = pt[0]
    if (pt[1] < minLat) minLat = pt[1]
    if (pt[1] > maxLat) maxLat = pt[1]
  }

  for (const f of features) {
    if (f.geometry.type === 'Point') {
      visit(f.geometry.coordinates)
    } else if (f.geometry.type === 'MultiPoint') {
      for (const pt of f.geometry.coordinates) visit(pt)
    } else if (f.geometry.type === 'Polygon') {
      for (const ring of f.geometry.coordinates) {
        for (const pt of ring) visit(pt)
      }
    } else if (f.geometry.type === 'MultiPolygon') {
      for (const poly of f.geometry.coordinates) {
        for (const ring of poly) {
          for (const pt of ring) visit(pt)
        }
      }
    }
  }

  if (!hasPoint) return [-180, -89.9, 180, 89.9]
  return [round2(minLon), round2(minLat), round2(maxLon), round2(maxLat)]
}

function ringCentroid(ring: LinearRing): LonLat {
  if (ring.length < 3) return ring[0] ?? [0, 0]
  let signedArea = 0
  let cx = 0
  let cy = 0
  for (let i = 0; i < ring.length - 1; i++) {
    const [x0, y0] = ring[i]!
    const [x1, y1] = ring[i + 1]!
    const cross = x0 * y1 - x1 * y0
    signedArea += cross
    cx += (x0 + x1) * cross
    cy += (y0 + y1) * cross
  }
  if (Math.abs(signedArea) < 1e-8) {
    let sx = 0
    let sy = 0
    for (const [x, y] of ring) {
      sx += x
      sy += y
    }
    return [round2(sx / ring.length), round2(sy / ring.length)]
  }
  const factor = 1 / (3 * signedArea)
  return [round2(clampLon(cx * factor)), round2(clampLat(cy * factor))]
}

export function computeCentroid(features: HabitatRangeFeature[]): LonLat {
  const nativeFeatures = features.filter(
    f => f.properties.presence === 'native' || f.properties.origin === 'native'
  )
  const pool = nativeFeatures.length > 0 ? nativeFeatures : features

  let bestArea = -1
  let bestCentroid: LonLat = [0, 0]

  for (const f of pool) {
    if (f.geometry.type === 'Polygon') {
      const area = polygonAreaKm2(f.geometry.coordinates)
      if (area > bestArea && f.geometry.coordinates[0]) {
        bestArea = area
        bestCentroid = ringCentroid(f.geometry.coordinates[0])
      }
    } else if (f.geometry.type === 'MultiPolygon') {
      for (const poly of f.geometry.coordinates) {
        const area = polygonAreaKm2(poly)
        if (area > bestArea && poly[0]) {
          bestArea = area
          bestCentroid = ringCentroid(poly[0])
        }
      }
    } else if (f.geometry.type === 'Point' && bestArea < 0) {
      bestArea = 0
      bestCentroid = [round2(f.geometry.coordinates[0]), round2(f.geometry.coordinates[1])]
    }
  }

  return bestCentroid
}

function normalizePolygonRings(
  rings: LinearRing[],
  minAreaDeg2: number,
  allowSliver: boolean
): LinearRing[] | null {
  if (rings.length === 0) return null
  const outerQ = quantizeRing(rings[0]!)
  if (!outerQ) return null
  if (!allowSliver && Math.abs(signedRingAreaDeg2(outerQ)) < minAreaDeg2) {
    return null
  }
  const normalized: LinearRing[] = [outerQ]
  for (let i = 1; i < rings.length; i++) {
    const holeQ = quantizeRing(rings[i]!)
    if (holeQ && Math.abs(signedRingAreaDeg2(holeQ)) >= minAreaDeg2) {
      normalized.push(holeQ)
    }
  }
  return enforceRfc7946Winding(normalized)
}

function simplifyFeatureWithTolerance(
  feature: HabitatRangeFeature,
  tolerance: number,
  minAreaDeg2 = 0.005
): HabitatRangeFeature | null {
  if (feature.geometry.type === 'Point' || feature.geometry.type === 'MultiPoint') {
    return feature
  }

  let simplifiedGeom: GeoJsonPolygon | GeoJsonMultiPolygon
  try {
    const res = simplify(
      {
        type: 'Feature',
        properties: {},
        geometry: feature.geometry,
      },
      { tolerance, highQuality: false, mutate: false }
    )
    simplifiedGeom = res.geometry as GeoJsonPolygon | GeoJsonMultiPolygon
  } catch {
    simplifiedGeom = feature.geometry
  }

  const rawPolygons: LinearRing[][] =
    simplifiedGeom.type === 'Polygon' ? [simplifiedGeom.coordinates] : simplifiedGeom.coordinates

  const splitPolygons: LinearRing[][] = []
  for (const poly of rawPolygons) {
    splitPolygons.push(...splitPolygonAntimeridian(poly))
  }

  const allowSliver = splitPolygons.length <= 1
  const normalizedPolygons: LinearRing[][] = []
  for (const poly of splitPolygons) {
    const norm = normalizePolygonRings(poly, minAreaDeg2, allowSliver)
    if (norm) normalizedPolygons.push(norm)
  }

  if (normalizedPolygons.length === 0) {
    // Keep largest polygon if everything was filtered as sliver
    for (const poly of splitPolygons) {
      const norm = normalizePolygonRings(poly, 0, true)
      if (norm) {
        normalizedPolygons.push(norm)
        break
      }
    }
  }

  if (normalizedPolygons.length === 0) return null

  const geometry: GeoJsonPolygon | GeoJsonMultiPolygon =
    normalizedPolygons.length === 1
      ? { type: 'Polygon', coordinates: normalizedPolygons[0]! }
      : { type: 'MultiPolygon', coordinates: normalizedPolygons }

  return {
    ...feature,
    geometry,
  }
}

export function simplifyAndNormalizeFeatures(
  features: HabitatRangeFeature[],
  maxVertices = 1200
): HabitatRangeFeature[] {
  if (features.length === 0) return []

  const roughAreaKm2 = computeAreaKm2(features)
  let tolerance = roughAreaKm2 > 500_000 ? 0.15 : roughAreaKm2 >= 20_000 ? 0.05 : 0.02
  let minAreaDeg2 = 0.005

  for (let pass = 0; pass < 12; pass++) {
    const out: HabitatRangeFeature[] = []
    for (const f of features) {
      const simplified = simplifyFeatureWithTolerance(f, tolerance, minAreaDeg2)
      if (simplified) out.push(simplified)
    }

    if (countVertices(out) <= maxVertices || tolerance >= 3.5) {
      return out
    }
    tolerance = Number((tolerance * 1.4).toFixed(3))
    if (pass >= 2) {
      minAreaDeg2 = Number((minAreaDeg2 * 2.5).toFixed(4))
    }
  }

  return features
}
