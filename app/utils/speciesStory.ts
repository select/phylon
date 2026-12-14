// Pure, data-driven sentence builders for the editorial species profile.
// Sentences are returned as token arrays so the template can render inline
// highlights (numbers), glossary links and clickable geologic spans.
import { formatGtC, formatWetMt, type BiomassNode } from './biomass'
import {
  formatGenomeSize,
  formatHumanYears,
  formatNumber,
  formatPhysicalLength,
  formatPhysicalMass,
  formatPhysicalVolume,
} from './format'
import { GEO_ERAS, GEO_PERIODS, findGeoSpanSelection } from './geology'
import type { GlossaryTermId } from './glossary'
import { formatAreaKm2, formatLatitude } from './habitat'
import type { GeoSpanSelection, SpeciesRow } from '#shared/types/genomes'
import type { HabitatProvenance, HabitatSummary } from '#shared/types/habitats'

export const LIFE_AGE_MYA = 4200
const HUMAN_BIOMASS_GTC = 0.06
const HUMAN_GENOME_BP = 3.1e9

export type StoryToken =
  | string
  | { kind: 'num'; text: string }
  | { kind: 'term'; text: string; glossary: GlossaryTermId }
  | { kind: 'geo'; text: string; span: GeoSpanSelection }
  | { kind: 'place'; text: string; lonLat: [number, number] }

const num = (text: string): StoryToken => ({ kind: 'num', text })
const term = (text: string, glossary: GlossaryTermId): StoryToken => ({
  kind: 'term',
  text,
  glossary,
})

function geoToken(kind: 'Period' | 'Era', label: string): StoryToken {
  const span = findGeoSpanSelection(kind, label)
  return span ? { kind: 'geo', text: label, span } : label
}

/** Trim trailing zeros, keep sensible precision for small percentages. */
export function formatPct(pct: number): string {
  if (pct >= 10) return `${Math.round(pct)}%`
  if (pct >= 1) return `${Number(pct.toFixed(1))}%`
  return `${Number(pct.toPrecision(2))}%`
}

function formatRatio(ratio: number): string {
  if (ratio >= 100) return formatNumber(Number(ratio.toPrecision(2)))
  if (ratio >= 10) return String(Math.round(ratio))
  return String(Number(ratio.toFixed(1)))
}

function geoAt(mya: number) {
  const inSpan = (s: { startMya: number; endMya: number }) => mya <= s.startMya && mya > s.endMya
  const period = GEO_PERIODS.find(inSpan) ?? GEO_PERIODS[GEO_PERIODS.length - 1]!
  const era = GEO_ERAS.find(inSpan) ?? GEO_ERAS[GEO_ERAS.length - 1]!
  return { period: period.label, era: era.label }
}

// ---------------------------------------------------------------------------
// Act I - Evolution
// ---------------------------------------------------------------------------

export interface TimeStory {
  divergenceMya: number
  tokens: StoryToken[]
}

/**
 * The lineage diverged from its sister group at the parent node:
 * node age (often 0 for a leaf species) plus the branch length.
 */
export function buildTimeStory(
  ageMya: number | null | undefined,
  branchLengthMya: number | null | undefined
): TimeStory | null {
  if (ageMya == null && branchLengthMya == null) return null
  const divergence = Math.max(0, (ageMya ?? 0) + (branchLengthMya ?? 0))
  if (divergence <= 0) return null

  const { period, era } = geoAt(divergence)
  const lifePct = (divergence / LIFE_AGE_MYA) * 100
  const t: StoryToken[] = [
    'Diverged from its sister lineage ',
    num(`~${formatHumanYears(divergence)}`),
    ' ago, in the ',
    geoToken('Period', period),
  ]
  if (era !== period) t.push(' (', geoToken('Era', era), ')')
  t.push(
    '; its branch spans ',
    num(formatPct(lifePct)),
    ' of the ~4.2-billion-year history of life.'
  )
  return { divergenceMya: divergence, tokens: t }
}

