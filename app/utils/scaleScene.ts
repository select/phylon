/**
 * Client-only Three.js scene for the cube-vs-reference scale comparison.
 * Never import this module statically from a component: load it with
 * `await import('~/utils/scaleScene')` inside `onMounted` so Three.js stays out of SSR.
 *
 * Style: toon shading (stepped gradient) + ink outlines (OutlineEffect). Every model,
 * procedural or GLB, is recoloured from its original material lightness onto a muted
 * per-reference tint, so mixed sources read as one illustrated set.
 */
import * as THREE from 'three'
import { OutlineEffect } from 'three/examples/jsm/effects/OutlineEffect.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { SCENE_PALETTE, OUTLINE_THICKNESS, makeGradientMap, noOutline } from '~/utils/sceneStyle'
import type { ScaleReference } from '~/utils/scaleReferences'

export interface ScaleSceneOptions {
  /** Element the canvas is appended to; its size drives the renderer. */
  host: HTMLElement
  /** Overlay labels positioned above the cube and the reference each frame. */
  cubeLabel?: HTMLElement | null
  refLabel?: HTMLElement | null
  dark: boolean
  accent: string
  reducedMotion: boolean
  /** URL prefix of `public/models/scale/`, including the app base URL and trailing slash. */
  modelBaseUrl: string
  /** Called while a reference model is being fetched. */
  onLoading?: (loading: boolean) => void
}

export interface ScaleSceneHandle {
  /** `boxM` = [length (x), height (y), width (z)] of the subject box in meters. */
  setComparison: (
    boxM: readonly [number, number, number],
    ref: ScaleReference,
    subjectModelUrl?: string | null
  ) => void
  setDark: (dark: boolean) => void
  setAccent: (hex: string) => void
  resetView: () => void
  dispose: () => void
}

/** Largest object spans this many world units, so lights, shadows and grid stay fixed. */
const WORLD_TARGET = 2
const GAP = 0.34
const TINY = 0.045
const UP = new THREE.Vector3(0, 1, 0)

/* ------------------------------------------------------------------ */
/* Toon materials + recolouring                                        */
/* ------------------------------------------------------------------ */

interface ToonUserData {
  /** Original (pre-tint) colour in sRGB. */
  base: THREE.Color
  /** Outline thickness multiplier (thin for dense city geometry). */
  outlineScale?: number
}

function srgbLuminance(c: THREE.Color): number {
  const s = c.clone().convertLinearToSRGB()
  return 0.2126 * s.r + 0.7152 * s.g + 0.0722 * s.b
}

/** Recolour every toon material under `root` onto `tint`, keeping relative lightness. */
function stylize(root: THREE.Object3D, tint: string, dark: boolean) {
  const p = dark ? SCENE_PALETTE.dark : SCENE_PALETTE.light
  const tintHsl = { h: 0, s: 0, l: 0 }
  new THREE.Color(tint).getHSL(tintHsl)
  const sat = Math.min(tintHsl.s * 1.25, 0.3)
  root.traverse(obj => {
    const mesh = obj as THREE.Mesh
    if (!mesh.isMesh) return
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
    for (const m of mats) {
      const ud = m.userData as Partial<ToonUserData>
      if (!ud.base || !(m instanceof THREE.MeshToonMaterial)) continue
      const lum = Math.pow(THREE.MathUtils.clamp(srgbLuminance(ud.base), 0, 1), 0.6)
      const l = p.lightLo + (p.lightHi - p.lightLo) * lum
      const tinted = new THREE.Color().setHSL(tintHsl.h, sat, l)
      // Keep a whisper of the original hue so parts (roofs, windows) stay distinguishable.
      const hint = ud.base.clone()
      const hintHsl = { h: 0, s: 0, l: 0 }
      hint.getHSL(hintHsl)
      hint.setHSL(hintHsl.h, Math.min(hintHsl.s, 0.35), l)
      m.color.copy(tinted.lerp(hint, 0.22))
      m.userData.outlineParameters = {
        thickness: OUTLINE_THICKNESS * (ud.outlineScale ?? 1),
        color: [...p.outline],
        alpha: p.outlineAlpha,
      }
    }
  })
}

/* ------------------------------------------------------------------ */
/* Geometry helpers for procedural models                              */
/* ------------------------------------------------------------------ */

function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

type ToonFactory = (baseHex: string, outlineScale?: number) => THREE.MeshToonMaterial

function addMesh(
  parent: THREE.Object3D,
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  opts: {
    pos?: [number, number, number]
    scale?: [number, number, number]
    rot?: [number, number, number]
  } = {}
): THREE.Mesh {
  const mesh = new THREE.Mesh(geo, mat)
  mesh.castShadow = true
  mesh.receiveShadow = true
  if (opts.pos) mesh.position.set(...opts.pos)
  if (opts.scale) mesh.scale.set(...opts.scale)
  if (opts.rot) mesh.rotation.set(...opts.rot)
  parent.add(mesh)
  return mesh
}

function addTube(
  parent: THREE.Object3D,
  points: [number, number, number][],
  radius: number,
  mat: THREE.Material
) {
  const curve = new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p)))
  addMesh(parent, new THREE.TubeGeometry(curve, 24, radius, 6, false), mat)
}

