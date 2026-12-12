import type { GeoSpanSelection } from '#shared/types/genomes'

export interface GeoSpan {
  label: string
  shortLabel: string
  startMya: number
  endMya: number
  color: string
  darkText?: boolean
}

export const GEO_EONS: GeoSpan[] = [
  { label: 'Hadean', shortLabel: 'Ha', startMya: 4200, endMya: 4000, color: '#ae027e' },
  { label: 'Archean', shortLabel: 'Archean', startMya: 4000, endMya: 2500, color: '#f0047f' },
  {
    label: 'Proterozoic',
    shortLabel: 'Proterozoic',
    startMya: 2500,
    endMya: 538.8,
    color: '#f73563',
  },
  {
    label: 'Phanerozoic',
    shortLabel: 'Pz–Cz',
    startMya: 538.8,
    endMya: 0,
    color: '#9ad9dd',
    darkText: true,
  },
]

export const GEO_ERAS: GeoSpan[] = [
  { label: 'Hadean', shortLabel: 'Ha', startMya: 4200, endMya: 4000, color: '#ae027e' },
  { label: 'Archean', shortLabel: 'Archean', startMya: 4000, endMya: 2500, color: '#f0047f' },
  {
    label: 'Paleoproterozoic',
    shortLabel: 'PPz',
    startMya: 2500,
    endMya: 1600,
    color: '#f74370',
  },
  {
    label: 'Mesoproterozoic',
    shortLabel: 'MPz',
    startMya: 1600,
    endMya: 1000,
    color: '#fdb462',
    darkText: true,
  },
  {
    label: 'Neoproterozoic',
    shortLabel: 'NPz',
    startMya: 1000,
    endMya: 538.8,
    color: '#feb342',
    darkText: true,
  },
  {
    label: 'Paleozoic',
    shortLabel: 'Pal',
    startMya: 538.8,
    endMya: 251.9,
    color: '#99c08d',
    darkText: true,
  },
  {
    label: 'Mesozoic',
    shortLabel: 'Mz',
    startMya: 251.9,
    endMya: 66,
    color: '#67c5ca',
    darkText: true,
  },
  {
    label: 'Cenozoic',
    shortLabel: 'Cz',
    startMya: 66,
    endMya: 0,
    color: '#f2f91d',
    darkText: true,
  },
]

export const GEO_PERIODS: GeoSpan[] = [
  { label: 'Hadean', shortLabel: 'Ha', startMya: 4200, endMya: 4000, color: '#ae027e' },
  { label: 'Archean', shortLabel: 'Ar', startMya: 4000, endMya: 2500, color: '#f0047f' },
  { label: 'Paleoproterozoic', shortLabel: 'PPz', startMya: 2500, endMya: 1600, color: '#f74370' },
  {
    label: 'Mesoproterozoic',
    shortLabel: 'MPz',
    startMya: 1600,
    endMya: 1000,
    color: '#fdb462',
    darkText: true,
  },
  {
    label: 'Tonian',
    shortLabel: 'To',
    startMya: 1000,
    endMya: 720,
    color: '#fecc5c',
    darkText: true,
  },
  {
    label: 'Cryogenian',
    shortLabel: 'Cry',
    startMya: 720,
    endMya: 635,
    color: '#fed468',
    darkText: true,
  },
  {
    label: 'Ediacaran',
    shortLabel: 'Edi',
    startMya: 635,
    endMya: 538.8,
    color: '#fed96a',
    darkText: true,
  },
  { label: 'Cambrian', shortLabel: 'C', startMya: 538.8, endMya: 485.4, color: '#7fa056' },
  { label: 'Ordovician', shortLabel: 'O', startMya: 485.4, endMya: 443.8, color: '#009270' },
  {
    label: 'Silurian',
    shortLabel: 'S',
    startMya: 443.8,
    endMya: 419.2,
    color: '#b3e1b6',
    darkText: true,
  },
  { label: 'Devonian', shortLabel: 'D', startMya: 419.2, endMya: 358.9, color: '#cb8c37' },
  {
    label: 'Carboniferous',
    shortLabel: 'Car',
    startMya: 358.9,
    endMya: 298.9,
    color: '#67a599',
  },
  { label: 'Permian', shortLabel: 'P', startMya: 298.9, endMya: 251.9, color: '#f04028' },
  { label: 'Triassic', shortLabel: 'Tr', startMya: 251.9, endMya: 201.4, color: '#812b92' },
  { label: 'Jurassic', shortLabel: 'J', startMya: 201.4, endMya: 145, color: '#34b2c9' },
  {
    label: 'Cretaceous',
    shortLabel: 'K',
    startMya: 145,
    endMya: 66,
    color: '#7fc64e',
    darkText: true,
  },
  {
    label: 'Paleogene',
    shortLabel: 'Pg',
    startMya: 66,
    endMya: 23.03,
    color: '#fd9a52',
    darkText: true,
  },
  {
    label: 'Neogene',
    shortLabel: 'Ng',
    startMya: 23.03,
    endMya: 2.58,
    color: '#ffe619',
    darkText: true,
  },
  {
    label: 'Quaternary',
    shortLabel: 'Q',
    startMya: 2.58,
    endMya: 0,
    color: '#f9f97f',
    darkText: true,
  },
]

export function findGeoSpanSelection(
  kind: 'Period' | 'Era' | 'Eon',
  label: string
): GeoSpanSelection | null {
  const list = kind === 'Eon' ? GEO_EONS : kind === 'Period' ? GEO_PERIODS : GEO_ERAS
  const match = list.find(item => item.label.toLowerCase() === label.toLowerCase())
  if (!match) return null
  return {
    label: match.label,
    kind,
    startMya: match.startMya,
    endMya: match.endMya,
    color: match.color,
    wikipediaTitle: match.label,
  }
}
