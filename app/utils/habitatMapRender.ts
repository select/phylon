/**
 * Pure d3-geo Equal Earth Canvas2D renderer for species habitat maps.
 * No Vue dependencies so it can be unit-tested directly.
 */
import {
  geoContains,
  geoDistance,
  geoPath,
  geoProjection,
  type GeoProjection,
  type GeoRawProjection,
} from 'd3-geo'
import type { HabitatPresence, HabitatHoverInfo, HabitatSourceId } from '#shared/types/habitats'
import type { HabitatComponent, HabitatRender } from '~/utils/habitat'
import { HABITAT_PALETTE } from '~/utils/habitatStyle'

export interface MapRenderState {
  width: number
  height: number
  dpr: number
  dark: boolean
  rotateLon: number
  /** Southern latitude edge of the world view; defaults to {@link DEFAULT_MAP_SOUTH_LAT}. */
  southLat?: number
  k: number
  tx: number
  ty: number
  land: GeoJSON.MultiPolygon | null
  habitat: HabitatRender | null
  hiddenPresence: readonly HabitatPresence[]
  highlightSourceId: string | null
  hoverComponentId: string | null
  hoverPointIndex?: number | null
}

interface ParsedColor {
  r: number
  g: number
  b: number
  a: number
}

function parseColor(css: string): ParsedColor {
  const trimmed = css.trim()
  if (trimmed.startsWith('#')) {
    const hex = trimmed.slice(1)
    if (hex.length === 3) {
      return {
        r: parseInt(hex[0]! + hex[0]!, 16),
        g: parseInt(hex[1]! + hex[1]!, 16),
        b: parseInt(hex[2]! + hex[2]!, 16),
        a: 1,
      }
    }
    return {
      r: parseInt(hex.slice(0, 2), 16),
      g: parseInt(hex.slice(2, 4), 16),
      b: parseInt(hex.slice(4, 6), 16),
      a: hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1,
    }
  }
  const m = trimmed.match(
    /rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*[,/]\s*([\d.]+))?\s*\)/
  )
  if (m) {
    return {
      r: Number(m[1]),
      g: Number(m[2]),
      b: Number(m[3]),
      a: m[4] !== undefined ? Number(m[4]) : 1,
    }
  }
  return { r: 128, g: 128, b: 128, a: 1 }
}

function withAlpha(css: string, alpha: number): string {
  const c = parseColor(css)
  return `rgba(${c.r}, ${c.g}, ${c.b}, ${Math.max(0, Math.min(1, alpha))})`
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v
}

/** Default latitude band of the world view: crops mostly empty Antarctica, keeps the far north. */
export const DEFAULT_MAP_SOUTH_LAT = -60
export const MAP_NORTH_LAT = 84

/**
 * Miller cylindrical: rectangular like Mercator (no tapering edges, so high-latitude ranges in
 * Canada, Europe and Siberia stay readable) but with finite, much milder polar stretch.
 */
const millerRaw: GeoRawProjection = (lambda, phi) => [
  lambda,
  1.25 * Math.log(Math.tan(Math.PI / 4 + 0.4 * phi)),
]
millerRaw.invert = (x, y) => [x, 2.5 * Math.atan(Math.exp(0.8 * y)) - 0.625 * Math.PI]

/** Choose the southern edge so ranges reaching far south (e.g. Antarctica) stay in view. */
export function computeMapSouthLat(habitat: HabitatRender | null): number {
  if (!habitat) return DEFAULT_MAP_SOUTH_LAT
  const south = habitat.bounds[0][1]
  return south < DEFAULT_MAP_SOUTH_LAT + 4 ? Math.max(-90, south - 4) : DEFAULT_MAP_SOUTH_LAT
}

function createBaseProjection(
  width: number,
  height: number,
  rotateLon: number,
  southLat = DEFAULT_MAP_SOUTH_LAT
): GeoProjection {
  const pad = 8
  const w = Math.max(pad * 2 + 1, width)
  const h = Math.max(pad * 2 + 1, height)
  const edge = 179.999
  return geoProjection(millerRaw)
    .rotate([-rotateLon, 0])
    .fitExtent(
      [
        [pad, pad],
        [w - pad, h - pad],
      ],
      {
        type: 'MultiPoint',
        coordinates: [
          [rotateLon - edge, southLat],
          [rotateLon + edge, southLat],
          [rotateLon - edge, MAP_NORTH_LAT],
          [rotateLon + edge, MAP_NORTH_LAT],
        ],
      }
    )
}