// ---------------------------------------------------------------------------
// Size
// ---------------------------------------------------------------------------

export function buildSizeStory(sp: SpeciesRow): StoryToken[] {
  const len = sp.body_length_m != null && sp.body_length_m > 0 ? sp.body_length_m : null
  const width = sp.body_width_m != null && sp.body_width_m > 0 ? sp.body_width_m : null
  const mass = sp.body_mass_g != null && sp.body_mass_g > 0 ? sp.body_mass_g : null
  const vol = sp.body_volume_m3 != null && sp.body_volume_m3 > 0 ? sp.body_volume_m3 : null
  if (len == null && mass == null && vol == null) return []

  const t: StoryToken[] = []
  if (len != null) {
    t.push('Measures ', num(`~${formatPhysicalLength(len)}`), ' in ', term('length', 'body-size'))
    if (width != null) t.push(' and ', num(`~${formatPhysicalLength(width)}`), ' across')
  }
  if (mass != null) {
    t.push(
      t.length ? ', with a mass of ' : 'Has a body mass of ',
      num(`~${formatPhysicalMass(mass)}`)
    )
  }
  if (vol != null) {
    t.push(
      t.length ? ' and a ' : 'Has a ',
      term('biovolume', 'body-size'),
      ' of ',
      num(`~${formatPhysicalVolume(vol)}`)
    )
  }
  t.push('.')
  if (sp.size_basis === 'genus' || sp.size_basis === 'family') {
    t.push(` Values are a ${sp.size_basis}-level median, not a species measurement.`)
  }
  return t
}

export interface CladeSizeInput {
  sized: number
  sequenced: number
  minLengthM: number | null
  maxLengthM: number | null
  medianLengthM: number | null
  medianVolumeM3: number | null
}

export function buildCladeSizeStory(s: CladeSizeInput): StoryToken[] {
  if (s.sized <= 0) return []
  const t: StoryToken[] = [
    term('Body sizes', 'body-size'),
    ' are recorded for ',
    num(formatNumber(s.sized)),
  ]
  if (s.sequenced > 0) t.push(' of ', num(formatNumber(s.sequenced)), ' sequenced species.')
  else t.push(' species.')

  if (s.minLengthM && s.maxLengthM && s.maxLengthM > s.minLengthM) {
    const orders = Math.log10(s.maxLengthM / s.minLengthM)
    t.push(
      ' Lengths range from ',
      num(formatPhysicalLength(s.minLengthM)),
      ' to ',
      num(formatPhysicalLength(s.maxLengthM))
    )
    if (orders >= 1)
      t.push(', spanning ', num(`${Number(orders.toFixed(1))}`), ' orders of magnitude')
    else t.push(', a ', num(`${formatRatio(s.maxLengthM / s.minLengthM)}-fold`), ' range')
    if (s.medianLengthM) t.push(' (median ', num(formatPhysicalLength(s.medianLengthM)), ')')
    t.push('.')
  } else if (s.medianLengthM) {
    t.push(' Median length ', num(formatPhysicalLength(s.medianLengthM)), '.')
  }
  if (s.medianVolumeM3) {
    t.push(
      ' Median ',
      term('biovolume', 'body-size'),
      ' ',
      num(formatPhysicalVolume(s.medianVolumeM3)),
      '.'
    )
  }
  return t
}

// ---------------------------------------------------------------------------
// Habitat
// ---------------------------------------------------------------------------

export interface HabitatStoryInput {
  summary: HabitatSummary
  sources: HabitatProvenance[]
}

const AREA_YARDSTICKS: ReadonlyArray<{ name: string; km2: number }> = [
  { name: 'Luxembourg', km2: 2_586 },
  { name: 'Wales', km2: 20_779 },
  { name: 'Switzerland', km2: 41_285 },
  { name: 'the United Kingdom', km2: 243_610 },
  { name: 'France', km2: 551_695 },
  { name: 'India', km2: 3_287_263 },
  { name: 'the United States', km2: 9_833_520 },
  { name: 'Africa', km2: 30_370_000 },
  { name: 'all land on Earth', km2: 148_940_000 },
]

