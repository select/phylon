// @unocss-include
import type { Domain } from '#shared/types/genomes'

const numberFormat = new Intl.NumberFormat('en-US')

export function formatNumber(value: number | null | undefined): string {
  return value == null ? '—' : numberFormat.format(value)
}

export function formatPercent(part: number, total: number): string {
  if (!total) return '0%'
  const pct = (part / total) * 100
  return `${pct < 1 ? pct.toFixed(1) : Math.round(pct)}%`
}

export function formatGenomeSize(bp: number | null | undefined): string {
  if (bp == null) return '—'
  if (bp >= 1e9) return `${(bp / 1e9).toFixed(2)} Gb`
  if (bp >= 1e6) return `${(bp / 1e6).toFixed(2)} Mb`
  if (bp >= 1e3) return `${(bp / 1e3).toFixed(1)} kb`
  return `${bp} bp`
}

function formatScaledValue(val: number): string {
  if (val >= 100) return numberFormat.format(Math.round(val))
  if (val >= 10) return val.toFixed(1).replace(/\.0$/, '')
  return val.toFixed(2).replace(/\.?0+$/, '')
}

export function formatPhysicalLength(meters: number | null | undefined): string {
  if (meters == null || !Number.isFinite(meters) || meters <= 0) return '—'
  if (meters >= 1) return `${formatScaledValue(meters)} m`
  if (meters >= 1e-2) return `${formatScaledValue(meters * 1e2)} cm`
  if (meters >= 1e-3) return `${formatScaledValue(meters * 1e3)} mm`
  if (meters >= 1e-6) return `${formatScaledValue(meters * 1e6)} µm`
  return `${formatScaledValue(meters * 1e9)} nm`
}

export function formatPhysicalMass(grams: number | null | undefined): string {
  if (grams == null || !Number.isFinite(grams) || grams <= 0) return '—'
  if (grams >= 1e6) return `${formatScaledValue(grams / 1e6)} t`
  if (grams >= 1e3) return `${formatScaledValue(grams / 1e3)} kg`
  if (grams >= 1) return `${formatScaledValue(grams)} g`
  if (grams >= 1e-3) return `${formatScaledValue(grams * 1e3)} mg`
  if (grams >= 1e-6) return `${formatScaledValue(grams * 1e6)} µg`
  if (grams >= 1e-9) return `${formatScaledValue(grams * 1e9)} ng`
  if (grams >= 1e-12) return `${formatScaledValue(grams * 1e12)} pg`
  return `${formatScaledValue(grams * 1e15)} fg`
}

export function formatPhysicalVolume(m3: number | null | undefined): string {
  if (m3 == null || !Number.isFinite(m3) || m3 <= 0) return '—'
  if (m3 >= 1) return `${formatScaledValue(m3)} m³`
  if (m3 >= 1e-3) return `${formatScaledValue(m3 * 1e3)} L`
  if (m3 >= 1e-6) return `${formatScaledValue(m3 * 1e6)} cm³`
  if (m3 >= 1e-9) return `${formatScaledValue(m3 * 1e9)} mm³`
  if (m3 >= 1e-18) return `${formatScaledValue(m3 * 1e18)} µm³`
  return `${formatScaledValue(m3 * 1e27)} nm³`
}

export function formatEvolutionaryTime(mya: number | null | undefined): string {
  if (mya == null) return '—'
  if (mya >= 1000) return `${(mya / 1000).toFixed(2)} Ga`
  if (mya >= 1) return `${mya >= 100 ? Math.round(mya) : mya.toFixed(1)} Ma`
  const years = Math.round(mya * 1_000_000)
  return `${numberFormat.format(years)} yr`
}

export function formatYearsExact(mya: number | null | undefined): string {
  if (mya == null) return '—'
  const years = Math.round(mya * 1_000_000)
  return `${numberFormat.format(years)} years`
}

export function formatHumanYears(mya: number | null | undefined): string {
  if (mya == null) return '—'
  if (mya >= 1000) {
    const b = mya / 1000
    return `${b >= 10 ? b.toFixed(1) : b.toFixed(2)} billion years`
  }
  if (mya >= 1) {
    const m = mya >= 100 ? Math.round(mya) : Number(mya.toFixed(1))
    return `${numberFormat.format(m)} million years`
  }
  const years = Math.round(mya * 1_000_000)
  return `${numberFormat.format(years)} years`
}

export function formatHumanYearsAgo(mya: number | null | undefined): string {
  if (mya == null) return '—'
  if (mya <= 0.0001) return 'Present'
  return `${formatHumanYears(mya)} ago`
}