/* ------------------------------------------------------------------ */
/* Procedural references (Y up, length along X, sitting on y=0)        */
/* ------------------------------------------------------------------ */

interface Built {
  group: THREE.Group
  /** Explicit local-unit size for the reference axis (defaults to the bounding box). */
  measure?: number
}

function buildVirus(toon: ToonFactory): Built {
  const g = new THREE.Group()
  const core = toon('#d8d0bd')
  const spike = toon('#8e8573')
  const knob = toon('#b8ae98')
  const r = 0.32
  const cy = 0.5
  addMesh(g, new THREE.IcosahedronGeometry(r, 2), core, { pos: [0, cy, 0] })
  const dirs = new THREE.IcosahedronGeometry(1, 1).getAttribute('position')
  const seen = new Set<string>()
  const center = new THREE.Vector3(0, cy, 0)
  for (let i = 0; i < dirs.count; i++) {
    const dir = new THREE.Vector3().fromBufferAttribute(dirs, i).normalize()
    const key = dir
      .toArray()
      .map(v => v.toFixed(2))
      .join()
    if (seen.has(key)) continue
    seen.add(key)
    const stalk = addMesh(g, new THREE.CylinderGeometry(0.012, 0.018, 0.12, 6), spike)
    stalk.quaternion.setFromUnitVectors(UP, dir)
    stalk.position.copy(dir.clone().multiplyScalar(r + 0.05)).add(center)
    addMesh(g, new THREE.SphereGeometry(0.03, 10, 8), knob, {
      pos: dir
        .clone()
        .multiplyScalar(r + 0.12)
        .add(center)
        .toArray(),
    })
  }
  return { group: g }
}

function buildBacterium(toon: ToonFactory): Built {
  const g = new THREE.Group()
  const body = toon('#c9d4cf')
  const band = toon('#7f8f8a')
  const flag = toon('#6c7a76')
  addMesh(g, new THREE.CapsuleGeometry(0.17, 0.66, 8, 20), body, {
    pos: [0, 0.18, 0],
    rot: [0, 0, Math.PI / 2],
  })
  for (const x of [-0.12, 0.12]) {
    addMesh(g, new THREE.TorusGeometry(0.172, 0.012, 6, 28), band, {
      pos: [x, 0.18, 0],
      rot: [0, Math.PI / 2, 0],
    })
  }
  // Wavy flagellum trailing behind.
  const pts: [number, number, number][] = []
  for (let i = 0; i <= 10; i++) {
    const t = i / 10
    pts.push([-0.48 - t * 0.42, 0.18 + Math.sin(t * Math.PI * 3) * 0.05, Math.cos(t * 5) * 0.03])
  }
  addTube(g, pts, 0.012, flag)
  // Body length only (the flagellum is not part of the 2 µm cell).
  return { group: g, measure: 1 }
}

function buildTardigrade(toon: ToonFactory): Built {
  const g = new THREE.Group()
  const body = toon('#d9cdbd')
  const ring = toon('#a39684')
  const leg = toon('#b9ab98')
  const claw = toon('#5d554b')
  addMesh(g, new THREE.CapsuleGeometry(0.19, 0.6, 8, 20), body, {
    pos: [0, 0.27, 0],
    rot: [0, 0, Math.PI / 2],
    scale: [1, 1, 0.92],
  })
  addMesh(g, new THREE.SphereGeometry(0.11, 14, 10), body, {
    pos: [0.46, 0.26, 0],
    scale: [1, 0.85, 0.9],
  })
  for (const x of [-0.27, -0.09, 0.09, 0.27]) {
    addMesh(g, new THREE.TorusGeometry(0.188, 0.013, 6, 24), ring, {
      pos: [x, 0.27, 0],
      rot: [0, Math.PI / 2, 0],
      scale: [0.92, 1, 1],
    })
  }
  for (const x of [-0.3, -0.1, 0.1, 0.3]) {
    for (const z of [-0.14, 0.14]) {
      addMesh(g, new THREE.CapsuleGeometry(0.045, 0.08, 4, 8), leg, { pos: [x, 0.09, z] })
      addMesh(g, new THREE.ConeGeometry(0.02, 0.05, 5), claw, {
        pos: [x + 0.03, 0.02, z],
        rot: [0, 0, -1.2],
      })
    }
  }
  addMesh(g, new THREE.SphereGeometry(0.018, 8, 6), claw, { pos: [0.55, 0.3, 0.05] })
  addMesh(g, new THREE.SphereGeometry(0.018, 8, 6), claw, { pos: [0.55, 0.3, -0.05] })
  return { group: g }
}

function buildCountry(toon: ToonFactory): Built {
  const g = new THREE.Group()
  const land = toon('#c2c8b0')
  const hill = toon('#8f977e')
  const water = toon('#9fb2bd')
  const rand = mulberry32(100)
  const shape = new THREE.Shape()
  const steps = 26
  for (let i = 0; i < steps; i++) {
    const a = (i / steps) * Math.PI * 2
    const r = 0.42 + rand() * 0.09
    const x = Math.cos(a) * r
    const y = Math.sin(a) * r * 0.78
    if (i === 0) shape.moveTo(x, y)
    else shape.lineTo(x, y)
  }
  shape.closePath()
  addMesh(g, new THREE.ExtrudeGeometry(shape, { depth: 0.014, bevelEnabled: false }), land, {
    rot: [-Math.PI / 2, 0, 0],
  })
  for (let i = 0; i < 7; i++) {
    addMesh(g, new THREE.SphereGeometry(1, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), hill, {
      pos: [(rand() - 0.5) * 0.55, 0.014, (rand() - 0.5) * 0.4],
      scale: [0.05 + rand() * 0.06, 0.012 + rand() * 0.02, 0.05 + rand() * 0.05],
    })
  }
  addTube(
    g,
    [
      [-0.4, 0.016, 0.05],
      [-0.15, 0.016, -0.04],
      [0.1, 0.016, 0.06],
      [0.42, 0.016, -0.02],
    ],
    0.008,
    water
  )
  return { group: g }
}