function pickAreaYardstick(areaKm2: number): { name: string; ratio: number } | null {
  let best: { name: string; ratio: number } | null = null
  for (const ref of AREA_YARDSTICKS) {
    const ratio = areaKm2 / ref.km2
    if (ratio >= 0.8 && ratio < 10) return { name: ref.name, ratio }
    if (ratio >= 0.8) best = { name: ref.name, ratio }
  }
  return best
}

export function buildHabitatStory({ summary }: HabitatStoryInput): StoryToken[] {
  const place = (name: string): StoryToken => {
    const lonLat = summary.regionCentroids?.[name]
    return lonLat ? { kind: 'place', text: name, lonLat } : name
  }

  const listJoin = (items: readonly string[], max = 3): StoryToken[] => {
    const shown = items.slice(0, max)
    const rest = items.length - shown.length
    const out: StoryToken[] = []
    shown.forEach((item, idx) => {
      if (idx > 0) {
        out.push(idx === shown.length - 1 && rest === 0 ? ' and ' : ', ')
      }
      out.push(place(item))
    })
    if (rest > 0) {
      out.push(` and ${rest} more ${rest === 1 ? 'region' : 'regions'}`)
    }
    return out
  }

  const areaKm2 = summary.areaKm2 != null && summary.areaKm2 > 0 ? summary.areaKm2 : null
  const pointCount =
    summary.pointCount != null && summary.pointCount > 0 ? summary.pointCount : null
  const regions = summary.regions?.length ? summary.regions : null
  const introducedRegions = summary.introducedRegions?.length ? summary.introducedRegions : null

  const t: StoryToken[] = []
  let pointsOnly = false
  let introducedOnly = false

  if (areaKm2 != null) {
    if (summary.endemicTo) {
      t.push(
        'Endemic to ',
        place(summary.endemicTo),
        ', where its range covers just ',
        num(`~${formatAreaKm2(areaKm2)}`)
      )
    } else if (regions) {
      const leadVerb = summary.realm === 'marine' ? 'Ranges across ' : 'Native to '
      t.push(
        leadVerb,
        ...listJoin(regions),
        ', across a ',
        term('range', 'species-range'),
        ' of ',
        num(`~${formatAreaKm2(areaKm2)}`)
      )
    } else {
      t.push(
        'Its native ',
        term('range', 'species-range'),
        ' covers ',
        num(`~${formatAreaKm2(areaKm2)}`)
      )
    }

    // 2. Area yardstick
    const allLandKm2 = 148_940_000
    if (areaKm2 > 0.6 * allLandKm2) {
      t.push(
        summary.realm === 'marine'
          ? " — spanning most of Earth's oceans."
          : " — spanning most of Earth's land."
      )
    } else if (areaKm2 < 2_586) {
      t.push(' — smaller than Luxembourg.')
    } else {
      const ref = pickAreaYardstick(areaKm2)
      if (ref) {
        if (ref.ratio >= 0.8 && ref.ratio <= 1.25) {
          t.push(` — roughly the size of ${ref.name}.`)
        } else {
          t.push(' — about ', num(`${formatRatio(ref.ratio)}×`), ` the size of ${ref.name}.`)
        }
      } else {
        t.push('.')
      }
    }

    // 3. Latitude / climate clause
    const [, south, , north] = summary.bbox
    if (Number.isFinite(south) && Number.isFinite(north) && south <= north) {
      const arctic =
        north > 66.56
          ? ', reaching into the Arctic'
          : south < -66.56
            ? ', reaching into the Antarctic'
            : ''
      if (south >= -23.44 && north <= 23.44) {
        t.push(' It lives entirely within the tropics.')
      } else if (south > 0) {
        t.push(
          ' Found only in the northern hemisphere, between ',
          num(formatLatitude(south)),
          ' and ',
          num(formatLatitude(north)),
          arctic,
          '.'
        )
      } else if (north < 0) {
        t.push(
          ' Found only in the southern hemisphere, between ',
          num(formatLatitude(south)),
          ' and ',
          num(formatLatitude(north)),
          arctic,
          '.'
        )
      } else {
        t.push(
          ' It spans both hemispheres, from ',
          num(formatLatitude(south)),
          ' to ',
          num(formatLatitude(north)),
          arctic,
          '.'
        )
      }
    }
  } else if (introducedRegions) {
    introducedOnly = true
    t.push(
      'Known in the wild only from introduced populations in ',
      ...listJoin(introducedRegions),
      '.'
    )
  } else if (pointCount != null) {
    pointsOnly = true
    const places = summary.continents?.length ? summary.continents : regions
    if (places) {
      t.push(
        'Known from ',
        num(formatNumber(pointCount)),
        ' ',
        term('occurrence records', 'species-range'),
        ' across ',
        ...listJoin(places),
        '; no expert range map exists yet.'
      )
    } else {
      t.push(
        'Known from ',
        num(formatNumber(pointCount)),
        ' ',
        term('occurrence records', 'species-range'),
        '; no expert range map exists yet.'
      )
    }
  } else {
    return []
  }

  // 4. Realm clause
  if (!pointsOnly && summary.realm === 'freshwater') {
    t.push(' Lives in fresh water.')
  } else if (!pointsOnly && summary.realm === 'marine' && !regions && !summary.endemicTo) {
    t.push(' A marine species.')
  }

  // 5. Introduced clause
  if (!introducedOnly && introducedRegions) {
    t.push(' It has also been introduced to ', ...listJoin(introducedRegions, 2), '.')
  }

  // 6. Quality clause
  if (summary.quality === 'approximate' || summary.quality === 'modelled') {
    t.push(' Boundaries are approximate.')
  }

  return t
}

