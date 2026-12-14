/**
 * Reference ladders for the 3D scale comparison (cube next to a familiar object).
 * Pure data, no Three.js: the procedural geometry lives in `~/utils/scaleScene.ts`,
 * which is only loaded on the client.
 */

/** How a reference is built: procedural geometry, a composite of building models, or a single GLB. */
export type ScaleModelKind =
  | 'virus'
  | 'bacterium'
  | 'tardigrade'
  | 'country'
  | 'cityBlock'
  | 'city'
  | 'glb'

/** Which axis the reference size describes; the model is scaled so that axis equals `sizeM`. */
export type ScaleAxis = 'height' | 'length'

export interface ScaleModelCredit {
  title: string
  author: string
  licence: 'CC0 1.0' | 'CC-BY 3.0'
  url: string
}

export interface ScaleModelFile {
  /** File name in `public/models/scale/`. */
  file: string
  /** Playback speed of the embedded "Idle" clip, if any. */
  animSpeed?: number
  credit: ScaleModelCredit
}

export interface ScaleReference {
  id: string
  name: string
  kind: ScaleModelKind
  /** Characteristic dimension in meters. */
  sizeM: number
  axis: ScaleAxis
  /** Muted hue the model is recoloured with (lightness comes from the original materials). */
  tint: string
  model?: ScaleModelFile
}

const CC_BY = 'https://creativecommons.org/licenses/by/3.0/'
const CC0 = 'https://creativecommons.org/publicdomain/zero/1.0/'

export function licenceUrl(licence: ScaleModelCredit['licence']): string {
  return licence === 'CC0 1.0' ? CC0 : CC_BY
}

function credit(
  title: string,
  author: string,
  licence: ScaleModelCredit['licence'],
  id: string
): ScaleModelCredit {
  return { title, author, licence, url: `https://poly.pizza/m/${id}` }
}

const HUMAN_MODEL: ScaleModelFile = {
  file: 'human.glb',
  animSpeed: 0.8,
  credit: credit('Man', 'Quaternius', 'CC0 1.0', 'HMnuH5geEG'),
}

/** Building-kit models used by the composite city block / city references. */
export const SCALE_BUILDING_CREDIT: ScaleModelCredit = credit(
  'City Kit buildings',
  'Kenney',
  'CC0 1.0',
  'yKo7F36Qk2'
)

/** Organism size ladder: 100 nm to 85 m. */
export const SIZE_SCALE_REFERENCES: readonly ScaleReference[] = [
  { id: 'virus', name: 'Virus', kind: 'virus', sizeM: 1e-7, axis: 'length', tint: '#9ea48c' },
  {
    id: 'bacterium',
    name: 'Bacterium',
    kind: 'bacterium',
    sizeM: 2e-6,
    axis: 'length',
    tint: '#93a7a2',
  },
  {
    id: 'tardigrade',
    name: 'Tardigrade',
    kind: 'tardigrade',
    sizeM: 5e-4,
    axis: 'length',
    tint: '#b2a595',
  },
  {
    id: 'ant',
    name: 'Ant',
    kind: 'glb',
    sizeM: 5e-3,
    axis: 'length',
    tint: '#8d7b6c',
    model: { file: 'ant.glb', credit: credit('Ant', 'Poly by Google', 'CC-BY 3.0', '2YvCk4p0xdH') },
  },
  {
    id: 'rat',
    name: 'Rat',
    kind: 'glb',
    sizeM: 0.3,
    axis: 'length',
    tint: '#9a928b',
    model: {
      file: 'rat.glb',
      animSpeed: 0.7,
      credit: credit('Rat', 'Quaternius', 'CC0 1.0', 'iltq5bVNaV'),
    },
  },
  {
    id: 'human',
    name: 'Human',
    kind: 'glb',
    sizeM: 1.7,
    axis: 'height',
    tint: '#b09c8b',
    model: HUMAN_MODEL,
  },
  {
    id: 'elephant',
    name: 'Elephant',
    kind: 'glb',
    sizeM: 6.5,
    axis: 'length',
    tint: '#9b9893',
    model: {
      file: 'elephant.glb',
      credit: credit('Elephant', 'Poly by Google', 'CC-BY 3.0', 'cx0-TiCjDOx'),
    },
  },
  {
    id: 'whale',
    name: 'Blue whale',
    kind: 'glb',
    sizeM: 25,
    axis: 'length',
    tint: '#7f95a6',
    model: {
      file: 'whale.glb',
      animSpeed: 0.35,
      credit: credit('Whale', 'Quaternius', 'CC0 1.0', 'JGFwp6xWgk'),
    },
  },
  {
    id: 'sequoia',
    name: 'Giant sequoia',
    kind: 'glb',
    sizeM: 85,
    axis: 'height',
    tint: '#8e9c82',
    model: { file: 'sequoia.glb', credit: credit('Tree Large', 'Kenney', 'CC0 1.0', 'ORCbG8dslS') },
  },
]