/* ------------------------------------------------------------------ */
/* Scene                                                               */
/* ------------------------------------------------------------------ */

interface Instance {
  group: THREE.Group
  mixer: THREE.AnimationMixer | null
  speed: number
  /** Materials created for this instance (disposed when it is swapped out). */
  materials: THREE.Material[]
  /** Geometries owned by this instance (GLB geometries are shared via the cache). */
  geometries: THREE.BufferGeometry[]
}

/** Returns null when WebGL is unavailable. */
export function createScaleScene(opts: ScaleSceneOptions): ScaleSceneHandle | null {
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
  let accent = opts.accent

  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
  renderer.setClearColor(0x000000, 0)
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFSoftShadowMap
  const effect = new OutlineEffect(renderer, { defaultThickness: OUTLINE_THICKNESS })
  const canvas = renderer.domElement
  canvas.style.display = 'block'
  canvas.style.width = '100%'
  canvas.style.height = '100%'
  canvas.style.touchAction = 'pan-y'
  canvas.style.cursor = 'grab'
  host.appendChild(canvas)

  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(28, 2, 0.01, 100)

  const hemi = new THREE.HemisphereLight()
  scene.add(hemi)
  const sun = new THREE.DirectionalLight(0xffffff, 1)
  sun.position.set(2.5, 5, 3.5)
  sun.castShadow = true
  sun.shadow.mapSize.set(1024, 1024)
  sun.shadow.camera.left = -3.2
  sun.shadow.camera.right = 3.2
  sun.shadow.camera.top = 3.2
  sun.shadow.camera.bottom = -3.2
  sun.shadow.camera.near = 0.5
  sun.shadow.camera.far = 14
  sun.shadow.bias = -0.0005
  sun.shadow.normalBias = 0.012
  sun.shadow.radius = 5
  scene.add(sun)

  const groundMat = new THREE.ShadowMaterial({ opacity: 0.15 })
  groundMat.userData.outlineParameters = noOutline
  const ground = new THREE.Mesh(new THREE.CircleGeometry(4, 48), groundMat)
  ground.rotation.x = -Math.PI / 2
  ground.receiveShadow = true
  scene.add(ground)

  let grid: THREE.GridHelper | null = null

  const gradientMap = makeGradientMap()
  const toonFor =
    (bucket: THREE.Material[]): ToonFactory =>
    (baseHex, outlineScale) => {
      const m = new THREE.MeshToonMaterial({ gradientMap })
      const ud: ToonUserData = { base: new THREE.Color(baseHex), outlineScale }
      Object.assign(m.userData, ud)
      bucket.push(m)
      return m
    }

  // Subject cube.
  const cubeMats: THREE.Material[] = []
  const cubeMat = toonFor(cubeMats)('#ffffff')
  const cubeGeo = new THREE.BoxGeometry(1, 1, 1)
  const cube = new THREE.Mesh(cubeGeo, cubeMat)
  cube.castShadow = true
  cube.receiveShadow = true
  scene.add(cube)

  const markerMat = new THREE.MeshBasicMaterial({
    transparent: true,
    opacity: 0.6,
    depthWrite: false,
  })
  markerMat.userData.outlineParameters = noOutline
  const markers = new THREE.Group()
  scene.add(markers)

  let current: Instance | null = null
  let currentRef: ScaleReference | null = null
  let currentSubject: Instance | null = null
  let currentSubjectUrl: string | null = null
  /** World-space boxes the overlay labels must stay clear of. */
  const cubeAnchor = new THREE.Box3()
  const refAnchor = new THREE.Box3()
  /** Pinned (too small to see) objects get a label beside the pin, away from the other object. */
  let cubePinned = false
  let refPinned = false

  function styleCube() {
    const hsl = { h: 0, s: 0, l: 0 }
    new THREE.Color(accent).getHSL(hsl)
    const p = dark ? SCENE_PALETTE.dark : SCENE_PALETTE.light
    cubeMat.color.setHSL(hsl.h, Math.min(hsl.s, 0.34), dark ? 0.56 : 0.68)
    cubeMat.userData.outlineParameters = {
      thickness: OUTLINE_THICKNESS,
      color: [...p.outline],
      alpha: p.outlineAlpha,
    }
    markerMat.color.copy(cubeMat.color).offsetHSL(0, 0, dark ? 0.15 : -0.25)
  }

  function applyTheme() {
    const p = dark ? SCENE_PALETTE.dark : SCENE_PALETTE.light
    groundMat.opacity = p.shadow
    hemi.color.set(p.hemiSky)
    hemi.groundColor.set(p.hemiGround)
    hemi.intensity = p.hemi
    sun.intensity = p.sun
    styleCube()
    if (current && currentRef) stylize(current.group, currentRef.tint, dark)
    if (currentSubject) stylize(currentSubject.group, accent, dark)

    if (grid) {
      scene.remove(grid)
      grid.geometry.dispose()
      ;(grid.material as THREE.Material).dispose()
    }
    grid = new THREE.GridHelper(6, 24, p.grid, p.grid)
    const gm = grid.material as THREE.LineBasicMaterial
    gm.transparent = true
    gm.opacity = p.gridOpacity
    gm.depthWrite = false
    grid.position.y = 0.0005
    scene.add(grid)
  }

  /* ---------------- GLB loading ---------------- */

  const loader = new GLTFLoader()
  loader.setMeshoptDecoder(MeshoptDecoder)
  const gltfCache = new Map<string, Promise<GLTF>>()
  function loadGltfUrl(url: string): Promise<GLTF> {
    let p = gltfCache.get(url)
    if (!p) {
      p = loader.loadAsync(url)
      gltfCache.set(url, p)
      p.catch(() => gltfCache.delete(url))
    }
    return p
  }
  function loadGltf(file: string): Promise<GLTF> {
    return loadGltfUrl(opts.modelBaseUrl + file)
  }

  async function buildSubjectInstance(url: string): Promise<Instance> {
    const mats: THREE.Material[] = []
    const gltf = await loadGltfUrl(url)
    const group = instantiate(gltf, mats)
    group.updateMatrixWorld(true)
    const box = new THREE.Box3().setFromObject(group)
    const size = box.getSize(new THREE.Vector3())
    group.userData.box = box
    group.userData.measure = Math.max(size.x, size.y, size.z) || 1
    return { group, mixer: null, speed: 0, materials: mats, geometries: [] }
  }

  /** Clone a GLB scene and swap every material for a toon material keeping its base colour. */
  function instantiate(gltf: GLTF, bucket: THREE.Material[]): THREE.Group {
    const root = cloneSkinned(gltf.scene) as THREE.Group
    const toon = toonFor(bucket)
    const memo = new Map<THREE.Material, THREE.MeshToonMaterial>()
    const swap = (m: THREE.Material) => {
      let t = memo.get(m)
      if (!t) {
        const src = m as THREE.MeshStandardMaterial
        const base = src.color ? src.color.clone().convertLinearToSRGB() : new THREE.Color(1, 1, 1)
        t = toon(`#${base.getHexString()}`)
        t.side = src.side
        memo.set(m, t)
      }
      return t
    }
    root.traverse(obj => {
      const mesh = obj as THREE.Mesh
      if (!mesh.isMesh) return
      if (mesh.geometry && !mesh.geometry.getAttribute('normal')) {
        mesh.geometry.computeVertexNormals()
      }
      mesh.castShadow = true
      mesh.receiveShadow = true
      if ((mesh as THREE.SkinnedMesh).isSkinnedMesh) mesh.frustumCulled = false
      mesh.material = Array.isArray(mesh.material) ? mesh.material.map(swap) : swap(mesh.material)
    })
    return root
  }

  /** Merge all meshes under `root` into one mesh per base colour (for dense building layouts). */
  function mergeByColour(
    root: THREE.Object3D,
    bucket: THREE.Material[],
    owned: THREE.BufferGeometry[],
    outlineScale: number
  ): THREE.Group {
    root.updateMatrixWorld(true)
    const groups = new Map<string, THREE.BufferGeometry[]>()
    root.traverse(obj => {
      const mesh = obj as THREE.Mesh
      if (!mesh.isMesh || Array.isArray(mesh.material)) return
      const key = (mesh.material.userData as ToonUserData).base.getHexString()
      let geo = new THREE.BufferGeometry()
      geo.setAttribute('position', mesh.geometry.getAttribute('position').clone())
      const normal = mesh.geometry.getAttribute('normal')
      if (normal) geo.setAttribute('normal', normal.clone())
      if (mesh.geometry.index) geo.setIndex(mesh.geometry.index.clone())
      geo = geo.index ? geo.toNonIndexed() : geo
      geo.applyMatrix4(mesh.matrixWorld)
      if (!normal) geo.computeVertexNormals()
      const list = groups.get(key) ?? []
      list.push(geo)
      groups.set(key, list)
    })
    const out = new THREE.Group()
    const toon = toonFor(bucket)
    for (const [hex, geos] of groups) {
      const merged = mergeGeometries(geos, false)
      for (const g of geos) g.dispose()
      if (!merged) continue
      owned.push(merged)
      addMesh(out, merged, toon(`#${hex}`, outlineScale))
    }
    return out
  }

  async function buildCityBlock(
    bucket: THREE.Material[],
    owned: THREE.BufferGeometry[],
    city: boolean
  ): Promise<THREE.Group> {
    const files = city
      ? ['building-large.glb', 'building-small.glb', 'building-low.glb', 'skyscraper.glb']
      : ['building-large.glb', 'building-small.glb', 'building-low.glb']
    if (city) files.push('skyscraper-slim.glb')
    const gltfs = await Promise.all(files.map(loadGltf))
    const tmpMats: THREE.Material[] = []
    const kit = gltfs.map(g => {
      const inst = instantiate(g, tmpMats)
      const box = new THREE.Box3().setFromObject(inst)
      return { inst, box, size: box.getSize(new THREE.Vector3()) }
    })
    const cell = Math.max(...kit.map(k => Math.max(k.size.x, k.size.z))) * 1.12
    const rand = mulberry32(city ? 4000 : 80)
    const layout = new THREE.Group()
    const nx = city ? 18 : 3
    const nz = city ? 9 : 3
    for (let i = 0; i < nx; i++) {
      for (let j = 0; j < nz; j++) {
        // Leave a park-shaped gap in the city grid.
        if (city && i >= 12 && i <= 15 && j >= 3 && j <= 5) continue
        let pick: number
        if (city) {
          const r = rand()
          const central = Math.abs(i - nx * 0.35) < 4
          pick = r < (central ? 0.3 : 0.08) ? 3 + Math.floor(rand() * 2) : Math.floor(rand() * 3)
        } else {
          pick = (i + j * 2) % 3
        }
        const k = kit[pick]!
        const b = k.inst.clone()
        b.rotation.y = Math.floor(rand() * 4) * (Math.PI / 2)
        const c = k.box.getCenter(new THREE.Vector3())
        b.position.set(i * cell - c.x, -k.box.min.y, j * cell - c.z)
        layout.add(b)
      }
    }
    const merged = mergeByColour(layout, bucket, owned, city ? 0.35 : 0.8)
    // Street slab under the buildings.
    const box = new THREE.Box3().setFromObject(merged)
    const size = box.getSize(new THREE.Vector3())
    const center = box.getCenter(new THREE.Vector3())
    const slabGeo = new THREE.BoxGeometry(size.x + cell * 0.3, cell * 0.04, size.z + cell * 0.3)
    owned.push(slabGeo)
    addMesh(merged, slabGeo, toonFor(bucket)('#b9b9b4', city ? 0.35 : 0.8), {
      pos: [center.x, -cell * 0.02, center.z],
    })
    for (const m of tmpMats) m.dispose()
    return merged
  }

  async function buildInstance(ref: ScaleReference): Promise<Instance> {
    const materials: THREE.Material[] = []
    const geometries: THREE.BufferGeometry[] = []
    const toon = toonFor(materials)
    let group: THREE.Group
    let measure: number | undefined
    let mixer: THREE.AnimationMixer | null = null
    let speed = 1

    if (ref.kind === 'glb' && ref.model) {
      const gltf = await loadGltf(ref.model.file)
      group = new THREE.Group()
      const inner = instantiate(gltf, materials)
      group.add(inner)
      const clip = gltf.animations.find(a => a.name === 'Idle') ?? gltf.animations[0]
      if (clip) {
        mixer = new THREE.AnimationMixer(inner)
        mixer.clipAction(clip).play()
        mixer.update(opts.reducedMotion ? clip.duration * 0.3 : 0)
        speed = ref.model.animSpeed ?? 1
      }
    } else if (ref.kind === 'cityBlock' || ref.kind === 'city') {
      group = new THREE.Group()
      group.add(await buildCityBlock(materials, geometries, ref.kind === 'city'))
    } else {
      const builders = {
        virus: buildVirus,
        bacterium: buildBacterium,
        tardigrade: buildTardigrade,
        country: buildCountry,
      } as const
      const builder = builders[ref.kind as keyof typeof builders] ?? buildVirus
      const built = builder(toon)
      group = built.group
      measure = built.measure
      group.traverse(o => {
        const g = (o as THREE.Mesh).geometry as THREE.BufferGeometry | undefined
        if (g) geometries.push(g)
      })
    }

    // Lay length-type references along X so they sit beside the cube.
    group.updateMatrixWorld(true)
    let box = new THREE.Box3().setFromObject(group, true)
    let size = box.getSize(new THREE.Vector3())
    if (ref.axis === 'length' && size.z > size.x * 1.05) {
      const pivot = new THREE.Group()
      pivot.add(group)
      group.rotation.y = Math.PI / 2
      group = pivot
      group.updateMatrixWorld(true)
      box = new THREE.Box3().setFromObject(group, true)
      size = box.getSize(new THREE.Vector3())
    }
    group.userData.box = box
    group.userData.measure = measure ?? (ref.axis === 'height' ? size.y : Math.max(size.x, size.z))
    return { group, mixer, speed, materials, geometries }
  }

  function disposeInstance(inst: Instance) {
    scene.remove(inst.group)
    inst.mixer?.stopAllAction()
    for (const m of inst.materials) m.dispose()
    for (const g of inst.geometries) g.dispose()
  }

  /* ---------------- Layout + framing ---------------- */

  const DEFAULT_YAW = -0.55
  const DEFAULT_PITCH = 0.36
  let yaw = DEFAULT_YAW
  let pitch = DEFAULT_PITCH
  let dist = 6
  let targetDist = 6
  const target = new THREE.Vector3(0, 0.5, 0)
  const targetGoal = new THREE.Vector3(0, 0.5, 0)
  let sceneW = 2
  let sceneH = 1
  let sceneD = 1

  function frameScene() {
    const vFov = THREE.MathUtils.degToRad(camera.fov)
    const hFov = 2 * Math.atan(Math.tan(vFov / 2) * camera.aspect)
    // Bounding sphere of the whole arrangement, so framing holds at any orbit angle.
    const radius = 0.5 * Math.hypot(sceneW, sceneH, sceneD)
    const halfFov = Math.min(vFov, hFov) / 2
    targetDist = (radius / Math.sin(halfFov)) * 1.1
    targetGoal.set(0, sceneH * 0.45, 0)
  }

  /** Ring + vertical pin marking an object too small to see; returns the pin top height. */
  function addMarker(x: number, z: number, height: number): number {
    const ringGeo = new THREE.RingGeometry(0.075, 0.09, 40)
    const ring = new THREE.Mesh(ringGeo, markerMat)
    ring.rotation.x = -Math.PI / 2
    ring.position.set(x, 0.002, z)
    markers.add(ring)
    const pinGeo = new THREE.CylinderGeometry(0.004, 0.004, height, 6)
    pinGeo.translate(0, height / 2, 0)
    const pin = new THREE.Mesh(pinGeo, markerMat)
    pin.position.set(x, 0, z)
    markers.add(pin)
    return height
  }

  function clearMarkers() {
    for (const m of markers.children) (m as THREE.Mesh).geometry.dispose()
    markers.clear()
  }

  /** Place the subject box alone (while a model loads) or box + reference instance. */
  function layout(
    boxM: readonly [number, number, number],
    ref: ScaleReference,
    inst: Instance | null
  ) {
    clearMarkers()
    const [bx, by, bz] = boxM.map(v => (v > 0 ? v : ref.sizeM)) as [number, number, number]
    const edge = Math.max(bx, by, bz)
    let refSize = new THREE.Vector3(ref.sizeM, ref.sizeM, ref.sizeM)
    let metersPerUnit = 1
    let box: THREE.Box3 | null = null
    if (inst) {
      box = inst.group.userData.box as THREE.Box3
      metersPerUnit = ref.sizeM / (inst.group.userData.measure as number)
      refSize = box.getSize(new THREE.Vector3()).multiplyScalar(metersPerUnit)
    }
    const refMax = Math.max(refSize.x, refSize.y, refSize.z)
    const k = WORLD_TARGET / Math.max(edge, refMax)
    const cw = bx * k
    const ch = by * k
    const cd = bz * k
    const cMax = edge * k
    const rw = refSize.x * k
    const rh = refSize.y * k
    const rd = refSize.z * k
    const total = cw + GAP + rw
    const cubeX = -total / 2 + cw / 2
    const refX = total / 2 - rw / 2
    // Align front faces so a small object is never hidden behind a deep box.
    const front = Math.max(cd, rd) / 2
    const cubeZ = front - cd / 2
    const refZ = front - rd / 2

    cube.visible = !currentSubject
    cube.scale.set(cw, ch, cd)
    cube.position.set(cubeX, ch / 2, cubeZ)
    const pinH = Math.max(0.35, Math.min(ch, rh) * 0.5)
    cubePinned = cMax < TINY
    refPinned = false
    const cubeTop = cubePinned ? addMarker(cubeX, cubeZ, pinH) : ch
    if (currentSubject) {
      const sBox = currentSubject.group.userData.box as THREE.Box3
      const sMeasure = (currentSubject.group.userData.measure as number) || 1
      const sScale = (edge * k) / sMeasure
      const sSize = sBox.getSize(new THREE.Vector3()).multiplyScalar(sScale)
      const sc = sBox.getCenter(new THREE.Vector3())
      currentSubject.group.scale.setScalar(sScale)
      currentSubject.group.position.set(
        cubeX - sc.x * sScale,
        -sBox.min.y * sScale,
        cubeZ - sc.z * sScale
      )
      const sTop = cubePinned ? cubeTop : sSize.y
      cubeAnchor.set(
        new THREE.Vector3(cubeX - sSize.x / 2, 0, cubeZ - sSize.z / 2),
        new THREE.Vector3(cubeX + sSize.x / 2, sTop, cubeZ + sSize.z / 2)
      )
    } else {
      cubeAnchor.set(
        new THREE.Vector3(cubeX - cw / 2, 0, cubeZ - cd / 2),
        new THREE.Vector3(cubeX + cw / 2, cubeTop, cubeZ + cd / 2)
      )
    }
    refAnchor.set(
      new THREE.Vector3(refX - rw / 2, 0, refZ - rd / 2),
      new THREE.Vector3(refX + rw / 2, rh, refZ + rd / 2)
    )

    if (inst && box) {
      const s = metersPerUnit * k
      inst.group.scale.setScalar(s)
      const c = box.getCenter(new THREE.Vector3())
      inst.group.position.set(refX - c.x * s, -box.min.y * s, refZ - c.z * s)
      if (Math.max(rw, rh, rd) < TINY) {
        refPinned = true
        refAnchor.max.y = addMarker(refX, refZ, pinH)
      }
    }
    sceneW = total
    sceneH = Math.max(ch, rh, 0.25)
    sceneD = Math.max(cd, rd)
    frameScene()
  }

  let requestId = 0
  async function setComparison(
    boxM: readonly [number, number, number],
    ref: ScaleReference,
    subjectModelUrl?: string | null
  ) {
    const id = ++requestId
    const wantedSubj = subjectModelUrl ?? null
    if (currentSubject && currentSubjectUrl !== wantedSubj) {
      disposeInstance(currentSubject)
      currentSubject = null
      currentSubjectUrl = null
    }
    const needRef =
      (!current || currentRef?.id !== ref.id) &&
      (ref.kind === 'glb' || ref.kind === 'cityBlock' || ref.kind === 'city')
    const needSubj = Boolean(wantedSubj && currentSubjectUrl !== wantedSubj)

    if (current && currentRef?.id !== ref.id) {
      disposeInstance(current)
      current = null
      currentRef = null
    }
    if (!needRef && !needSubj && current && currentRef?.id === ref.id) {
      layout(boxM, ref, current)
      return
    }
    layout(boxM, ref, current && currentRef?.id === ref.id ? current : null)
    if (needRef || needSubj) opts.onLoading?.(true)

    const [refRes, subjRes] = await Promise.allSettled([
      current && currentRef?.id === ref.id ? Promise.resolve(current) : buildInstance(ref),
      wantedSubj
        ? currentSubject && currentSubjectUrl === wantedSubj
          ? Promise.resolve(currentSubject)
          : buildSubjectInstance(wantedSubj)
        : Promise.resolve(null),
    ])

    if (id !== requestId || disposed) {
      if (refRes.status === 'fulfilled' && refRes.value && refRes.value !== current) {
        disposeInstance(refRes.value)
      }
      if (subjRes.status === 'fulfilled' && subjRes.value && subjRes.value !== currentSubject) {
        disposeInstance(subjRes.value)
      }
      return
    }
    opts.onLoading?.(false)

    if (refRes.status === 'rejected') {
      console.warn('[scaleScene] ref model failed:', ref.id, refRes.reason)
    }
    if (subjRes.status === 'rejected') {
      console.warn('[scaleScene] subject model failed:', wantedSubj, subjRes.reason)
    }
    if (refRes.status === 'fulfilled' && refRes.value && refRes.value !== current) {
      stylize(refRes.value.group, ref.tint, dark)
      scene.add(refRes.value.group)
      current = refRes.value
      currentRef = ref
    }
    if (subjRes.status === 'fulfilled' && subjRes.value && subjRes.value !== currentSubject) {
      stylize(subjRes.value.group, accent, dark)
      scene.add(subjRes.value.group)
      currentSubject = subjRes.value
      currentSubjectUrl = wantedSubj
    }
    layout(boxM, ref, current)
  }

  /* ---------------- Interaction ---------------- */

  let dragging = false
  let lastX = 0
  let lastY = 0
  let lastInteraction = 0
  function onPointerDown(e: PointerEvent) {
    dragging = true
    lastX = e.clientX
    lastY = e.clientY
    lastInteraction = performance.now()
    canvas.setPointerCapture(e.pointerId)
    canvas.style.cursor = 'grabbing'
  }
  function onPointerMove(e: PointerEvent) {
    if (!dragging) return
    yaw -= (e.clientX - lastX) * 0.008
    if (e.pointerType !== 'touch') pitch += (e.clientY - lastY) * 0.006
    pitch = THREE.MathUtils.clamp(pitch, 0.04, 1.2)
    lastX = e.clientX
    lastY = e.clientY
    lastInteraction = performance.now()
  }
  function onPointerUp(e: PointerEvent) {
    dragging = false
    lastInteraction = performance.now()
    if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId)
    canvas.style.cursor = 'grab'
  }
  function resetView() {
    yaw = DEFAULT_YAW
    pitch = DEFAULT_PITCH
    lastInteraction = performance.now()
  }
  canvas.addEventListener('pointerdown', onPointerDown)
  canvas.addEventListener('pointermove', onPointerMove)
  canvas.addEventListener('pointerup', onPointerUp)
  canvas.addEventListener('pointercancel', onPointerUp)
  canvas.addEventListener('dblclick', resetView)

  let contextLost = false
  function onContextLost(e: Event) {
    e.preventDefault()
    contextLost = true
  }
  function onContextRestored() {
    contextLost = false
    start()
  }
  canvas.addEventListener('webglcontextlost', onContextLost)
  canvas.addEventListener('webglcontextrestored', onContextRestored)

  /* ---------------- Sizing + loop ---------------- */

  let width = 0
  let height = 0
  function resize() {
    const w = Math.max(1, host.clientWidth)
    const h = Math.max(1, host.clientHeight)
    if (w === width && h === height) return
    width = w
    height = h
    renderer.setSize(w, h, false)
    camera.aspect = w / h
    camera.updateProjectionMatrix()
    frameScene()
    dist = targetDist
  }
  const ro = new ResizeObserver(resize)
  ro.observe(host)

  let visible = true
  const io = new IntersectionObserver(entries => {
    visible = entries.some(e => e.isIntersecting)
    if (visible) start()
  })
  io.observe(host)

  const projected = new THREE.Vector3()
  interface ScreenRect {
    top: number
    bottom: number
    minX: number
    maxX: number
  }
  /** Screen-space bounds of a world box (all 8 corners). */
  function projectBox(box: THREE.Box3): ScreenRect {
    const r = { top: Infinity, bottom: -Infinity, minX: Infinity, maxX: -Infinity }
    for (let i = 0; i < 8; i++) {
      projected
        .set(
          i & 1 ? box.max.x : box.min.x,
          i & 2 ? box.max.y : box.min.y,
          i & 4 ? box.max.z : box.min.z
        )
        .project(camera)
      const sx = (projected.x * 0.5 + 0.5) * width
      const sy = (-projected.y * 0.5 + 0.5) * height
      r.top = Math.min(r.top, sy)
      r.bottom = Math.max(r.bottom, sy)
      r.minX = Math.min(r.minX, sx)
      r.maxX = Math.max(r.maxX, sx)
    }
    return r
  }

  function overlaps(a: ScreenRect, b: ScreenRect) {
    return a.minX < b.maxX && a.maxX > b.minX && a.top < b.bottom && a.bottom > b.top
  }

  /**
   * Put a label just above `target`'s projected silhouette. `align` places it beside a pin;
   * if it would cover `avoid` (the other object), it moves right of that object instead.
   */
  function placeLabel(
    el: HTMLElement | null | undefined,
    target: ScreenRect,
    align: 'center' | 'right' | 'left',
    avoid?: ScreenRect
  ) {
    if (!el) return
    const w = el.offsetWidth
    const h = el.offsetHeight
    const y = Math.max(h + 2, target.top - 4)
    let left =
      align === 'right'
        ? target.maxX + 2
        : align === 'left'
          ? target.minX - 2 - w
          : (target.minX + target.maxX) / 2 - w / 2
    if (avoid) {
      const rect = { top: y - h, bottom: y, minX: left, maxX: left + w }
      if (overlaps(rect, avoid)) left = Math.max(left, avoid.maxX + 4)
    }
    left = THREE.MathUtils.clamp(left, 4, Math.max(4, width - w - 4))
    el.style.transform = `translate(${left.toFixed(1)}px, ${(y - h).toFixed(1)}px)`
    el.style.opacity = '1'
  }

  let disposed = false
  let raf = 0
  let lastT = performance.now()
  function tick(t: number) {
    raf = 0
    if (disposed || !visible || document.hidden || contextLost) return
    const dt = Math.min(0.05, (t - lastT) / 1000)
    lastT = t
    if (!opts.reducedMotion && !dragging && t - lastInteraction > 2500) yaw += dt * 0.03
    if (!opts.reducedMotion && current?.mixer) current.mixer.update(dt * current.speed)
    dist += (targetDist - dist) * Math.min(1, dt * 6)
    target.lerp(targetGoal, Math.min(1, dt * 6))
    camera.position.set(
      target.x + dist * Math.cos(pitch) * Math.sin(yaw),
      target.y + dist * Math.sin(pitch),
      target.z + dist * Math.cos(pitch) * Math.cos(yaw)
    )
    camera.lookAt(target)
    effect.render(scene, camera)
    const cubeRect = projectBox(cubeAnchor)
    placeLabel(opts.cubeLabel, cubeRect, cubePinned ? 'left' : 'center')
    if (current) {
      placeLabel(
        opts.refLabel,
        projectBox(refAnchor),
        refPinned ? 'right' : 'center',
        cubePinned ? undefined : cubeRect
      )
    }
    raf = requestAnimationFrame(tick)
  }
  function start() {
    if (!raf && !disposed) {
      lastT = performance.now()
      raf = requestAnimationFrame(tick)
    }
  }
  function onVisibility() {
    if (!document.hidden) start()
  }
  document.addEventListener('visibilitychange', onVisibility)

  applyTheme()
  resize()
  start()

  return {
    setComparison(boxM, ref, subjectModelUrl) {
      void setComparison(boxM, ref, subjectModelUrl)
      start()
    },
    setDark(next) {
      if (next === dark) return
      dark = next
      applyTheme()
    },
    setAccent(hex) {
      accent = hex
      styleCube()
      if (currentSubject) stylize(currentSubject.group, accent, dark)
    },
    resetView,
    dispose() {
      disposed = true
      requestId++
      if (raf) cancelAnimationFrame(raf)
      raf = 0
      ro.disconnect()
      io.disconnect()
      document.removeEventListener('visibilitychange', onVisibility)
      canvas.removeEventListener('pointerdown', onPointerDown)
      canvas.removeEventListener('pointermove', onPointerMove)
      canvas.removeEventListener('pointerup', onPointerUp)
      canvas.removeEventListener('pointercancel', onPointerUp)
      canvas.removeEventListener('dblclick', resetView)
      canvas.removeEventListener('webglcontextlost', onContextLost)
      canvas.removeEventListener('webglcontextrestored', onContextRestored)
      if (current) disposeInstance(current)
      current = null
      if (currentSubject) disposeInstance(currentSubject)
      currentSubject = null
      clearMarkers()
      // Shared GLB geometries live in the cache.
      for (const p of gltfCache.values()) {
        p.then(g =>
          g.scene.traverse(o => {
            const mesh = o as THREE.Mesh
            if (!mesh.isMesh) return
            mesh.geometry.dispose()
            const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
            for (const m of mats) m.dispose()
          })
        ).catch(() => {})
      }
      gltfCache.clear()
      cubeGeo.dispose()
      ground.geometry.dispose()
      for (const m of [...cubeMats, markerMat, groundMat]) m.dispose()
      if (grid) {
        grid.geometry.dispose()
        ;(grid.material as THREE.Material).dispose()
      }
      gradientMap.dispose()
      sun.shadow.map?.dispose()
      renderer.renderLists.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
      canvas.remove()
    },
  }
}