// ---------------------------------------------------------------------------
// Act III - Weight on Earth
// ---------------------------------------------------------------------------

function certaintyPhrase(fold: string): string {
  const m = fold.match(/([\d.]+)/)
  const f = m ? Number(m[1]) : 2
  if (f <= 1.5) return `Well constrained (${fold} uncertainty).`
  if (f <= 3) return `Uncertain within ${fold}.`
  return `Poorly constrained (${fold} uncertainty).`
}

export function buildBiomassStory(
  node: BiomassNode,
  parent: BiomassNode | null,
  species: SpeciesRow | null | undefined
): StoryToken[] {
  const t: StoryToken[] = []
  if (node.parentId == null) {
    t.push(
      'Total carbon bound in living organisms, ',
      num(formatGtC(node.gtC)),
      ', dominated by land plants. '
    )
    t.push(certaintyPhrase(node.uncertaintyFold))
    return t
  }
  const wet = species?.biomass_wet_mt
  t.push('Holds ', num(formatGtC(node.gtC)))
  if (wet != null) t.push(' (', num(`~${formatWetMt(wet)}`), ' wet mass)')
  t.push(', ', num(formatPct(node.sharePct)), " of Earth's living carbon")

  if (parent && parent.id !== 'life' && node.parentSharePct > 0 && node.parentSharePct < 100) {
    const label = (parent.shortLabel ?? parent.label).toLowerCase()
    t.push(', or ', num(`~${formatPct(node.parentSharePct)}`), ` of all ${label}`)
  }
  t.push('. ')

  if (node.taxid !== 9606) {
    const r = node.gtC / HUMAN_BIOMASS_GTC
    if (r >= 1.15) t.push('Equivalent to ', num(`~${formatRatio(r)}x`), ' total human biomass. ')
    else if (r <= 0.5)
      t.push('Equivalent to ', num(`~1/${formatRatio(1 / r)}`), ' of total human biomass. ')
    else if (r <= 0.87)
      t.push('Equivalent to ', num(`~${Math.round(r * 100)}%`), ' of total human biomass. ')
    else t.push('Comparable to total human biomass. ')
  }
  t.push(certaintyPhrase(node.uncertaintyFold))
  return t
}