/** Earth biomass ladder: a person to a small country. */
export const BIOMASS_SCALE_REFERENCES: readonly ScaleReference[] = [
  {
    id: 'person',
    name: 'Person',
    kind: 'glb',
    sizeM: 1.7,
    axis: 'height',
    tint: '#b09c8b',
    model: HUMAN_MODEL,
  },
  {
    id: 'car',
    name: 'Car',
    kind: 'glb',
    sizeM: 4.5,
    axis: 'length',
    tint: '#8e99a5',
    model: { file: 'car.glb', credit: credit('Car', 'Quaternius', 'CC0 1.0', 'Cz6yDaUcM9') },
  },
  {
    id: 'house',
    name: 'House',
    kind: 'glb',
    sizeM: 10,
    axis: 'height',
    tint: '#b5a291',
    model: { file: 'house.glb', credit: credit('House', 'Kenney', 'CC0 1.0', '7VSVwAg2T3') },
  },
  {
    id: 'block',
    name: 'City block',
    kind: 'cityBlock',
    sizeM: 80,
    axis: 'length',
    tint: '#a7a198',
  },
  {
    id: 'skyscraper',
    name: 'Skyscraper',
    kind: 'glb',
    sizeM: 330,
    axis: 'height',
    tint: '#98a1aa',
    model: {
      file: 'skyscraper.glb',
      credit: credit('Skyscraper', 'Kenney', 'CC0 1.0', 'obYD8hWLTZ'),
    },
  },
  {
    id: 'city',
    name: 'Midtown Manhattan',
    kind: 'city',
    sizeM: 4000,
    axis: 'length',
    tint: '#9fa1a3',
  },
  {
    id: 'everest',
    name: 'Mount Everest',
    kind: 'glb',
    sizeM: 8849,
    axis: 'height',
    tint: '#a3a099',
    model: {
      file: 'mountain.glb',
      credit: credit('Mountain', 'Quaternius', 'CC0 1.0', 'XY4ej3Zg3I'),
    },
  },
  {
    id: 'country',
    name: 'Small country',
    kind: 'country',
    sizeM: 100_000,
    axis: 'length',
    tint: '#a0a991',
  },
]

/** Credit to show for a reference (single model or the composite building kit). */
export function referenceCredit(ref: ScaleReference): ScaleModelCredit | null {
  if (ref.model) return ref.model.credit
  if (ref.kind === 'cityBlock' || ref.kind === 'city') return SCALE_BUILDING_CREDIT
  return null
}

/** Index of the reference whose size is closest to `edgeM` on a log scale. */
export function closestReferenceIndex(refs: readonly ScaleReference[], edgeM: number): number {
  if (!refs.length || !(edgeM > 0)) return 0
  const target = Math.log10(edgeM)
  let best = 0
  let bestDist = Infinity
  refs.forEach((r, i) => {
    const d = Math.abs(Math.log10(r.sizeM) - target)
    if (d < bestDist) {
      bestDist = d
      best = i
    }
  })
  return best
}

/** Length formatter covering nm to km (the shared formatter stops at meters). */
export function formatScaleLength(meters: number): string {
  if (!Number.isFinite(meters) || meters <= 0) return '—'
  const fmt = (v: number) =>
    v >= 100
      ? Math.round(v).toLocaleString('en-US')
      : v >= 10
        ? v.toFixed(1).replace(/\.0$/, '')
        : v.toFixed(2).replace(/\.?0+$/, '')
  if (meters >= 1000) return `${fmt(meters / 1000)} km`
  if (meters >= 1) return `${fmt(meters)} m`
  if (meters >= 1e-2) return `${fmt(meters * 100)} cm`
  if (meters >= 1e-3) return `${fmt(meters * 1e3)} mm`
  if (meters >= 1e-6) return `${fmt(meters * 1e6)} µm`
  return `${fmt(meters * 1e9)} nm`
}

/** Human-readable ratio, e.g. "4.5×" or "1/12". */
export function formatScaleRatio(ratio: number): string {
  if (!Number.isFinite(ratio) || ratio <= 0) return '—'
  const fmt = (v: number) =>
    v >= 1e6
      ? v.toExponential(1).replace('e+', 'e')
      : v >= 100
        ? Math.round(v).toLocaleString('en-US')
        : v >= 10
          ? v.toFixed(0)
          : v.toFixed(1).replace(/\.0$/, '')
  return ratio >= 1 ? `${fmt(ratio)}×` : `1/${fmt(1 / ratio)}`
}

/** Biomass conversion: carbon is ~50% of dry biomass; cubes are packed at water density. */
export const DRY_MASS_PER_CARBON = 2
const TONNES_PER_GT = 1e9
const DENSITY_T_PER_M3 = 1

export type BiomassCubeBasis = 'carbon' | 'dry'

export function biomassCubeEdgeM(gtC: number, basis: BiomassCubeBasis): number {
  if (!(gtC > 0)) return 0
  const tonnes = gtC * TONNES_PER_GT * (basis === 'dry' ? DRY_MASS_PER_CARBON : 1)
  return Math.cbrt(tonnes / DENSITY_T_PER_M3)
}
