/**
 * Client-only Three.js stylized toon globe for species habitat & distribution.
 * Never import this module statically from a component: load it with
 * `await import('~/utils/habitatGlobeScene')` inside `onMounted` so Three.js stays out of SSR.
 */
import * as THREE from 'three'
import { OutlineEffect } from 'three/examples/jsm/effects/OutlineEffect.js'
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js'
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js'
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js'
import {
  geoContains,
  geoDistance,
  geoEquirectangular,
  geoGraticule,
  geoInterpolate,
  geoPath,
} from 'd3-geo'
import type { HabitatHoverInfo, HabitatPresence, HabitatSourceId } from '#shared/types/habitats'
import type { HabitatComponent, HabitatRender } from '~/utils/habitat'
import { HABITAT_PALETTE } from '~/utils/habitatStyle'
import { makeGradientMap, noOutline, OUTLINE_THICKNESS, SCENE_PALETTE } from '~/utils/sceneStyle'

export interface HabitatGlobeOptions {
  host: HTMLElement
  dark: boolean
  reducedMotion: boolean
  ariaLabel?: string
  onHover?: (info: HabitatHoverInfo | null) => void
  onViewChange?: (v: { lon: number; lat: number; zoom: number }) => void
  onWheelHint?: () => void
}

export interface HabitatGlobeHandle {
  setData: (land: GeoJSON.MultiPolygon | null, habitat: HabitatRender | null) => void
  setDark: (dark: boolean) => void
  setHiddenPresence: (hidden: readonly HabitatPresence[]) => void
  highlightSource: (sourceId: string | null) => void
  focus: (lon: number, lat: number, zoom?: number, animate?: boolean) => void
  zoomBy: (factor: number) => void
  resetView: () => void
  getViewCenter: () => { lon: number; lat: number; zoom: number }
  pause: () => void
  resume: () => void
  dispose: () => void
}

const UP = new THREE.Vector3(0, 1, 0)
const Z_AXIS = new THREE.Vector3(0, 0, 1)
const CAMERA_PITCH = 0.22
const CAMERA_FOV = 28
const MAX_TILT = THREE.MathUtils.degToRad(75)
const MAX_POINTS = 4000

const PRESENCE_SORT_ORDER: Record<HabitatPresence, number> = {
  extinct: 0,
  uncertain: 1,
  introduced: 2,
  reintroduced: 3,
  native: 4,
}

function parseColor(css: string): { hex: string; alpha: number } {
  const trimmed = css.trim()
  if (trimmed.startsWith('#')) {
    if (trimmed.length === 9) {
      return {
        hex: trimmed.slice(0, 7),
        alpha: parseInt(trimmed.slice(7, 9), 16) / 255,
      }
    }
    return { hex: trimmed, alpha: 1 }
  }
  const m = trimmed.match(
    /rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*[,/]\s*([\d.]+))?\s*\)/
  )
  if (m) {
    const r = Math.round(Number(m[1])).toString(16).padStart(2, '0')
    const g = Math.round(Number(m[2])).toString(16).padStart(2, '0')
    const b = Math.round(Number(m[3])).toString(16).padStart(2, '0')
    return {
      hex: `#${r}${g}${b}`,
      alpha: m[4] !== undefined ? Number(m[4]) : 1,
    }
  }
  return { hex: '#888888', alpha: 1 }
}