// ---------------------------------------------------------------------------
// Act III - Genome
// ---------------------------------------------------------------------------

export interface GenomeStoryInput {
  species: SpeciesRow
  codingPct: number | null
  bpPerGene: number | null
}

function gcClause(gc: number | null): StoryToken[] {
  if (gc == null) return []
  if (gc >= 60)
    return [
      ' Its DNA is unusually ',
      term('GC-rich', 'gc-content'),
      ' (',
      num(`${gc.toFixed(1)}%`),
      ').',
    ]
  if (gc <= 35)
    return [
      ' Its DNA is strongly ',
      term('AT-rich', 'gc-content'),
      ' (GC ',
      num(`${gc.toFixed(1)}%`),
      ').',
    ]
  return []
}

function humanYardstick(sp: SpeciesRow): StoryToken[] {
  const size = sp.genome_size_bp
  if (!size || sp.species_taxid === 9606) return []
  const r = size / HUMAN_GENOME_BP
  if (r >= 1.2) return [' That is ', num(`~${formatRatio(r)}x`), ' the size of the human genome.']
  if (r <= 0.5)
    return [' Roughly ', num(`1/${formatRatio(1 / r)}`), ' the size of the human genome.']
  if (r <= 0.8) return [' About ', num(`${Math.round(r * 100)}%`), ' the size of the human genome.']
  return [' About the size of the human genome.']
}

export function buildGenomeStory({
  species: sp,
  codingPct,
  bpPerGene,
}: GenomeStoryInput): StoryToken[] {
  const size = sp.genome_size_bp
  if (!size) {
    return ['A RefSeq assembly exists, but its size has not been indexed yet.']
  }
  const sizeText = formatGenomeSize(size)
  const prot = sp.protein_coding_gene_count ?? 0
  const t: StoryToken[] = []

  if (!prot || codingPct == null) {
    t.push(
      'A ',
      num(sizeText),
      ' ',
      term('genome', 'genome-size'),
      ' has been sequenced, but not yet gene-annotated in RefSeq.'
    )
    return [...t, ...gcClause(sp.gc_percent), ...humanYardstick(sp)]
  }

  const perGene = bpPerGene != null ? formatGenomeSize(Math.round(bpPerGene)) : null
  const genes = formatNumber(prot)

  if (sp.domain === 'Viruses') {
    t.push(
      'A compact ',
      num(sizeText),
      ' genome encoding ',
      num(genes),
      ' ',
      term('protein-coding genes', 'protein-coding'),
      '.'
    )
  } else if (codingPct >= 50) {
    t.push(
      'A tightly packed ',
      num(sizeText),
      ' genome: roughly ',
      num(formatPct(codingPct)),
      ' of its DNA encodes ',
      num(genes),
      ' ',
      term('proteins', 'protein-coding')
    )
    if (perGene) t.push(', just ', num(perGene), ' per gene')
    t.push('.')
  } else if (codingPct >= 5) {
    t.push(
      'A mid-sized ',
      num(sizeText),
      ' genome where roughly ',
      num(formatPct(codingPct)),
      ' codes for ',
      num(genes),
      ' ',
      term('proteins', 'protein-coding')
    )
    if (perGene) t.push(', about one gene every ', num(perGene))
    t.push('.')
  } else {
    t.push(
      'Only about ',
      num(formatPct(codingPct)),
      ' of this ',
      num(sizeText),
      ' genome directly ',
      term('codes for proteins', 'protein-coding'),
      '; the rest is introns, repeats, transposons and regulatory DNA'
    )
    if (perGene) t.push(', leaving ', num(perGene), ' of DNA per protein-coding gene')
    t.push('.')
  }
  return [...t, ...gcClause(sp.gc_percent), ...humanYardstick(sp)]
}