export function createMapProjection(
  s: Pick<MapRenderState, 'width' | 'height' | 'rotateLon' | 'southLat' | 'k' | 'tx' | 'ty'>
): GeoProjection {
  const base = createBaseProjection(s.width, s.height, s.rotateLon, s.southLat)
  const baseScale = base.scale()
  const [btx, bty] = base.translate()
  return base.scale(baseScale * s.k).translate([btx + s.tx, bty + s.ty])
}

/**
 * Choose antimeridian rotation: default 0 unless the range crosses ±180°
 * or its centroid sits beyond ±150°.
 */
export function computeDefaultRotateLon(habitat: HabitatRender | null): number {
  if (!habitat) return 0
  const [[west], [east]] = habitat.bounds
  const [cLon] = habitat.centroid
  if (west > east || Math.abs(cLon) > 150) {
    return cLon
  }
  return 0
}

/**
 * Clamp `{ k, tx, ty }` so the sphere never leaves more than 40% of the viewport empty.
 */
export function clampMapTransform(
  t: { k: number; tx: number; ty: number },
  s: { width: number; height: number; rotateLon: number; southLat?: number }
): { k: number; tx: number; ty: number } {
  const k = clamp(t.k, 1, 24)
  if (k <= 1.001) {
    return { k: 1, tx: 0, ty: 0 }
  }
  const base = createBaseProjection(s.width, s.height, s.rotateLon, s.southLat)
  const [btx, bty] = base.translate()
  const [[sx0, sy0], [sx1, sy1]] = geoPath(base).bounds({ type: 'Sphere' })
  // Projected sphere bounds at scale k, translate [btx + tx, bty + ty]
  const w0 = (sx0 - btx) * k
  const w1 = (sx1 - btx) * k
  const h0 = (sy0 - bty) * k
  const h1 = (sy1 - bty) * k

  const minTx = s.width * 0.6 - btx - w1
  const maxTx = s.width * 0.4 - btx - w0
  const minTy = s.height * 0.6 - bty - h1
  const maxTy = s.height * 0.4 - bty - h0

  return {
    k,
    tx: minTx <= maxTx ? clamp(t.tx, minTx, maxTx) : (minTx + maxTx) / 2,
    ty: minTy <= maxTy ? clamp(t.ty, minTy, maxTy) : (minTy + maxTy) / 2,
  }
}

export function fitTransformToBounds(
  bounds: [[number, number], [number, number]],
  s: { width: number; height: number; rotateLon: number; southLat?: number },
  fill = 0.64,
  maxK = 16
): { k: number; tx: number; ty: number } {
  const base = createBaseProjection(s.width, s.height, s.rotateLon, s.southLat)
  const [btx, bty] = base.translate()
  const [[west, south], [east, north]] = bounds

  // Sample edges of the geographic bbox (robust for any projection).
  const lonSpan = east >= west ? east - west : 360 - west + east
  const latSpan = Math.max(0.01, north - south)
  const steps = 8
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity

  for (let i = 0; i <= steps; i++) {
    for (let j = 0; j <= steps; j++) {
      if (i !== 0 && i !== steps && j !== 0 && j !== steps) continue
      let lon = west + (lonSpan * i) / steps
      if (lon > 180) lon -= 360
      const lat = clamp(south + (latSpan * j) / steps, -89.9, 89.9)
      const pt = base([lon, lat])
      if (!pt) continue
      if (pt[0] < x0) x0 = pt[0]
      if (pt[0] > x1) x1 = pt[0]
      if (pt[1] < y0) y0 = pt[1]
      if (pt[1] > y1) y1 = pt[1]
    }
  }

  if (!Number.isFinite(x0) || !Number.isFinite(y0)) {
    return { k: 1, tx: 0, ty: 0 }
  }

  const bw = Math.max(1, x1 - x0)
  const bh = Math.max(1, y1 - y0)
  const k = clamp(Math.min((s.width * fill) / bw, (s.height * fill) / bh), 1, maxK)
  const cx = (x0 + x1) / 2
  const cy = (y0 + y1) / 2

  return clampMapTransform(
    {
      k,
      tx: s.width / 2 - btx - (cx - btx) * k,
      ty: s.height / 2 - bty - (cy - bty) * k,
    },
    s
  )
}

