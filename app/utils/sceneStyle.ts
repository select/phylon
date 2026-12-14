/**
 * Shared visual constants for client-only Three.js toon scenes (`scaleScene` and `habitatGlobeScene`).
 */
import * as THREE from 'three'

export const SCENE_PALETTE = {
  light: {
    grid: '#d6d1ca',
    gridOpacity: 0.75,
    shadow: 0.13,
    outline: [0.22, 0.2, 0.18] as [number, number, number],
    outlineAlpha: 1,
    hemiSky: '#ffffff',
    hemiGround: '#d9d3ca',
    hemi: 1.5,
    sun: 1.9,
    lightLo: 0.32,
    lightHi: 0.76,
  },
  dark: {
    grid: '#383533',
    gridOpacity: 0.7,
    shadow: 0.32,
    outline: [0.78, 0.76, 0.72] as [number, number, number],
    outlineAlpha: 0.55,
    hemiSky: '#e7e5e4',
    hemiGround: '#2a2725',
    hemi: 1.2,
    sun: 1.6,
    lightLo: 0.3,
    lightHi: 0.66,
  },
} as const

export const OUTLINE_THICKNESS = 0.0042

export const noOutline = { visible: false }

export function makeGradientMap(): THREE.DataTexture {
  const tones = new Uint8Array([70, 140, 205, 255])
  const tex = new THREE.DataTexture(tones, tones.length, 1, THREE.RedFormat)
  tex.minFilter = THREE.NearestFilter
  tex.magFilter = THREE.NearestFilter
  tex.generateMipmaps = false
  tex.needsUpdate = true
  return tex
}
