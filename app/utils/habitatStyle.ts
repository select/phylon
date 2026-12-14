/**
 * Colour tokens for the Habitat 2D map and 3D globe renderers.
 * Keep in sync with `--habitat-*` CSS variables in `uno.config.ts`.
 */
export const HABITAT_PALETTE = {
  light: {
    ocean: '#f1efeb',
    land: '#dcd6cd',
    coast: '#aaa39a',
    graticule: 'rgba(214, 209, 202, 0.75)',
    graticuleMajor: 'rgba(201, 195, 186, 0.9)',
    ink: '#383330',
    inkHex: '#383330',
    inkAlpha: 1,
    atmosphere: 'rgba(214, 209, 202, 0.35)',
    atmosphereHex: '#d6d1ca',
    atmosphereAlpha: 0.35,
    habitatFill: 'rgba(224, 62, 62, 0.30)',
    habitatFillWeak: 'rgba(224, 62, 62, 0.14)',
    habitatFillHover: 'rgba(224, 62, 62, 0.48)',
    habitatStroke: '#c4302b',
    habitatHalo: 'rgba(224, 62, 62, 0.16)',
    habitatPoint: '#b42822',
    habitatPointRing: 'rgba(255, 255, 255, 0.9)',
    habitatEmissive: '#e03e3e',
    habitatEmissiveIntensity: 0.3,
    extinctFill: 'rgba(56, 51, 48, 0.12)',
    extinctStroke: 'rgba(56, 51, 48, 0.6)',
  },
  dark: {
    ocean: '#1f1e1d',
    land: '#3a3734',
    coast: '#5d5751',
    graticule: 'rgba(56, 53, 51, 0.7)',
    graticuleMajor: 'rgba(69, 65, 62, 0.9)',
    ink: 'rgba(199, 194, 184, 0.55)',
    inkHex: '#c7c2b8',
    inkAlpha: 0.55,
    atmosphere: 'rgba(143, 163, 184, 0.10)',
    atmosphereHex: '#8fa3b8',
    atmosphereAlpha: 0.1,
    habitatFill: 'rgba(255, 92, 77, 0.34)',
    habitatFillWeak: 'rgba(255, 92, 77, 0.16)',
    habitatFillHover: 'rgba(255, 92, 77, 0.52)',
    habitatStroke: '#ff7b6e',
    habitatHalo: 'rgba(255, 92, 77, 0.20)',
    habitatPoint: '#ff8a7e',
    habitatPointRing: 'rgba(25, 25, 25, 0.9)',
    habitatEmissive: '#ff5c4d',
    habitatEmissiveIntensity: 0.38,
    extinctFill: 'rgba(199, 194, 184, 0.12)',
    extinctStroke: 'rgba(199, 194, 184, 0.6)',
  },
} as const

export type HabitatPalette = (typeof HABITAT_PALETTE)['light'] | (typeof HABITAT_PALETTE)['dark']

export function getHabitatPalette(dark: boolean): HabitatPalette {
  return dark ? HABITAT_PALETTE.dark : HABITAT_PALETTE.light
}