export function centerTransformOnLonLat(
  lonLat: [number, number],
  zoom: number,
  s: { width: number; height: number; rotateLon: number; southLat?: number }
): { k: number; tx: number; ty: number } {
  const k = clamp(zoom, 1, 24)
  if (k <= 1.001) return { k: 1, tx: 0, ty: 0 }
  const base = createBaseProjection(s.width, s.height, s.rotateLon, s.southLat)
  const [btx, bty] = base.translate()
  const pt = base(lonLat)
  if (!pt) return { k, tx: 0, ty: 0 }
  return clampMapTransform(
    {
      k,
      tx: s.width / 2 - btx - (pt[0] - btx) * k,
      ty: s.height / 2 - bty - (pt[1] - bty) * k,
    },
    s
  )
}

const PRESENCE_SORT_ORDER: Record<HabitatPresence, number> = {
  extinct: 0,
  uncertain: 1,
  introduced: 2,
  reintroduced: 3,
  native: 4,
}

function presenceDisplayName(p: HabitatPresence): string {
  switch (p) {
    case 'native':
      return 'Native range'
    case 'introduced':
      return 'Introduced range'
    case 'reintroduced':
      return 'Reintroduced range'
    case 'uncertain':
      return 'Uncertain range'
    case 'extinct':
      return 'Historical range'
  }
}

function getSourceLabel(habitat: HabitatRender, sourceId: string): string {
  const src = habitat.sources.find(
    s =>
      (s as { id?: string; sourceId?: string }).id === sourceId ||
      (s as { sourceId?: string }).sourceId === sourceId
  )
  return src?.shortLabel ?? sourceId
}

function inBbox(
  lon: number,
  lat: number,
  bbox: [number, number, number, number],
  padDeg = 0.5
): boolean {
  const [west, south, east, north] = bbox
  if (lat < south - padDeg || lat > north + padDeg) return false
  if (west <= east) {
    return lon >= west - padDeg && lon <= east + padDeg
  }
  return lon >= west - padDeg || lon <= east + padDeg
}

export function hitTestHabitat(
  lonLat: [number, number],
  habitat: HabitatRender,
  hiddenPresence: readonly HabitatPresence[] = []
): HabitatHoverInfo | null {
  const hidden = new Set(hiddenPresence)
  // Check in reverse draw order so topmost (native) wins.
  const ordered = [...habitat.components]
    .filter(c => !hidden.has(c.presence))
    .sort((a, b) => (PRESENCE_SORT_ORDER[b.presence] ?? 0) - (PRESENCE_SORT_ORDER[a.presence] ?? 0))

  const [lon, lat] = lonLat
  for (const comp of ordered) {
    if (!inBbox(lon, lat, comp.bbox, 0.5)) continue
    if (geoContains(comp.geometry, lonLat)) {
      return {
        componentId: comp.id,
        name: comp.name ?? presenceDisplayName(comp.presence),
        presence: comp.presence,
        season: comp.season,
        sourceId: comp.sourceId as HabitatSourceId,
        sourceLabel: getSourceLabel(habitat, comp.sourceId),
        lonLat,
      }
    }
  }

  // Fallback for tiny components: allow a 1.0° great-circle tap/hover radius around centroid
  for (const comp of ordered) {
    if (!comp.tiny) continue
    const distDeg = (geoDistance(lonLat, comp.centroid) * 180) / Math.PI
    if (distDeg <= Math.max(0.9, comp.angularRadiusDeg * 1.5)) {
      return {
        componentId: comp.id,
        name: comp.name ?? presenceDisplayName(comp.presence),
        presence: comp.presence,
        season: comp.season,
        sourceId: comp.sourceId as HabitatSourceId,
        sourceLabel: getSourceLabel(habitat, comp.sourceId),
        lonLat,
      }
    }
  }

  return null
}

export function hitTestPointsScreen(
  screenX: number,
  screenY: number,
  proj: GeoProjection,
  habitat: HabitatRender,
  maxPx = 6
): { index: number; info: HabitatHoverInfo } | null {
  if (!habitat.points.length) return null
  let bestIdx = -1
  let bestDistSq = maxPx * maxPx
  let bestPt: HabitatRender['points'][number] | null = null

  for (let i = 0; i < habitat.points.length; i++) {
    const pt = habitat.points[i]!
    const xy = proj([pt.lon, pt.lat])
    if (!xy) continue
    const dx = xy[0] - screenX
    const dy = xy[1] - screenY
    const d2 = dx * dx + dy * dy
    if (d2 <= bestDistSq) {
      bestDistSq = d2
      bestIdx = i
      bestPt = pt
    }
  }

  if (!bestPt || bestIdx < 0) return null
  return {
    index: bestIdx,
    info: {
      componentId: `point:${bestIdx}`,
      name: 'Occurrence record',
      presence: 'native',
      sourceId: bestPt.sourceId as HabitatSourceId,
      sourceLabel: getSourceLabel(habitat, bestPt.sourceId),
      year: bestPt.year,
      lonLat: [bestPt.lon, bestPt.lat],
    },
  }
}