// ---------------------------------------------------------------------------
// Clade (taxon node) stories
// ---------------------------------------------------------------------------

function whenAndWhere(mya: number): StoryToken[] {
  const { period, era } = geoAt(mya)
  const t: StoryToken[] = [
    num(`~${formatHumanYears(mya)}`),
    ' ago, in the ',
    geoToken('Period', period),
  ]
  if (era !== period) t.push(' (', geoToken('Era', era), ')')
  return t
}

/**
 * For a clade, `age_mya` is the crown age (most recent common ancestor of living members)
 * and `branch_length_mya` the stem: the split from the sister lineage is at age + branch.
 */
export function buildCladeTimeStory(
  ageMya: number | null | undefined,
  branchLengthMya: number | null | undefined
): StoryToken[] {
  const crown = ageMya != null && ageMya > 0 ? ageMya : null
  const branch = branchLengthMya != null && branchLengthMya > 0 ? branchLengthMya : null
  const t: StoryToken[] = []
  if (crown != null && branch != null) {
    t.push('Split from its sister lineage ', ...whenAndWhere(crown + branch), '. ')
    t.push('Its living members share a common ancestor ', ...whenAndWhere(crown), '.')
  } else if (crown != null) {
    t.push('Its living members share a common ancestor ', ...whenAndWhere(crown), '.')
  } else if (branch != null) {
    t.push('Split from its sister lineage ', ...whenAndWhere(branch), '.')
  }
  return t
}

export interface CladeGenomeInput {
  sequenced: number
  described: number
  minBp: number | null
  maxBp: number | null
  medianBp: number | null
  medianGc: number | null
  medianGenes: number | null
}

export function buildCladeGenomeStory(s: CladeGenomeInput): StoryToken[] {
  const t: StoryToken[] = []
  if (s.sequenced <= 0) {
    if (s.described > 0) {
      t.push(
        'None of its ',
        num(formatNumber(s.described)),
        ' described species has a RefSeq reference genome yet.'
      )
    } else {
      t.push('No RefSeq reference genomes have been deposited for this clade yet.')
    }
    return t
  }

  if (s.described > 0) {
    t.push(
      num(formatNumber(s.sequenced)),
      ' of ',
      num(formatNumber(s.described)),
      ' described species (',
      num(formatPct((s.sequenced / s.described) * 100)),
      ') have a RefSeq reference genome.'
    )
  } else {
    t.push(num(formatNumber(s.sequenced)), ' species have a RefSeq reference genome.')
  }

  if (s.minBp && s.maxBp && s.sequenced > 1) {
    const fold = s.maxBp / s.minBp
    t.push(
      ' ',
      term('Genome sizes', 'genome-size'),
      ' range from ',
      num(formatGenomeSize(s.minBp)),
      ' to ',
      num(formatGenomeSize(s.maxBp))
    )
    if (fold >= 2) t.push(', a ', num(`${formatRatio(fold)}-fold`), ' spread')
    if (s.medianBp) t.push(' (median ', num(formatGenomeSize(s.medianBp)), ')')
    t.push('.')
  } else if (s.medianBp) {
    t.push(' Genome size ', num(formatGenomeSize(s.medianBp)), '.')
  }

  const tail: StoryToken[] = []
  if (s.medianGc != null)
    tail.push('median ', term('GC content', 'gc-content'), ' ', num(`${s.medianGc}%`))
  if (s.medianGenes != null) {
    tail.push(
      tail.length ? ', ' : 'median ',
      num(`~${formatNumber(s.medianGenes)}`),
      ' genes per genome'
    )
  }
  if (tail.length) {
    const first = tail[0]
    if (typeof first === 'string') tail[0] = first.charAt(0).toUpperCase() + first.slice(1)
    t.push(' ', ...tail, '.')
  }
  return t
}