function withAlpha(css: string, alpha: number): string {
  const { hex } = parseColor(css)
  const r = parseInt(hex.slice(1, 3), 16)
  const g = parseInt(hex.slice(3, 5), 16)
  const b = parseInt(hex.slice(5, 7), 16)
  return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, alpha))})`
}

function normalizeLon(lon: number): number {
  let l = ((((lon + 180) % 360) + 360) % 360) - 180
  if (l === -180) l = 180
  return l
}

/**
 * Convert geographic [lon, lat] in degrees to Three.js SphereGeometry local space at radius r.
 * Matches SphereGeometry's equirectangular UV mapping where u = (lon + 180) / 360.
 */
function lonLatToVec3(lon: number, lat: number, r = 1, out = new THREE.Vector3()): THREE.Vector3 {
  const lambda = THREE.MathUtils.degToRad(lon)
  const phi = THREE.MathUtils.degToRad(lat)
  const cosLat = Math.cos(phi)
  return out.set(r * cosLat * Math.cos(lambda), r * Math.sin(phi), -r * cosLat * Math.sin(lambda))
}

function vec3ToLonLat(v: THREE.Vector3): [number, number] {
  const r = v.length() || 1
  const lat = THREE.MathUtils.radToDeg(Math.asin(THREE.MathUtils.clamp(v.y / r, -1, 1)))
  const lon = THREE.MathUtils.radToDeg(Math.atan2(-v.z, v.x))
  return [normalizeLon(lon), lat]
}

function yawTiltForLonLat(lon: number, lat: number): { yaw: number; tilt: number } {
  return {
    yaw: -THREE.MathUtils.degToRad(lon + 90),
    tilt: THREE.MathUtils.clamp(THREE.MathUtils.degToRad(lat), -MAX_TILT, MAX_TILT),
  }
}

function lonLatFromYawTilt(yaw: number, tilt: number): { lon: number; lat: number } {
  return {
    lon: normalizeLon(-THREE.MathUtils.radToDeg(yaw) - 90),
    lat: THREE.MathUtils.radToDeg(tilt),
  }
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

/** Returns null when WebGL is unavailable. */
export function createHabitatGlobe(opts: HabitatGlobeOptions): HabitatGlobeHandle | null {
  let renderer: THREE.WebGLRenderer
  try {
    renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: 'low-power',
    })
  } catch {
    return null
  }
  if (!renderer.getContext()) {
    renderer.dispose()
    return null
  }

  const { host } = opts
  let dark = opts.dark
  const reducedMotion = opts.reducedMotion

  const dpr = Math.min(window.devicePixelRatio || 1, 2)
  renderer.setPixelRatio(dpr)
  renderer.setClearColor(0x000000, 0)

  const effect = new OutlineEffect(renderer, { defaultThickness: OUTLINE_THICKNESS })
  const canvas = renderer.domElement
  canvas.style.display = 'block'
  canvas.style.width = '100%'
  canvas.style.height = '100%'
  canvas.style.touchAction = 'pan-y'
  canvas.style.cursor = 'grab'
  canvas.tabIndex = 0
  canvas.setAttribute('role', 'application')
  canvas.setAttribute('aria-roledescription', 'globe')
  if (opts.ariaLabel) canvas.setAttribute('aria-label', opts.ariaLabel)
  canvas.className = 'rounded-md outline-none'
  host.appendChild(canvas)

  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(CAMERA_FOV, 16 / 9, 0.1, 100)

  /* ---------------- Stage (matches ScaleCube3D) ---------------- */

  const hemi = new THREE.HemisphereLight()
  scene.add(hemi)

  const sun = new THREE.DirectionalLight(0xffffff, 1)
  sun.position.set(2.5, 5, 3.5)
  scene.add(sun)

  /* ---------------- Globe & Textures ---------------- */

  const globeGroup = new THREE.Group()
  scene.add(globeGroup)

  const hiResTex = renderer.capabilities.maxTextureSize >= 8192 && dpr >= 2
  const texW = hiResTex ? 4096 : 2048
  const texH = hiResTex ? 2048 : 1024
  const baseCanvas = document.createElement('canvas')
  baseCanvas.width = texW
  baseCanvas.height = texH
  const baseCtx = baseCanvas.getContext('2d')!
  const baseTexture = new THREE.CanvasTexture(baseCanvas)
  baseTexture.colorSpace = THREE.SRGBColorSpace
  baseTexture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy())
  baseTexture.generateMipmaps = true

  const maskCanvas = document.createElement('canvas')
  maskCanvas.width = 1024
  maskCanvas.height = 512
  const maskCtx = maskCanvas.getContext('2d')!
  const maskTexture = new THREE.CanvasTexture(maskCanvas)
  maskTexture.generateMipmaps = true

  const gradientMap = makeGradientMap()
  const globeGeo = new THREE.SphereGeometry(1, 96, 64)
  const globeMat = new THREE.MeshToonMaterial({
    gradientMap,
    map: baseTexture,
    emissiveMap: maskTexture,
    emissive: new THREE.Color('#e03e3e'),
    emissiveIntensity: 0.3,
  })
  const globeMesh = new THREE.Mesh(globeGeo, globeMat)
  globeGroup.add(globeMesh)

  // Fresnel atmosphere rim glow
  const atmoUniforms = {
    uColor: { value: new THREE.Color('#d6d1ca') },
    uAlpha: { value: 0.35 },
  }
  const atmoMat = new THREE.ShaderMaterial({
    uniforms: atmoUniforms,
    vertexShader: `
      varying vec3 vNormal;
      varying vec3 vViewDir;
      void main() {
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vNormal = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uAlpha;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      void main() {
        float rim = pow(1.0 - max(0.0, dot(-vNormal, vViewDir)), 2.5);
        gl_FragColor = vec4(uColor, rim * uAlpha);
      }
    `,
    side: THREE.BackSide,
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
  })
  atmoMat.userData.outlineParameters = noOutline
  const atmoGeo = new THREE.SphereGeometry(1.045, 48, 32)
  const atmoMesh = new THREE.Mesh(atmoGeo, atmoMat)
  globeGroup.add(atmoMesh)

  // Vector overlay groups in globe-local space
  const strokeGroup = new THREE.Group()
  globeGroup.add(strokeGroup)
  const markerGroup = new THREE.Group()
  globeGroup.add(markerGroup)
  const pointGroup = new THREE.Group()
  globeGroup.add(pointGroup)

  const lineMaterials: LineMaterial[] = []
  const ownedGeometries: THREE.BufferGeometry[] = []
  const ownedMaterials: THREE.Material[] = []

  /* ---------------- Data State ---------------- */

  let currentLand: GeoJSON.MultiPolygon | null = null
  let currentHabitat: HabitatRender | null = null
  let hiddenPresence = new Set<HabitatPresence>()
  let highlightSourceId: string | null = null
  let hoverComponentId: string | null = null

  function getSourceLabel(sourceId: string): string {
    if (!currentHabitat) return sourceId
    const src = currentHabitat.sources.find(
      s =>
        (s as { id?: string; sourceId?: string }).id === sourceId ||
        (s as { sourceId?: string }).sourceId === sourceId
    )
    return src?.shortLabel ?? sourceId
  }

  function getVisibleComponents(): HabitatComponent[] {
    if (!currentHabitat) return []
    return [...currentHabitat.components]
      .filter(c => !hiddenPresence.has(c.presence))
      .sort(
        (a, b) => (PRESENCE_SORT_ORDER[a.presence] ?? 0) - (PRESENCE_SORT_ORDER[b.presence] ?? 0)
      )
  }

  function paintBaseTexture() {
    const p = dark ? HABITAT_PALETTE.dark : HABITAT_PALETTE.light
    const proj = geoEquirectangular()
      .scale(texW / (2 * Math.PI))
      .translate([texW / 2, texH / 2])
    const path = geoPath(proj, baseCtx)

    baseCtx.clearRect(0, 0, texW, texH)
    baseCtx.fillStyle = p.ocean
    baseCtx.fillRect(0, 0, texW, texH)

    // 15° graticule
    const grat = geoGraticule().step([15, 15])()
    baseCtx.beginPath()
    path(grat)
    baseCtx.strokeStyle = p.graticule
    baseCtx.lineWidth = texW >= 4096 ? 1.5 : 1
    baseCtx.stroke()

    // Land + coast
    if (currentLand) {
      baseCtx.beginPath()
      path(currentLand)
      baseCtx.fillStyle = p.land
      baseCtx.fill()
      baseCtx.strokeStyle = p.coast
      baseCtx.lineWidth = texW >= 4096 ? 1.5 : 1
      baseCtx.lineJoin = 'round'
      baseCtx.stroke()
    }

    // Habitat fills + backup strokes
    const comps = getVisibleComponents()
    for (const comp of comps) {
      const dimmed = Boolean(highlightSourceId && comp.sourceId !== highlightSourceId)
      baseCtx.globalAlpha = dimmed ? 0.25 : 1
      baseCtx.beginPath()
      path(comp.geometry)
      if (comp.presence === 'extinct') {
        baseCtx.fillStyle = withAlpha(p.ink, 0.12)
      } else if (comp.presence === 'introduced') {
        baseCtx.fillStyle = p.habitatFillWeak
      } else {
        baseCtx.fillStyle = p.habitatFill
      }
      baseCtx.fill()

      baseCtx.lineWidth = texW >= 4096 ? 1.5 : 1
      baseCtx.lineJoin = 'round'
      baseCtx.setLineDash(
        comp.presence === 'introduced' || comp.presence === 'extinct' ? [6, 4] : []
      )
      baseCtx.strokeStyle =
        comp.presence === 'extinct' ? withAlpha(p.ink, 0.45) : withAlpha(p.habitatStroke, 0.45)
      baseCtx.stroke()
    }
    baseCtx.setLineDash([])
    baseCtx.globalAlpha = 1
    baseTexture.needsUpdate = true
  }

  function paintEmissiveMask() {
    const W = maskCanvas.width
    const H = maskCanvas.height
    const proj = geoEquirectangular()
      .scale(W / (2 * Math.PI))
      .translate([W / 2, H / 2])
    const path = geoPath(proj, maskCtx)

    maskCtx.fillStyle = '#000000'
    maskCtx.fillRect(0, 0, W, H)

    const comps = getVisibleComponents()
    for (const comp of comps) {
      if (comp.presence === 'extinct') continue
      const dimmed = Boolean(highlightSourceId && comp.sourceId !== highlightSourceId)
      const hovered = comp.id === hoverComponentId
      let alpha = comp.presence === 'introduced' ? 0.45 : 0.9
      if (hovered) alpha = 1
      if (dimmed) alpha *= 0.25

      maskCtx.beginPath()
      path(comp.geometry)
      maskCtx.fillStyle = `rgba(255, 255, 255, ${alpha})`
      maskCtx.fill()
    }
    maskTexture.needsUpdate = true
  }

  function clearGroup(group: THREE.Group) {
    while (group.children.length > 0) {
      group.remove(group.children[0]!)
    }
  }

  function disposeDynamicOverlays() {
    clearGroup(strokeGroup)
    clearGroup(markerGroup)
    clearGroup(pointGroup)
    for (const m of lineMaterials) m.dispose()
    lineMaterials.length = 0
    for (const g of ownedGeometries) g.dispose()
    ownedGeometries.length = 0
    for (const m of ownedMaterials) m.dispose()
    ownedMaterials.length = 0
  }

  function buildRingSegments(coords: number[][], out: number[], radius = 1.0025) {
    if (coords.length < 2) return
    const v0 = new THREE.Vector3()
    const v1 = new THREE.Vector3()
    for (let i = 0; i < coords.length - 1; i++) {
      const a = coords[i]! as [number, number]
      const b = coords[i + 1]! as [number, number]
      const distDeg = (geoDistance(a, b) * 180) / Math.PI
      const steps = Math.max(1, Math.ceil(distDeg / 1.5))
      const interp = steps > 1 ? geoInterpolate(a, b) : null
      for (let s = 0; s < steps; s++) {
        const p0 = interp ? interp(s / steps) : a
        const p1 = interp ? interp((s + 1) / steps) : b
        lonLatToVec3(p0[0], p0[1], radius, v0)
        lonLatToVec3(p1[0], p1[1], radius, v1)
        out.push(v0.x, v0.y, v0.z, v1.x, v1.y, v1.z)
      }
    }
  }

  function rebuildVectorOverlays() {
    disposeDynamicOverlays()
    const p = dark ? HABITAT_PALETTE.dark : HABITAT_PALETTE.light
    const comps = getVisibleComponents()

    // 1. Crisp vector strokes bucketed by style
    type BucketKey = 'native' | 'introduced' | 'extinct' | 'hover' | 'highlight' | 'dimmed'
    const buckets: Record<BucketKey, number[]> = {
      native: [],
      introduced: [],
      extinct: [],
      hover: [],
      highlight: [],
      dimmed: [],
    }

    for (const comp of comps) {
      const dimmed = Boolean(highlightSourceId && comp.sourceId !== highlightSourceId)
      const hovered = comp.id === hoverComponentId
      const highlighted = Boolean(highlightSourceId && comp.sourceId === highlightSourceId)
      let key: BucketKey = 'native'
      if (hovered) key = 'hover'
      else if (dimmed) key = 'dimmed'
      else if (highlighted) key = 'highlight'
      else if (comp.presence === 'extinct') key = 'extinct'
      else if (comp.presence === 'introduced') key = 'introduced'

      for (const ring of comp.geometry.coordinates) {
        buildRingSegments(ring, buckets[key], hovered ? 1.003 : 1.0025)
      }
    }

    const strokeParsed = parseColor(p.habitatStroke)
    const inkParsed = parseColor(p.ink)

    const bucketDefs: Array<{
      key: BucketKey
      color: string
      linewidth: number
      dashed: boolean
      opacity: number
    }> = [
      { key: 'dimmed', color: strokeParsed.hex, linewidth: 1, dashed: false, opacity: 0.15 },
      { key: 'extinct', color: inkParsed.hex, linewidth: 1, dashed: true, opacity: 0.45 },
      { key: 'introduced', color: strokeParsed.hex, linewidth: 1.1, dashed: true, opacity: 0.6 },
      { key: 'native', color: strokeParsed.hex, linewidth: 1, dashed: false, opacity: 0.42 },
      { key: 'highlight', color: strokeParsed.hex, linewidth: 1.75, dashed: false, opacity: 0.95 },
      { key: 'hover', color: strokeParsed.hex, linewidth: 1.75, dashed: false, opacity: 1 },
    ]

    for (const def of bucketDefs) {
      const pos = buckets[def.key]
      if (pos.length === 0) continue
      const geo = new LineSegmentsGeometry()
      geo.setPositions(pos)
      ownedGeometries.push(geo)

      const mat = new LineMaterial({
        color: new THREE.Color(def.color).getHex(),
        linewidth: def.linewidth,
        worldUnits: false,
        resolution: new THREE.Vector2(Math.max(1, width), Math.max(1, height)),
        dashed: def.dashed,
        dashScale: 1,
        dashSize: 0.025,
        gapSize: 0.018,
        transparent: true,
        opacity: def.opacity,
        depthTest: true,
      })
      lineMaterials.push(mat)

      const line = new LineSegments2(geo, mat)
      if (def.dashed) line.computeLineDistances()
      line.userData.outlineParameters = noOutline
      strokeGroup.add(line)
    }

    // 2. Tiny range ring + pin markers (§5.5)
    const tinyComps = comps.filter(c => c.tiny)
    interface MarkerCluster {
      lon: number
      lat: number
      count: number
      extinct: boolean
    }
    const clusters: MarkerCluster[] = []
    if (tinyComps.length > 12) {
      for (const c of tinyComps) {
        let matched: MarkerCluster | null = null
        for (const cl of clusters) {
          const distDeg = (geoDistance(c.centroid, [cl.lon, cl.lat]) * 180) / Math.PI
          if (distDeg <= 3) {
            matched = cl
            break
          }
        }
        if (matched) {
          matched.lon = (matched.lon * matched.count + c.centroid[0]) / (matched.count + 1)
          matched.lat = (matched.lat * matched.count + c.centroid[1]) / (matched.count + 1)
          matched.count++
          matched.extinct = matched.extinct && c.presence === 'extinct'
        } else {
          clusters.push({
            lon: c.centroid[0],
            lat: c.centroid[1],
            count: 1,
            extinct: c.presence === 'extinct',
          })
        }
      }
    } else {
      for (const c of tinyComps) {
        clusters.push({
          lon: c.centroid[0],
          lat: c.centroid[1],
          count: 1,
          extinct: c.presence === 'extinct',
        })
      }
    }

    if (clusters.length > 0) {
      const haloParsed = parseColor(p.habitatHalo)
      const haloMat = new THREE.MeshBasicMaterial({
        color: haloParsed.hex,
        transparent: true,
        opacity: haloParsed.alpha,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
      haloMat.userData.outlineParameters = noOutline
      const strokeMat = new THREE.MeshBasicMaterial({
        color: strokeParsed.hex,
        side: THREE.DoubleSide,
      })
      strokeMat.userData.outlineParameters = noOutline
      ownedMaterials.push(haloMat, strokeMat)

      const pinGeo = new THREE.CylinderGeometry(0.0025, 0.0025, 0.07, 6)
      pinGeo.translate(0, 0.035, 0)
      const headGeo = new THREE.SphereGeometry(0.008, 10, 8)
      headGeo.translate(0, 0.07, 0)
      ownedGeometries.push(pinGeo, headGeo)

      const normal = new THREE.Vector3()
      const q = new THREE.Quaternion()

      for (const cl of clusters) {
        const radius = cl.count > 1 ? 0.028 : 0.022
        const haloGeo = new THREE.CircleGeometry(radius, 24)
        haloGeo.rotateX(-Math.PI / 2)
        const ringGeo = new THREE.RingGeometry(radius, radius + 0.006, 32)
        ringGeo.rotateX(-Math.PI / 2)
        ownedGeometries.push(haloGeo, ringGeo)

        const m = new THREE.Group()
        lonLatToVec3(cl.lon, cl.lat, 1.004, normal)
        m.position.copy(normal)
        normal.normalize()
        q.setFromUnitVectors(UP, normal)
        m.quaternion.copy(q)
        m.scale.setScalar(Math.max(0.5, 1 / zoom))

        const haloMesh = new THREE.Mesh(haloGeo, haloMat)
        const ringMesh = new THREE.Mesh(ringGeo, strokeMat)
        const pinMesh = new THREE.Mesh(pinGeo, strokeMat)
        const headMesh = new THREE.Mesh(headGeo, strokeMat)
        haloMesh.userData.outlineParameters = noOutline
        ringMesh.userData.outlineParameters = noOutline
        pinMesh.userData.outlineParameters = noOutline
        headMesh.userData.outlineParameters = noOutline

        m.add(haloMesh, ringMesh, pinMesh, headMesh)
        markerGroup.add(m)
      }
    }

    // 3. Occurrence points (InstancedMesh)
    if (currentHabitat && currentHabitat.points.length > 0 && !hiddenPresence.has('native')) {
      const pts = currentHabitat.points
      const count = Math.min(pts.length, MAX_POINTS)

      const ringParsed = parseColor(p.habitatPointRing)
      const ptParsed = parseColor(p.habitatPoint)

      const ringGeo = new THREE.CircleGeometry(0.0082, 10)
      const dotGeo = new THREE.CircleGeometry(0.0062, 10)
      const ringMat = new THREE.MeshBasicMaterial({
        color: ringParsed.hex,
        transparent: true,
        opacity: ringParsed.alpha,
        depthWrite: false,
      })
      ringMat.userData.outlineParameters = noOutline
      const dotMat = new THREE.MeshBasicMaterial({
        color: ptParsed.hex,
        transparent: true,
        opacity: ptParsed.alpha,
      })
      dotMat.userData.outlineParameters = noOutline
      ownedGeometries.push(ringGeo, dotGeo)
      ownedMaterials.push(ringMat, dotMat)

      const ringInst = new THREE.InstancedMesh(ringGeo, ringMat, count)
      const dotInst = new THREE.InstancedMesh(dotGeo, dotMat, count)
      ringInst.userData.outlineParameters = noOutline
      dotInst.userData.outlineParameters = noOutline

      const pos = new THREE.Vector3()
      const norm = new THREE.Vector3()
      const q = new THREE.Quaternion()
      const sVec = new THREE.Vector3()
      const mat4 = new THREE.Matrix4()
      const ptScale = THREE.MathUtils.clamp(1 / zoom, 0.35, 1.2)

      for (let i = 0; i < count; i++) {
        const pt = pts[i]!
        lonLatToVec3(pt.lon, pt.lat, 1, norm)
        q.setFromUnitVectors(Z_AXIS, norm)
        sVec.setScalar(ptScale)

        pos.copy(norm).multiplyScalar(1.0028)
        mat4.compose(pos, q, sVec)
        ringInst.setMatrixAt(i, mat4)

        pos.copy(norm).multiplyScalar(1.0032)
        mat4.compose(pos, q, sVec)
        dotInst.setMatrixAt(i, mat4)
      }
      ringInst.instanceMatrix.needsUpdate = true
      dotInst.instanceMatrix.needsUpdate = true

      pointGroup.add(ringInst, dotInst)
    }
  }

  function applyTheme() {
    const sp = dark ? SCENE_PALETTE.dark : SCENE_PALETTE.light
    const hp = dark ? HABITAT_PALETTE.dark : HABITAT_PALETTE.light

    hemi.color.set(sp.hemiSky)
    hemi.groundColor.set(sp.hemiGround)
    hemi.intensity = sp.hemi
    sun.intensity = sp.sun

    globeMat.userData.outlineParameters = {
      thickness: OUTLINE_THICKNESS,
      color: [...sp.outline],
      alpha: sp.outlineAlpha,
    }

    const emissiveCfg = hp.habitatEmissive as unknown
    if (typeof emissiveCfg === 'string') {
      const parsed = parseColor(emissiveCfg)
      globeMat.emissive.set(parsed.hex)
      globeMat.emissiveIntensity = dark ? 0.38 : 0.3
    } else if (emissiveCfg && typeof emissiveCfg === 'object' && 'color' in emissiveCfg) {
      const e = emissiveCfg as { color: string; intensity: number }
      globeMat.emissive.set(parseColor(e.color).hex)
      globeMat.emissiveIntensity = e.intensity
    }

    const atmoParsed = parseColor(hp.atmosphere)
    atmoUniforms.uColor.value.set(atmoParsed.hex)
    atmoUniforms.uAlpha.value = atmoParsed.alpha
    atmoMat.blending = dark ? THREE.AdditiveBlending : THREE.NormalBlending
    atmoMat.needsUpdate = true

    paintBaseTexture()
    paintEmissiveMask()
    rebuildVectorOverlays()
    requestRender()
  }

  /* ---------------- Camera & Orientation ---------------- */

  let width = 0
  let height = 0
  let baseDist = 5.01
  let zoom = 1
  let targetZoom = 1

  let yaw = -Math.PI / 2
  let tilt = 0

  // Fly animation state
  let flyActive = false
  let flyStart = 0
  let flyDuration = 900
  let flyStartYaw = -Math.PI / 2
  let flyDeltaYaw = 0
  let flyStartTilt = 0
  let flyEndTilt = 0
  let flyStartZoom = 1
  let flyEndZoom = 1

  const globeEuler = new THREE.Euler(0, 0, 0, 'XYZ')

  function applyGlobeOrientation() {
    globeEuler.set(tilt, yaw, 0, 'XYZ')
    globeGroup.quaternion.setFromEuler(globeEuler)
  }

  function updateCameraDistance() {
    const dist = baseDist / zoom
    camera.position.set(0, dist * Math.sin(CAMERA_PITCH), dist * Math.cos(CAMERA_PITCH))
    camera.lookAt(0, 0, 0)
  }

  function updateMarkerAndPointScales() {
    const markerScale = Math.max(0.5, 1 / zoom)
    for (const m of markerGroup.children) {
      m.scale.setScalar(markerScale)
    }
    const ptScale = THREE.MathUtils.clamp(1 / zoom, 0.35, 1.2)
    const tmpPos = new THREE.Vector3()
    const tmpQuat = new THREE.Quaternion()
    const tmpScale = new THREE.Vector3()
    const tmpMat = new THREE.Matrix4()
    for (const obj of pointGroup.children) {
      const inst = obj as THREE.InstancedMesh
      if (!inst.isInstancedMesh) continue
      for (let i = 0; i < inst.count; i++) {
        inst.getMatrixAt(i, tmpMat)
        tmpMat.decompose(tmpPos, tmpQuat, tmpScale)
        tmpScale.setScalar(ptScale)
        tmpMat.compose(tmpPos, tmpQuat, tmpScale)
        inst.setMatrixAt(i, tmpMat)
      }
      inst.instanceMatrix.needsUpdate = true
    }
  }

  function computeInitialTarget(h: HabitatRender | null): {
    lon: number
    lat: number
    zoom: number
  } {
    if (!h) return { lon: 15, lat: 15, zoom: 1 }
    const [[west], [east]] = h.bounds
    const lonSpan = east >= west ? east - west : 360 - west + east
    const lat = lonSpan > 180 ? 15 : h.centroid[1]
    return { lon: h.centroid[0], lat, zoom: 1 }
  }

  function focus(lon: number, lat: number, nextZoom = zoom, animate = true) {
    const target = yawTiltForLonLat(lon, lat)
    const clampedZoom = THREE.MathUtils.clamp(nextZoom, 1, 4)

    if (!animate || reducedMotion) {
      flyActive = false
      yaw = target.yaw
      tilt = target.tilt
      zoom = clampedZoom
      targetZoom = clampedZoom
      applyGlobeOrientation()
      updateCameraDistance()
      updateMarkerAndPointScales()
      requestRender()
      opts.onViewChange?.(getViewCenter())
      return
    }

    flyStartYaw = yaw
    flyDeltaYaw = Math.atan2(Math.sin(target.yaw - yaw), Math.cos(target.yaw - yaw))
    flyStartTilt = tilt
    flyEndTilt = target.tilt
    flyStartZoom = zoom
    flyEndZoom = clampedZoom
    flyStart = performance.now()
    flyDuration = 900
    flyActive = true
    startLoop()
  }

  function resetView() {
    const t = computeInitialTarget(currentHabitat)
    focus(t.lon, t.lat, t.zoom, true)
  }

  function zoomBy(factor: number) {
    targetZoom = THREE.MathUtils.clamp(targetZoom * factor, 1, 4)
    if (reducedMotion) {
      zoom = targetZoom
      updateCameraDistance()
      updateMarkerAndPointScales()
      requestRender()
      opts.onViewChange?.(getViewCenter())
    } else {
      startLoop()
    }
  }

  function getViewCenter(): { lon: number; lat: number; zoom: number } {
    const { lon, lat } = lonLatFromYawTilt(yaw, tilt)
    return { lon, lat, zoom }
  }

  /* ---------------- Interaction & Raycast Hover ---------------- */

  let dragging = false
  let hoveredOnGlobe = false
  let lastInteraction = performance.now()
  const activePointers = new Map<number, { x: number; y: number }>()
  let prevPinchDist = 0

  const raycaster = new THREE.Raycaster()
  const pointerNdc = new THREE.Vector2()
  const localHit = new THREE.Vector3()
  let hoverDirty = false
  let lastPointerClient: { x: number; y: number } | null = null

  function runHoverTest() {
    hoverDirty = false
    if (!lastPointerClient || !currentHabitat || width <= 0 || height <= 0) return

    const rect = canvas.getBoundingClientRect()
    pointerNdc.set(
      ((lastPointerClient.x - rect.left) / rect.width) * 2 - 1,
      -((lastPointerClient.y - rect.top) / rect.height) * 2 + 1
    )
    raycaster.setFromCamera(pointerNdc, camera)
    const hits = raycaster.intersectObject(globeMesh, false)
    if (hits.length === 0) {
      if (hoverComponentId !== null) {
        hoverComponentId = null
        paintEmissiveMask()
        rebuildVectorOverlays()
        requestRender()
      }
      opts.onHover?.(null)
      return
    }

    localHit.copy(hits[0]!.point)
    globeGroup.worldToLocal(localHit)
    const lonLat = vec3ToLonLat(localHit)

    const ordered = getVisibleComponents().reverse()
    let matched: HabitatComponent | null = null
    for (const comp of ordered) {
      if (!inBbox(lonLat[0], lonLat[1], comp.bbox, 0.5)) continue
      if (geoContains(comp.geometry, lonLat)) {
        matched = comp
        break
      }
    }
    if (!matched) {
      for (const comp of ordered) {
        if (!comp.tiny) continue
        const distDeg = (geoDistance(lonLat, comp.centroid) * 180) / Math.PI
        if (distDeg <= Math.max(0.9, comp.angularRadiusDeg * 1.5)) {
          matched = comp
          break
        }
      }
    }

    if (matched) {
      if (hoverComponentId !== matched.id) {
        hoverComponentId = matched.id
        paintEmissiveMask()
        rebuildVectorOverlays()
        requestRender()
      }
      opts.onHover?.({
        componentId: matched.id,
        name: matched.name ?? presenceDisplayName(matched.presence),
        presence: matched.presence,
        season: matched.season,
        sourceId: matched.sourceId as HabitatSourceId,
        sourceLabel: getSourceLabel(matched.sourceId),
        lonLat,
      })
    } else {
      if (hoverComponentId !== null) {
        hoverComponentId = null
        paintEmissiveMask()
        rebuildVectorOverlays()
        requestRender()
      }
      opts.onHover?.(null)
    }
  }

  function onPointerDown(e: PointerEvent) {
    activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
    lastInteraction = performance.now()
    flyActive = false

    if (activePointers.size === 2) {
      const pts = [...activePointers.values()]
      prevPinchDist = Math.hypot(pts[1]!.x - pts[0]!.x, pts[1]!.y - pts[0]!.y)
      canvas.setPointerCapture(e.pointerId)
      return
    }

    dragging = true
    canvas.setPointerCapture(e.pointerId)
    canvas.style.cursor = 'grabbing'
  }

  function onPointerMove(e: PointerEvent) {
    hoveredOnGlobe = true
    if (activePointers.has(e.pointerId)) {
      const prev = activePointers.get(e.pointerId)!
      activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY })

      if (activePointers.size === 2) {
        const pts = [...activePointers.values()]
        const dist = Math.hypot(pts[1]!.x - pts[0]!.x, pts[1]!.y - pts[0]!.y)
        if (prevPinchDist > 0) {
          targetZoom = THREE.MathUtils.clamp(targetZoom * (dist / prevPinchDist), 1, 4)
          zoom = targetZoom
          updateCameraDistance()
          updateMarkerAndPointScales()
          requestRender()
        }
        prevPinchDist = dist
        lastInteraction = performance.now()
        return
      }

      if (dragging) {
        const dx = e.clientX - prev.x
        const dy = e.clientY - prev.y
        const dYaw = (dx * 0.008) / zoom
        const dTilt = e.pointerType === 'touch' ? 0 : (dy * 0.008) / zoom
        yaw += dYaw
        tilt = THREE.MathUtils.clamp(tilt + dTilt, -MAX_TILT, MAX_TILT)
        lastInteraction = performance.now()
        applyGlobeOrientation()
        requestRender()
        return
      }
    }

    if (e.pointerType !== 'touch' && !dragging) {
      lastPointerClient = { x: e.clientX, y: e.clientY }
      hoverDirty = true
      startLoop()
    }
  }

  function onPointerUp(e: PointerEvent) {
    activePointers.delete(e.pointerId)
    if (activePointers.size < 2) prevPinchDist = 0
    if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId)
    if (activePointers.size === 0) {
      dragging = false
      canvas.style.cursor = 'grab'
      lastInteraction = performance.now()
      opts.onViewChange?.(getViewCenter())
    }
  }

  function onPointerLeave() {
    hoveredOnGlobe = false
    lastPointerClient = null
    hoverDirty = false
    if (hoverComponentId !== null) {
      hoverComponentId = null
      paintEmissiveMask()
      rebuildVectorOverlays()
      requestRender()
    }
    opts.onHover?.(null)
  }

  function onWheel(e: WheelEvent) {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault()
      lastInteraction = performance.now()
      const factor = Math.exp(-e.deltaY * 0.0025)
      targetZoom = THREE.MathUtils.clamp(targetZoom * factor, 1, 4)
      startLoop()
      return
    }
    opts.onWheelHint?.()
  }

  function onKeyDown(e: KeyboardEvent) {
    const step = THREE.MathUtils.degToRad(10)
    switch (e.key) {
      case 'ArrowLeft':
        e.preventDefault()
        yaw += step
        lastInteraction = performance.now()
        applyGlobeOrientation()
        requestRender()
        opts.onViewChange?.(getViewCenter())
        break
      case 'ArrowRight':
        e.preventDefault()
        yaw -= step
        lastInteraction = performance.now()
        applyGlobeOrientation()
        requestRender()
        opts.onViewChange?.(getViewCenter())
        break
      case 'ArrowUp':
        e.preventDefault()
        tilt = THREE.MathUtils.clamp(tilt + step, -MAX_TILT, MAX_TILT)
        lastInteraction = performance.now()
        applyGlobeOrientation()
        requestRender()
        opts.onViewChange?.(getViewCenter())
        break
      case 'ArrowDown':
        e.preventDefault()
        tilt = THREE.MathUtils.clamp(tilt - step, -MAX_TILT, MAX_TILT)
        lastInteraction = performance.now()
        applyGlobeOrientation()
        requestRender()
        opts.onViewChange?.(getViewCenter())
        break
      case '+':
      case '=':
        e.preventDefault()
        zoomBy(1.5)
        break
      case '-':
        e.preventDefault()
        zoomBy(1 / 1.5)
        break
      case '0':
      case 'Home':
        e.preventDefault()
        resetView()
        break
    }
  }

  canvas.addEventListener('pointerdown', onPointerDown)
  canvas.addEventListener('pointermove', onPointerMove)
  canvas.addEventListener('pointerup', onPointerUp)
  canvas.addEventListener('pointercancel', onPointerUp)
  canvas.addEventListener('pointerleave', onPointerLeave)
  canvas.addEventListener('wheel', onWheel, { passive: false })
  canvas.addEventListener('dblclick', resetView)
  canvas.addEventListener('keydown', onKeyDown)

  let contextLost = false
  function onContextLost(e: Event) {
    e.preventDefault()
    contextLost = true
  }
  function onContextRestored() {
    contextLost = false
    requestRender()
  }
  canvas.addEventListener('webglcontextlost', onContextLost)
  canvas.addEventListener('webglcontextrestored', onContextRestored)

  /* ---------------- Sizing & On-Demand Render Loop ---------------- */

  let disposed = false
  let paused = false
  let visible = true
  let raf = 0
  let needsRender = true
  let lastT = performance.now()
  let idleTimer: ReturnType<typeof setTimeout> | null = null

  function scheduleIdleCheck() {
    if (idleTimer) clearTimeout(idleTimer)
    if (disposed || reducedMotion) return
    const isSmallRange = Boolean(currentHabitat && currentHabitat.angularRadiusDeg < 12)
    if (isSmallRange || hoveredOnGlobe || hoverComponentId !== null) return
    idleTimer = setTimeout(() => {
      if (!disposed && !paused && visible && !document.hidden && !contextLost) {
        startLoop()
      }
    }, 4100)
  }

  function requestRender() {
    needsRender = true
    startLoop()
  }

  function startLoop() {
    if (!raf && !disposed && !paused && visible && !document.hidden && !contextLost) {
      lastT = performance.now()
      raf = requestAnimationFrame(tick)
    }
  }

  function resize() {
    const w = Math.max(1, host.clientWidth)
    const h = Math.max(1, host.clientHeight)
    if (w === width && h === height) return
    width = w
    height = h
    renderer.setSize(w, h, false)
    camera.aspect = w / h
    camera.updateProjectionMatrix()

    const factor = w >= 480 ? 0.78 : 0.8
    const halfFovRad = THREE.MathUtils.degToRad(CAMERA_FOV / 2)
    const dVert = 1 / (factor * Math.tan(halfFovRad))
    baseDist = camera.aspect >= 1 ? dVert : dVert / camera.aspect
    updateCameraDistance()

    for (const lm of lineMaterials) {
      lm.resolution.set(w, h)
    }
    requestRender()
  }

  const ro = new ResizeObserver(resize)
  ro.observe(host)

  const io = new IntersectionObserver(entries => {
    visible = entries.some(e => e.isIntersecting)
    if (visible && !paused) startLoop()
  })
  io.observe(host)

  function onVisibility() {
    if (!document.hidden && visible && !paused) startLoop()
  }
  document.addEventListener('visibilitychange', onVisibility)

  function tick(t: number) {
    raf = 0
    if (disposed || paused || !visible || document.hidden || contextLost) return
    const dt = Math.min(0.05, (t - lastT) / 1000)
    lastT = t

    if (hoverDirty) {
      runHoverTest()
    }

    let animating = false

    // Fly animation
    if (flyActive) {
      const progress = Math.min(1, (t - flyStart) / flyDuration)
      const ease = 1 - Math.pow(1 - progress, 3)
      yaw = flyStartYaw + flyDeltaYaw * ease
      tilt = flyStartTilt + (flyEndTilt - flyStartTilt) * ease
      applyGlobeOrientation()
      zoom = flyStartZoom + (flyEndZoom - flyStartZoom) * ease
      targetZoom = zoom
      updateCameraDistance()
      updateMarkerAndPointScales()
      needsRender = true
      if (progress >= 1) {
        flyActive = false
        opts.onViewChange?.(getViewCenter())
      } else {
        animating = true
      }
    }

    // Zoom easing
    if (!flyActive && Math.abs(targetZoom - zoom) > 0.001) {
      zoom += (targetZoom - zoom) * Math.min(1, dt * 12)
      updateCameraDistance()
      updateMarkerAndPointScales()
      needsRender = true
      if (Math.abs(targetZoom - zoom) > 0.001) {
        animating = true
      } else {
        zoom = targetZoom
        opts.onViewChange?.(getViewCenter())
      }
    }

    // Idle auto-rotate after 4 s
    const isSmallRange = Boolean(currentHabitat && currentHabitat.angularRadiusDeg < 12)
    if (
      !reducedMotion &&
      !dragging &&
      !flyActive &&
      !hoveredOnGlobe &&
      hoverComponentId === null &&
      !isSmallRange &&
      t - lastInteraction > 4000
    ) {
      yaw += dt * 0.05
      applyGlobeOrientation()
      needsRender = true
      animating = true
    }

    if (needsRender) {
      needsRender = false
      effect.render(scene, camera)
    }

    if (animating) {
      raf = requestAnimationFrame(tick)
    } else {
      scheduleIdleCheck()
    }
  }

  applyTheme()
  resize()

  return {
    setData(land, habitat) {
      const hadHabitat = currentHabitat !== null
      currentLand = land
      currentHabitat = habitat
      hoverComponentId = null
      paintBaseTexture()
      paintEmissiveMask()
      rebuildVectorOverlays()
      const init = computeInitialTarget(habitat)
      focus(init.lon, init.lat, init.zoom, hadHabitat && !reducedMotion)
    },
    setDark(next) {
      if (next === dark) return
      dark = next
      applyTheme()
    },
    setHiddenPresence(hidden) {
      hiddenPresence = new Set(hidden)
      paintBaseTexture()
      paintEmissiveMask()
      rebuildVectorOverlays()
      requestRender()
    },
    highlightSource(sourceId) {
      if (sourceId === highlightSourceId) return
      highlightSourceId = sourceId
      paintBaseTexture()
      paintEmissiveMask()
      rebuildVectorOverlays()
      requestRender()
    },
    focus(lon, lat, nextZoom, animate = true) {
      focus(lon, lat, nextZoom ?? zoom, animate)
    },
    zoomBy,
    resetView,
    getViewCenter,
    pause() {
      paused = true
      if (raf) {
        cancelAnimationFrame(raf)
        raf = 0
      }
      if (idleTimer) {
        clearTimeout(idleTimer)
        idleTimer = null
      }
    },
    resume() {
      paused = false
      requestRender()
    },
    dispose() {
      disposed = true
      if (raf) cancelAnimationFrame(raf)
      raf = 0
      if (idleTimer) clearTimeout(idleTimer)
      ro.disconnect()
      io.disconnect()
      document.removeEventListener('visibilitychange', onVisibility)
      canvas.removeEventListener('pointerdown', onPointerDown)
      canvas.removeEventListener('pointermove', onPointerMove)
      canvas.removeEventListener('pointerup', onPointerUp)
      canvas.removeEventListener('pointercancel', onPointerUp)
      canvas.removeEventListener('pointerleave', onPointerLeave)
      canvas.removeEventListener('wheel', onWheel)
      canvas.removeEventListener('dblclick', resetView)
      canvas.removeEventListener('keydown', onKeyDown)
      canvas.removeEventListener('webglcontextlost', onContextLost)
      canvas.removeEventListener('webglcontextrestored', onContextRestored)

      disposeDynamicOverlays()
      globeGeo.dispose()
      globeMat.dispose()
      atmoGeo.dispose()
      atmoMat.dispose()
      baseTexture.dispose()
      maskTexture.dispose()
      gradientMap.dispose()
      renderer.renderLists.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
      canvas.remove()
    },
  }
}