// Offscreen point layer cache for datasets > 2,000 points
let pointCacheCanvas: HTMLCanvasElement | null = null
let pointCacheKey = ''

function drawPointsLayer(
  ctx: CanvasRenderingContext2D,
  proj: GeoProjection,
  points: HabitatRender['points'],
  r: number,
  fill: string,
  ring: string,
  highlightSourceId: string | null,
  hoverPointIndex: number | null | undefined
) {
  for (let i = 0; i < points.length; i++) {
    const pt = points[i]!
    const xy = proj([pt.lon, pt.lat])
    if (!xy) continue
    const [x, y] = xy
    const dimmed = Boolean(highlightSourceId && pt.sourceId !== highlightSourceId)
    const isHovered = hoverPointIndex === i
    const radius = isHovered ? r + 1.2 : r

    ctx.globalAlpha = dimmed ? 0.25 : 1
    ctx.beginPath()
    ctx.arc(x, y, radius, 0, Math.PI * 2)
    ctx.fillStyle = fill
    ctx.fill()
    ctx.lineWidth = 0.75
    ctx.strokeStyle = ring
    ctx.stroke()
  }
  ctx.globalAlpha = 1
}

export function drawHabitatMap(ctx: CanvasRenderingContext2D, s: MapRenderState): void {
  const { width, height, dpr } = s
  if (width <= 0 || height <= 0) return

  const p = s.dark ? HABITAT_PALETTE.dark : HABITAT_PALETTE.light
  const proj = createMapProjection(s)
  const path = geoPath(proj, ctx)

  ctx.save()
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, width, height)

  // Clip interior layers to sphere without painting an ocean background
  ctx.save()
  ctx.beginPath()
  path({ type: 'Sphere' })
  ctx.clip()

  // 2. Clean flat land fill (no heavy coastline stroke)
  if (s.land) {
    ctx.beginPath()
    path(s.land)
    ctx.fillStyle = p.land
    ctx.fill()
  }

  // 5, 6, 7. Habitat polygons + tiny-range halos
  const hidden = new Set(s.hiddenPresence)
  if (s.habitat) {
    const visibleComponents = s.habitat.components
      .filter(c => !hidden.has(c.presence))
      .sort(
        (a, b) => (PRESENCE_SORT_ORDER[a.presence] ?? 0) - (PRESENCE_SORT_ORDER[b.presence] ?? 0)
      )

    // Draw fills first, then strokes, then halos (matching §4.3)
    const drawComponentPath = (comp: HabitatComponent) => {
      ctx.beginPath()
      path(comp.geometry)
    }

    // Fills
    for (const comp of visibleComponents) {
      const dimmed = Boolean(s.highlightSourceId && comp.sourceId !== s.highlightSourceId)
      const hovered = comp.id === s.hoverComponentId
      ctx.globalAlpha = dimmed ? 0.25 : 1
      drawComponentPath(comp)
      if (comp.presence === 'extinct') {
        ctx.fillStyle = withAlpha(p.ink, 0.12)
      } else if (hovered) {
        ctx.fillStyle = p.habitatFillHover
      } else if (comp.presence === 'introduced') {
        ctx.fillStyle = p.habitatFillWeak
      } else {
        ctx.fillStyle = p.habitatFill
      }
      ctx.fill()
    }
    ctx.globalAlpha = 1

    // Soft strokes (thicker & full opacity on hover / source highlight)
    ctx.lineJoin = 'round'
    ctx.lineCap = 'round'
    for (const comp of visibleComponents) {
      const dimmed = Boolean(s.highlightSourceId && comp.sourceId !== s.highlightSourceId)
      const hovered = comp.id === s.hoverComponentId
      const highlighted = comp.sourceId === s.highlightSourceId
      const isDashed = comp.presence === 'introduced' || comp.presence === 'extinct'
      const baseAlpha = hovered || highlighted ? 1 : isDashed ? 0.65 : 0.45
      ctx.globalAlpha = dimmed ? 0.15 : baseAlpha
      drawComponentPath(comp)

      ctx.setLineDash(isDashed ? [4, 3] : [])
      ctx.lineWidth = hovered || highlighted ? 1.5 : 0.75
      ctx.strokeStyle = comp.presence === 'extinct' ? withAlpha(p.ink, 0.6) : p.habitatStroke
      ctx.stroke()
    }
    ctx.setLineDash([])
    ctx.globalAlpha = 1

    // Tiny-range halos only when the species itself is a small-range/island endemic
    if (visibleComponents.length <= 5 && visibleComponents.every(c => c.tiny)) {
      for (const comp of visibleComponents) {
        const [[bx0, by0], [bx1, by1]] = path.bounds(comp.geometry)
        const pxSize = Math.max(bx1 - bx0, by1 - by0)
        if (pxSize >= 10) continue
        const center = proj(comp.centroid)
        if (!center) continue
        const opacity = pxSize <= 6 ? 1 : 1 - (pxSize - 6) / 4
        const dimmed = Boolean(s.highlightSourceId && comp.sourceId !== s.highlightSourceId)
        const r = Math.max(6, 4 + pxSize * 0.5)

        ctx.globalAlpha = opacity * (dimmed ? 0.25 : 1)
        ctx.beginPath()
        ctx.arc(center[0], center[1], r, 0, Math.PI * 2)
        ctx.fillStyle = comp.presence === 'extinct' ? withAlpha(p.ink, 0.12) : p.habitatHalo
        ctx.fill()
        ctx.lineWidth = 1.25
        ctx.strokeStyle = comp.presence === 'extinct' ? withAlpha(p.ink, 0.6) : p.habitatStroke
        ctx.stroke()
      }
      ctx.globalAlpha = 1
    }

    // 8. Occurrence points
    if (s.habitat.points.length > 0 && !hidden.has('native')) {
      const pointR = clamp(1.75, 1.5 + s.k * 0.15, 3)
      if (s.habitat.points.length > 2000 && typeof document !== 'undefined') {
        const key = `${width}x${height}@${dpr}:${s.dark ? 1 : 0}:${s.rotateLon.toFixed(2)}:${s.southLat ?? DEFAULT_MAP_SOUTH_LAT}:${s.k.toFixed(3)}:${s.tx.toFixed(1)}:${s.ty.toFixed(1)}:${s.highlightSourceId ?? ''}:${s.habitat.points.length}:${s.habitat.centroid[0].toFixed(2)},${s.habitat.centroid[1].toFixed(2)}`
        if (!pointCacheCanvas) {
          pointCacheCanvas = document.createElement('canvas')
        }
        const pw = Math.max(1, Math.round(width * dpr))
        const ph = Math.max(1, Math.round(height * dpr))
        if (
          pointCacheKey !== key ||
          pointCacheCanvas.width !== pw ||
          pointCacheCanvas.height !== ph
        ) {
          pointCacheCanvas.width = pw
          pointCacheCanvas.height = ph
          const pCtx = pointCacheCanvas.getContext('2d')
          if (pCtx) {
            pCtx.setTransform(dpr, 0, 0, dpr, 0, 0)
            pCtx.clearRect(0, 0, width, height)
            drawPointsLayer(
              pCtx,
              proj,
              s.habitat.points,
              pointR,
              p.habitatPoint,
              p.habitatPointRing,
              s.highlightSourceId,
              null
            )
          }
          pointCacheKey = key
        }
        ctx.drawImage(pointCacheCanvas, 0, 0, width, height)
        if (s.hoverPointIndex !== null && s.hoverPointIndex !== undefined) {
          const hp = s.habitat.points[s.hoverPointIndex]
          if (hp) {
            drawPointsLayer(
              ctx,
              proj,
              [hp],
              pointR + 1.2,
              p.habitatPoint,
              p.habitatPointRing,
              null,
              0
            )
          }
        }
      } else {
        drawPointsLayer(
          ctx,
          proj,
          s.habitat.points,
          pointR,
          p.habitatPoint,
          p.habitatPointRing,
          s.highlightSourceId,
          s.hoverPointIndex
        )
      }
    }
  }

  ctx.restore() // end Sphere clip

  ctx.restore()
}