// ---------------------------------------------------------------------------
// Geologic span stories
// ---------------------------------------------------------------------------

export function buildGeoSpanStory(span: { startMya: number; endMya: number }): StoryToken[] {
  const duration = span.startMya - span.endMya
  const pct = (duration / LIFE_AGE_MYA) * 100
  const t: StoryToken[] = [
    'Spanned ',
    num(formatHumanYears(duration)),
    ', from ',
    num(`~${formatHumanYears(span.startMya)}`),
    ' ago ',
  ]
  if (span.endMya <= 0) t.push('to the present')
  else t.push('to ', num(`~${formatHumanYears(span.endMya)}`), ' ago')
  t.push('; ', num(formatPct(pct)), ' of the ~4.2-billion-year timeline shown here.')
  return t
}

export function buildLifespanStory(species: SpeciesRow): StoryToken[] {
  const yrs = species.lifespan_years
  if (yrs == null || !Number.isFinite(yrs) || yrs <= 0) return []

  const formatted =
    yrs >= 10
      ? `${Math.round(yrs)} years`
      : yrs >= 1
        ? `${yrs.toFixed(1).replace(/\.0$/, '')} years`
        : `${Math.max(1, Math.round(yrs * 365))} days`

  const t: StoryToken[] = []
  const isApprox = species.lifespan_basis != null && species.lifespan_basis !== 'species'
  if (isApprox) {
    t.push('Estimated ', term('maximum lifespan', 'lifespan'), ' is around ', num(`~${formatted}`))
  } else {
    t.push('Recorded ', term('maximum lifespan', 'lifespan'), ' reaches ', num(formatted))
  }

  // Compare to a familiar benchmark
  const humanMax = 122.5
  const dogMax = 24
  const mouseMax = 4
  if (yrs >= 200) {
    t.push(' — outliving humans by ', num(`${(yrs / humanMax).toFixed(1)}×`), '.')
  } else if (yrs >= 80 && yrs <= 150) {
    t.push(' — comparable to the maximum human lifespan.')
  } else if (yrs >= 15) {
    t.push(
      ' — roughly ',
      num(`${(yrs / dogMax).toFixed(1).replace(/\.0$/, '')}×`),
      ' a dog’s lifespan.'
    )
  } else if (yrs >= 2) {
    t.push(
      ' — about ',
      num(`${(yrs / mouseMax).toFixed(1).replace(/\.0$/, '')}×`),
      ' that of a laboratory mouse.'
    )
  } else {
    t.push(' — a brief life cycle completed within a year or two.')
  }
  return t
}

export function buildCladeLifespanStory(s: {
  lifespanSpecies: number
  minLifespanYears: number | null
  maxLifespanYears: number | null
  medianLifespanYears: number | null
}): StoryToken[] {
  if (s.medianLifespanYears == null || s.lifespanSpecies <= 0) return []
  const fmt = (y: number) =>
    y >= 10
      ? `${Math.round(y)} years`
      : y >= 1
        ? `${y.toFixed(1).replace(/\.0$/, '')} years`
        : `${Math.max(1, Math.round(y * 365))} days`

  const t: StoryToken[] = [
    'Across ',
    num(formatNumber(s.lifespanSpecies)),
    ' species with ',
    term('maximum lifespan', 'lifespan'),
    ' estimates, ',
  ]
  if (
    s.minLifespanYears != null &&
    s.maxLifespanYears != null &&
    s.maxLifespanYears > s.minLifespanYears * 1.1
  ) {
    t.push(
      'longevity spans from ',
      num(fmt(s.minLifespanYears)),
      ' to ',
      num(fmt(s.maxLifespanYears)),
      ', with a median of ',
      num(fmt(s.medianLifespanYears)),
      '.'
    )
  } else {
    t.push('typical maximum longevity is around ', num(fmt(s.medianLifespanYears)), '.')
  }
  return t
}