export const TAXON_ICON_BY_TAXID: Record<number, string> = {
  1: 'i-mdi-earth',
  131567: 'i-mdi-circle-double', // Cellular organisms
  2: 'i-mdi-bacteria-outline',
  2759: 'i-mdi-leaf',
  2157: 'i-mdi-fire',
  10239: 'i-mdi-virus-outline',
  // Major Eukaryota clades & path to Homo sapiens
  33154: 'i-mdi-paw', // Opisthokonta (Animals & Fungi)
  2698737: 'i-mdi-dna', // Sar
  2763: 'i-mdi-sprout', // Rhodophyta (Red algae)
  4751: 'i-mdi-mushroom-outline', // Fungi
  5204: 'i-mdi-mushroom', // Basidiomycota
  33090: 'i-mdi-sprout-outline', // Viridiplantae (Plants)
  3702: 'i-mdi-flower-outline', // Arabidopsis thaliana
  33208: 'i-mdi-paw', // Metazoa (Animals)
  6072: 'i-mdi-jellyfish-outline', // Eumetazoa
  33213: 'i-mdi-eye-outline', // Bilateria
  33511: 'i-mdi-dna', // Deuterostomia
  7711: 'i-mdi-bone', // Chordata
  89593: 'i-mdi-skull-outline', // Craniata
  7742: 'i-mdi-bone', // Vertebrata
  32523: 'i-mdi-foot-print', // Tetrapoda
  32524: 'i-mdi-egg-outline', // Amniota
  40674: 'i-mdi-paw', // Mammalia
  9347: 'i-mdi-heart-outline', // Eutheria
  8782: 'i-mdi-bird', // Aves (Birds)
  186623: 'i-mdi-fish', // Actinopteri (Fish)
  6656: 'i-mdi-bug-outline', // Arthropoda
  50557: 'i-mdi-bug', // Insecta
  8504: 'i-mdi-snake', // Lepidosauria (Reptiles)
  9443: 'i-mdi-human-greeting-variant', // Primates
  9604: 'i-mdi-account-group', // Hominidae
  9605: 'i-mdi-human', // Homo
  9606: 'i-mdi-account', // Homo sapiens
  10090: 'i-mdi-rodent', // Mus musculus
  7227: 'i-mdi-bug', // Drosophila melanogaster
  4530: 'i-mdi-barley', // Oryza sativa
  4577: 'i-mdi-corn', // Zea mays
  252671: 'i-mdi-jellyfish', // Clytia hemisphaerica
}

export interface DomainMeta {
  emoji: string
  label: string
  description: string
  /** Notion tag colour classes (light + dark). */
  chip: string
  bar: string
}

export const DOMAIN_META: Record<Domain, DomainMeta> = {
  Bacteria: {
    emoji: 'i-mdi-bacteria-outline',
    label: 'Bacteria',
    description: 'Prokaryotic microbes',
    chip: 'bg-[#dbeddb] text-[#1c3829] dark:bg-[#2b593f] dark:text-[#e8f2ec]',
    bar: 'bg-[#6c9b7d]',
  },
  Eukaryota: {
    emoji: 'i-mdi-leaf',
    label: 'Eukaryota',
    description: 'Plants, animals, fungi & protists',
    chip: 'bg-[#e8deee] text-[#412454] dark:bg-[#492f64] dark:text-[#f0e9f5]',
    bar: 'bg-[#9a6dd7]',
  },
  Archaea: {
    emoji: 'i-mdi-fire',
    label: 'Archaea',
    description: 'Extremophile prokaryotes',
    chip: 'bg-[#fadec9] text-[#49290e] dark:bg-[#854c1d] dark:text-[#f8ebe0]',
    bar: 'bg-[#d9730d]',
  },
  Viruses: {
    emoji: 'i-mdi-virus-outline',
    label: 'Viruses',
    description: 'Acellular genomes (all realms)',
    chip: 'bg-[#ffe2dd] text-[#5d1715] dark:bg-[#6e3630] dark:text-[#fbeaea]',
    bar: 'bg-[#e16259]',
  },
}

export const ASSEMBLY_LEVEL_CHIP: Record<string, string> = {
  'Complete Genome': 'bg-[#dbeddb] text-[#1c3829] dark:bg-[#2b593f] dark:text-[#e8f2ec]',
  Chromosome: 'bg-[#d3e5ef] text-[#183347] dark:bg-[#28456c] dark:text-[#e6f0f7]',
  Scaffold: 'bg-[#fdecc8] text-[#402c1b] dark:bg-[#89632a] dark:text-[#fbf3db]',
  Contig: 'bg-[#e3e2e0] text-[#32302c] dark:bg-[#373737] dark:text-[#e3e2e0]',
}
