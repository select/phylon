// @unocss-include
import { TAXON_ICON_BY_TAXID } from './format'
import type { SpeciesRow } from '#shared/types/genomes'

export type BiomassDomain = 'Life' | 'Eukaryota' | 'Bacteria' | 'Archaea' | 'Viruses'

export type BiomassScaleMode = 'sqrt' | 'linear' | 'log'

export interface BiomassReference {
  id: string
  shortLabel: string
  authors: string
  year: number
  title: string
  journal: string
  doi: string
  url: string
  note: string
}

export interface BiomassNode {
  id: string
  label: string
  shortLabel?: string
  parentId: string | null
  column: 0 | 1 | 2 | 3
  domain: BiomassDomain
  gtC: number
  /** Share of Earth's ~550 Gt C total biomass (0-100). */
  sharePct: number
  /** Share of parent node's biomass (0-100). */
  parentSharePct: number
  /** Verified NCBI taxid in data/genomes.db (null if non-taxonomic habitat split). */
  taxid: number | null
  linkType?: 'clade' | 'species' | 'root'
  icon: string
  color: string
  uncertaintyFold: string
  uncertaintyNote: string
  refIds: string[]
}

export const BIOMASS_TOTAL_GTC = 550

export const BIOMASS_REFERENCES: BiomassReference[] = [
  {
    id: 'bar-on-2018',
    shortLabel: 'Bar-On et al. 2018 (PNAS)',
    authors: 'Bar-On, Y. M., Phillips, R., & Milo, R.',
    year: 2018,
    title: 'The biomass distribution on Earth',
    journal: 'PNAS, 115(25), 6506–6511',
    doi: '10.1073/pnas.1711842115',
    url: 'https://doi.org/10.1073/pnas.1711842115',
    note: 'Foundational global biomass census (~550 Gt C total): 450 Gt C plants, 70 Gt C bacteria, 12 Gt C fungi, 7 Gt C archaea, 4 Gt C protists, 2 Gt C animals, and 0.2 Gt C viruses.',
  },
  {
    id: 'greenspoon-2023',
    shortLabel: 'Greenspoon et al. 2023 (PNAS)',
    authors:
      'Greenspoon, L., Krieger, E., Sender, R., Rosenberg, Y., Bar-On, Y. M., Moran, U., Antman, T., Meiri, S., Roll, U., Noor, E., & Milo, R.',
    year: 2023,
    title: 'The global biomass of wild mammals',
    journal: 'PNAS, 120(10), e2204892120',
    doi: '10.1073/pnas.2204892120',
    url: 'https://doi.org/10.1073/pnas.2204892120',
    note: 'Refines wild mammal wet biomass (~22 Mt terrestrial + ~40 Mt marine) compared to ~390 Mt humans and ~630 Mt domesticated mammals.',
  },
  {
    id: 'magnabosco-2018',
    shortLabel: 'Magnabosco et al. 2018 (Nat. Geosci.)',
    authors:
      'Magnabosco, C., Lin, L.-H., Dong, H., Bomberg, M., Ghiorse, W., Stan-Lotter, H., Pedersen, K., Kieft, T. L., van Heerden, E., & Onstott, T. C.',
    year: 2018,
    title: 'The biomass and biodiversity of the continental subsurface',
    journal: 'Nature Geoscience, 11, 707–717',
    doi: '10.1038/s41561-018-0221-6',
    url: 'https://doi.org/10.1038/s41561-018-0221-6',
    note: 'Estimates continental subsurface prokaryote biomass at 23–31 Gt C, highlighting the large uncertainty in deep biosphere prokaryote totals.',
  },
  {
    id: 'hatton-2021',
    shortLabel: 'Hatton et al. 2021 (Sci. Adv.)',
    authors: 'Hatton, I. A., Heneghan, R. F., Bar-On, Y. M., & Galbraith, E. D.',
    year: 2021,
    title: 'The global ocean size spectrum from bacteria to whales',
    journal: 'Science Advances, 7(46), eabh3732',
    doi: '10.1126/sciadv.abh3732',
    url: 'https://doi.org/10.1126/sciadv.abh3732',
    note: 'Quantifies the marine size spectrum across 23 orders of magnitude in body mass, showing roughly equal biomass per logarithmic size class from bacteria to whales.',
  },
  {
    id: 'rosenberg-2023',
    shortLabel: 'Rosenberg et al. 2023 (Sci. Adv.)',
    authors:
      'Rosenberg, Y., Bar-On, Y. M., Fromm, A., Ostikar, M., Shoshany, A., Giz, O., & Milo, R.',
    year: 2023,
    title: 'The global biomass and number of terrestrial arthropods',
    journal: 'Science Advances, 9(5), eabq4049',
    doi: '10.1126/sciadv.abq4049',
    url: 'https://doi.org/10.1126/sciadv.abq4049',
    note: 'Estimates terrestrial arthropod biomass at ~0.2 Gt C dry carbon (dominated by soil-dwelling mites, springtails, and social insects), complementing ~1.0 Gt C marine arthropods.',
  },
  {
    id: 'vandenhoogen-2019',
    shortLabel: 'van den Hoogen et al. 2019 (Nature)',
    authors: 'van den Hoogen, J., Geisen, S., Routh, D., et al.',
    year: 2019,
    title: 'Soil nematode abundance and functional group composition at a global scale',
    journal: 'Nature, 572, 194–198',
    doi: '10.1038/s41586-019-1418-6',
    url: 'https://doi.org/10.1038/s41586-019-1418-6',
    note: 'Maps ~4.4×10²⁰ topsoil nematodes globally, corresponding to ~0.3 Gt wet biomass (~0.03 Gt C), slightly higher than Bar-On et al. (2018) 0.02 Gt C.',
  },
  {
    id: 'signore-galilei-2026',
    shortLabel: 'Signore Galilei 2026',
    authors: 'Signore Galilei',
    year: 2026,
    title: "What's Earth's dominant species by mass?",
    journal: 'Signore Galilei Blog (citing FAO, Canada NFI, Rosleshoz, USFS, Atkinson 2009)',
    doi: '10.1073/pnas.1711842115',
    url: 'https://signoregalilei.com/2026/09/27/whats-earths-dominant-species-by-mass/',
    note: 'Compares dominant single species by biomass: Black Spruce (>11 Gt wet, ~5.6 Gt C), Dahurian Larch (>=8.4 Gt wet), Sugar cane (~2 Gt/yr harvest), Maize (~1.1 Gt/yr), Cattle (61 Mt C), Humans (60 Mt C), Krill (~379 Mt wet), Pigs (~140 Mt wet).',
  },
  {
    id: 'schultheiss-2022',
    shortLabel: 'Schultheiss et al. 2022 (PNAS)',
    authors:
      'Schultheiss, P., Nooten, S. S., Wang, R., Wong, M. K. L., Brassard, F., & Guénard, B.',
    year: 2022,
    title: 'The abundance, biomass, and distribution of ants on Earth',
    journal: 'PNAS, 119(40), e2201550119',
    doi: '10.1073/pnas.2201550119',
    url: 'https://doi.org/10.1073/pnas.2201550119',
    note: 'Estimates ~2×10¹⁶ ants globally (~12 Mt C / 0.012 Gt C), roughly 20% of human biomass.',
  },
  {
    id: 'atkinson-2009',
    shortLabel: 'Atkinson et al. 2009',
    authors: 'Atkinson, A., Siegel, V., Pakhomov, E. A., Jessopp, M. J., & Loeb, V.',
    year: 2009,
    title: 'A re-appraisal of the total biomass and annual production of Antarctic krill',
    journal: 'Deep-Sea Research Part I, 56(5), 727–740',
    doi: '10.1016/j.dsr.2008.12.007',
    url: 'https://doi.org/10.1016/j.dsr.2008.12.007',
    note: 'Estimates ~379 Mt wet biomass (~0.038 Gt C) of Antarctic krill (Euphausia superba) in the Southern Ocean.',
  },
]

export const BIOMASS_NODES: BiomassNode[] = [
  // Column 0 — Root
  {
    id: 'life',
    label: 'All Life on Earth',
    shortLabel: 'All Life',
    parentId: null,
    column: 0,
    domain: 'Life',
    gtC: 550,
    sharePct: 100,
    parentSharePct: 100,
    taxid: 1,
    linkType: 'root',
    icon: TAXON_ICON_BY_TAXID[1] ?? 'i-mdi-earth',
    color: '#64748b',
    uncertaintyFold: '~1.6-fold',
    uncertaintyNote:
      '~1.6-fold uncertainty (~450–650 Gt C); dominated by land plants & deep subsurface prokaryotes',
    refIds: ['bar-on-2018'],
  },

  // Column 1 — Domains & Acellular Root
  {
    id: 'eukaryota',
    label: 'Eukaryota',
    parentId: 'life',
    column: 1,
    domain: 'Eukaryota',
    gtC: 468,
    sharePct: 85.1,
    parentSharePct: 85.1,
    taxid: 2759,
    linkType: 'clade',
    icon: TAXON_ICON_BY_TAXID[2759] ?? 'i-mdi-leaf',
    color: '#10b981',
    uncertaintyFold: '~1.2-fold',
    uncertaintyNote: '~1.2-fold; 96% is terrestrial plant biomass',
    refIds: ['bar-on-2018'],
  },
  {
    id: 'bacteria',
    label: 'Bacteria',
    parentId: 'life',
    column: 1,
    domain: 'Bacteria',
    gtC: 70,
    sharePct: 12.7,
    parentSharePct: 12.7,
    taxid: 2,
    linkType: 'clade',
    icon: TAXON_ICON_BY_TAXID[2] ?? 'i-mdi-bacteria-outline',
    color: '#6366f1',
    uncertaintyFold: '~10-fold',
    uncertaintyNote:
      '~10-fold; ~90% in deep continental & marine subsurface (Magnabosco 2018 estimates 23–31 Gt C continental subsurface; ~7 Gt C soil, ~1.3 Gt C marine)',
    refIds: ['bar-on-2018', 'magnabosco-2018'],
  },
  {
    id: 'archaea',
    label: 'Archaea',
    parentId: 'life',
    column: 1,
    domain: 'Archaea',
    gtC: 7,
    sharePct: 1.27,
    parentSharePct: 1.27,
    taxid: 2157,
    linkType: 'clade',
    icon: TAXON_ICON_BY_TAXID[2157] ?? 'i-mdi-fire',
    color: '#f59e0b',
    uncertaintyFold: '~13-fold',
    uncertaintyNote:
      '~13-fold; predominantly deep marine & continental subsurface (~0.5 Gt C soil, ~0.3 Gt C marine water column)',
    refIds: ['bar-on-2018', 'magnabosco-2018'],
  },
  {
    id: 'viruses',
    label: 'Viruses',
    parentId: 'life',
    column: 1,
    domain: 'Viruses',
    gtC: 0.2,
    sharePct: 0.036,
    parentSharePct: 0.036,
    taxid: 10239,
    linkType: 'clade',
    icon: TAXON_ICON_BY_TAXID[10239] ?? 'i-mdi-virus-outline',
    color: '#a855f7',
    uncertaintyFold: '~20-fold',
    uncertaintyNote:
      '~20-fold; ~10³¹ particles globally, mostly marine bacteriophages (~0.03–0.2 Gt C)',
    refIds: ['bar-on-2018'],
  },

  // Column 2 — Eukaryota Kingdoms / Supergroups & Prokaryote Habitats
  {
    id: 'plants',
    label: 'Plants (Viridiplantae)',
    shortLabel: 'Plants',
    parentId: 'eukaryota',
    column: 2,
    domain: 'Eukaryota',
    gtC: 450,
    sharePct: 81.8,
    parentSharePct: 96.2,
    taxid: 33090,
    linkType: 'clade',
    icon: TAXON_ICON_BY_TAXID[33090] ?? 'i-mdi-sprout-outline',
    color: '#16a34a',
    uncertaintyFold: '~1.2-fold',
    uncertaintyNote:
      '~1.2-fold; ~99.8% land plants (Embryophyta, 3193, ~70% stems/wood, ~30% roots), ~1 Gt C marine plants & macroalgae',
    refIds: ['bar-on-2018'],
  },
  {
    id: 'fungi',
    label: 'Fungi',
    parentId: 'eukaryota',
    column: 2,
    domain: 'Eukaryota',
    gtC: 12,
    sharePct: 2.18,
    parentSharePct: 2.56,
    taxid: 4751,
    linkType: 'clade',
    icon: TAXON_ICON_BY_TAXID[4751] ?? 'i-mdi-mushroom-outline',
    color: '#d97706',
    uncertaintyFold: '~3-fold',
    uncertaintyNote:
      '~3-fold; predominantly terrestrial soil mycorrhizae & saprotrophs (~0.3 Gt C marine)',
    refIds: ['bar-on-2018'],
  },
  {
    id: 'protists',
    label: 'Protists (SAR & others)',
    shortLabel: 'Protists',
    parentId: 'eukaryota',
    column: 2,
    domain: 'Eukaryota',
    gtC: 4,
    sharePct: 0.73,
    parentSharePct: 0.85,
    taxid: 2698737,
    linkType: 'clade',
    icon: TAXON_ICON_BY_TAXID[2698737] ?? 'i-mdi-dna',
    color: '#06b6d4',
    uncertaintyFold: '~4-fold',
    uncertaintyNote:
      '~4-fold; paraphyletic eukaryotic microbes (~2 Gt C terrestrial soil, ~2 Gt C marine phytoplankton & heterotrophs)',
    refIds: ['bar-on-2018', 'hatton-2021'],
  },
  {
    id: 'animals',
    label: 'Animals (Metazoa)',
    shortLabel: 'Animals',
    parentId: 'eukaryota',
    column: 2,
    domain: 'Eukaryota',
    gtC: 2,
    sharePct: 0.36,
    parentSharePct: 0.43,
    taxid: 33208,
    linkType: 'clade',
    icon: TAXON_ICON_BY_TAXID[33208] ?? 'i-mdi-paw',
    color: '#e11d48',
    uncertaintyFold: '~5-fold',
    uncertaintyNote: '~5-fold; ~70% marine (inverted ocean biomass pyramid), ~30% terrestrial',
    refIds: ['bar-on-2018', 'hatton-2021'],
  },
  {
    id: 'bacteria-subsurface',
    label: 'Deep Subsurface Bacteria',
    shortLabel: 'Deep Subsurface',
    parentId: 'bacteria',
    column: 2,
    domain: 'Bacteria',
    gtC: 60,
    sharePct: 10.9,
    parentSharePct: 85.7,
    taxid: 2,
    linkType: 'clade',
    icon: 'i-mdi-layers-triple-outline',
    color: '#4f46e5',
    uncertaintyFold: '~10-fold',
    uncertaintyNote:
      '~10-fold; continental & subseafloor aquifers/sediments (Magnabosco 2018 suggests lower end ~23–31 Gt C)',
    refIds: ['bar-on-2018', 'magnabosco-2018'],
  },
  {
    id: 'bacteria-surface',
    label: 'Soil & Marine Bacteria',
    shortLabel: 'Soil & Marine',
    parentId: 'bacteria',
    column: 2,
    domain: 'Bacteria',
    gtC: 10,
    sharePct: 1.82,
    parentSharePct: 14.3,
    taxid: 2,
    linkType: 'clade',
    icon: 'i-mdi-waves',
    color: '#818cf8',
    uncertaintyFold: '~3-fold',
    uncertaintyNote: '~3-fold; ~7 Gt C terrestrial soils + ~1.3–3 Gt C marine pelagic & benthic',
    refIds: ['bar-on-2018'],
  },

  // Column 3 — Major Plant & Animal Clades
  {
    id: 'land-plants',
    label: 'Land Plants (Embryophyta)',
    shortLabel: 'Land Plants',
    parentId: 'plants',
    column: 3,
    domain: 'Eukaryota',
    gtC: 449,
    sharePct: 81.6,
    parentSharePct: 99.8,
    taxid: 3193,
    linkType: 'clade',
    icon: 'i-mdi-pine-tree',
    color: '#15803d',
    uncertaintyFold: '~1.2-fold',
    uncertaintyNote:
      '~1.2-fold; forests hold ~80% of terrestrial plant carbon (~70% woody stems, ~30% roots)',
    refIds: ['bar-on-2018'],
  },
  {
    id: 'marine-plants',
    label: 'Marine Plants & Algae',
    shortLabel: 'Marine Algae',
    parentId: 'plants',
    column: 3,
    domain: 'Eukaryota',
    gtC: 1,
    sharePct: 0.18,
    parentSharePct: 0.22,
    taxid: 3041,
    linkType: 'clade',
    icon: TAXON_ICON_BY_TAXID[2763] ?? 'i-mdi-sprout',
    color: '#0d9488',
    uncertaintyFold: '~3-fold',
    uncertaintyNote:
      '~3-fold; seagrasses, green/red/brown macroalgae (Rhodophyta 2763, Phaeophyceae 2870)',
    refIds: ['bar-on-2018'],
  },
  {
    id: 'arthropods',
    label: 'Arthropods',
    parentId: 'animals',
    column: 3,
    domain: 'Eukaryota',
    gtC: 1.2,
    sharePct: 0.218,
    parentSharePct: 60,
    taxid: 6656,
    linkType: 'clade',
    icon: TAXON_ICON_BY_TAXID[6656] ?? 'i-mdi-bug-outline',
    color: '#f43f5e',
    uncertaintyFold: '~15-fold',
    uncertaintyNote:
      '~15-fold; ~1.0 Gt C marine (copepods, krill) + ~0.2 Gt C terrestrial (insects, spiders, ants; Rosenberg 2023)',
    refIds: ['bar-on-2018', 'rosenberg-2023'],
  },
  {
    id: 'fish',
    label: 'Fish (Actinopterygii)',
    shortLabel: 'Fish',
    parentId: 'animals',
    column: 3,
    domain: 'Eukaryota',
    gtC: 0.7,
    sharePct: 0.127,
    parentSharePct: 35,
    taxid: 7898,
    linkType: 'clade',
    icon: TAXON_ICON_BY_TAXID[186623] ?? 'i-mdi-fish',
    color: '#0ea5e9',
    uncertaintyFold: '~8-fold',
    uncertaintyNote:
      '~8-fold; dominated by marine mesopelagic & pelagic teleosts (Teleostei 32443)',
    refIds: ['bar-on-2018', 'hatton-2021'],
  },
  {
    id: 'annelids',
    label: 'Annelids',
    parentId: 'animals',
    column: 3,
    domain: 'Eukaryota',
    gtC: 0.2,
    sharePct: 0.036,
    parentSharePct: 10,
    taxid: 6340,
    linkType: 'clade',
    icon: 'i-mdi-sine-wave',
    color: '#ec4899',
    uncertaintyFold: '~6-fold',
    uncertaintyNote: '~6-fold; terrestrial earthworms & marine polychaetes',
    refIds: ['bar-on-2018'],
  },
  {
    id: 'mollusks',
    label: 'Mollusks',
    parentId: 'animals',
    column: 3,
    domain: 'Eukaryota',
    gtC: 0.2,
    sharePct: 0.036,
    parentSharePct: 10,
    taxid: 6447,
    linkType: 'clade',
    icon: 'i-mdi-snail',
    color: '#8b5cf6',
    uncertaintyFold: '~3-fold',
    uncertaintyNote:
      '~3-fold; bivalves, gastropods, cephalopods (soft tissue carbon, excluding shells)',
    refIds: ['bar-on-2018'],
  },
  {
    id: 'cnidarians',
    label: 'Cnidarians',
    parentId: 'animals',
    column: 3,
    domain: 'Eukaryota',
    gtC: 0.1,
    sharePct: 0.018,
    parentSharePct: 5,
    taxid: 6073,
    linkType: 'clade',
    icon: TAXON_ICON_BY_TAXID[6072] ?? 'i-mdi-jellyfish-outline',
    color: '#14b8a6',
    uncertaintyFold: '~4-fold',
    uncertaintyNote: '~4-fold; jellyfish, corals, sea anemones',
    refIds: ['bar-on-2018'],
  },
  {
    id: 'livestock',
    label: 'Livestock (Domesticated)',
    shortLabel: 'Livestock',
    parentId: 'animals',
    column: 3,
    domain: 'Eukaryota',
    gtC: 0.1,
    sharePct: 0.018,
    parentSharePct: 5,
    taxid: 9895,
    linkType: 'clade',
    icon: 'i-mdi-cow',
    color: '#f97316',
    uncertaintyFold: '~1.2-fold',
    uncertaintyNote:
      '~1.2-fold; cattle (~60%), pigs (~20%), sheep/goats, poultry (~0.005 Gt C); ~630 Mt wet domesticated mammals (Greenspoon 2023)',
    refIds: ['bar-on-2018', 'greenspoon-2023'],
  },
  {
    id: 'humans',
    label: 'Humans (Homo sapiens)',
    shortLabel: 'Humans',
    parentId: 'animals',
    column: 3,
    domain: 'Eukaryota',
    gtC: 0.06,
    sharePct: 0.011,
    parentSharePct: 3,
    taxid: 9606,
    linkType: 'species',
    icon: TAXON_ICON_BY_TAXID[9606] ?? 'i-mdi-account',
    color: '#ef4444',
    uncertaintyFold: '~1.1-fold',
    uncertaintyNote:
      '~1.1-fold; ~8 billion people (~390 Mt wet mass); ~8× all wild mammals combined',
    refIds: ['bar-on-2018', 'greenspoon-2023'],
  },
  {
    id: 'nematodes',
    label: 'Nematodes',
    parentId: 'animals',
    column: 3,
    domain: 'Eukaryota',
    gtC: 0.02,
    sharePct: 0.0036,
    parentSharePct: 1,
    taxid: 6231,
    linkType: 'clade',
    icon: 'i-mdi-gesture',
    color: '#a855f7',
    uncertaintyFold: '~4-fold',
    uncertaintyNote:
      '~4-fold; ~4.4×10²⁰ soil nematodes globally (van den Hoogen 2019 estimates ~0.03 Gt C in topsoil)',
    refIds: ['bar-on-2018', 'vandenhoogen-2019'],
  },
  {
    id: 'wild-mammals',
    label: 'Wild Mammals',
    parentId: 'animals',
    column: 3,
    domain: 'Eukaryota',
    gtC: 0.007,
    sharePct: 0.0013,
    parentSharePct: 0.35,
    taxid: 40674,
    linkType: 'clade',
    icon: TAXON_ICON_BY_TAXID[40674] ?? 'i-mdi-paw',
    color: '#fb7185',
    uncertaintyFold: '~2-fold',
    uncertaintyNote:
      '~2-fold; ~0.003 Gt C land + ~0.004 Gt C marine (Greenspoon 2023 refines to ~22 Mt wet land + ~40 Mt wet marine ≈ ~0.009 Gt C)',
    refIds: ['bar-on-2018', 'greenspoon-2023'],
  },
  {
    id: 'wild-birds',
    label: 'Wild Birds (Aves)',
    shortLabel: 'Wild Birds',
    parentId: 'animals',
    column: 3,
    domain: 'Eukaryota',
    gtC: 0.002,
    sharePct: 0.0004,
    parentSharePct: 0.1,
    taxid: 8782,
    linkType: 'clade',
    icon: TAXON_ICON_BY_TAXID[8782] ?? 'i-mdi-bird',
    color: '#38bdf8',
    uncertaintyFold: '~3-fold',
    uncertaintyNote: '~3-fold; ~3× smaller than domesticated poultry (~0.005 Gt C)',
    refIds: ['bar-on-2018'],
  },
]

const NODE_BY_ID = new Map(BIOMASS_NODES.map(node => [node.id, node]))
const REF_BY_ID = new Map(BIOMASS_REFERENCES.map(ref => [ref.id, ref]))

export function getBiomassNode(id: string): BiomassNode | undefined {
  return NODE_BY_ID.get(id)
}

export function getBiomassReference(id: string): BiomassReference | undefined {
  return REF_BY_ID.get(id)
}

/** Primary biomass entry per NCBI taxid (habitat-only sub-splits share taxid 2 with Bacteria). */
export const BIOMASS_SPECIES_NODES: BiomassNode[] = [
  {
    id: 'zea-mays',
    label: 'Maize (Zea mays)',
    shortLabel: 'Zea mays',
    parentId: 'land-plants',
    column: 3,
    domain: 'Eukaryota',
    gtC: 0.2,
    sharePct: 0.036,
    parentSharePct: 0.045,
    taxid: 4577,
    linkType: 'species',
    icon: 'i-mdi-sprout-outline',
    color: '#16a34a',
    uncertaintyFold: '~2-fold',
    uncertaintyNote:
      '~1.1 Gt annual global harvest (~0.2 Gt C standing/annual biomass; FAO / Signore Galilei 2026).',
    refIds: ['signore-galilei-2026', 'bar-on-2018'],
  },
  {
    id: 'bos-taurus',
    label: 'Cattle (Bos taurus)',
    shortLabel: 'Bos taurus',
    parentId: 'livestock',
    column: 3,
    domain: 'Eukaryota',
    gtC: 0.061,
    sharePct: 0.011,
    parentSharePct: 61,
    taxid: 9913,
    linkType: 'species',
    icon: 'i-mdi-cow',
    color: '#ea580c',
    uncertaintyFold: '~1.2-fold',
    uncertaintyNote:
      '~650 Mt wet mass (~61 Mt C / 0.061 Gt C); largest domesticated animal species by biomass.',
    refIds: ['bar-on-2018', 'greenspoon-2023', 'signore-galilei-2026'],
  },
  {
    id: 'sus-scrofa',
    label: 'Pig (Sus scrofa)',
    shortLabel: 'Sus scrofa',
    parentId: 'livestock',
    column: 3,
    domain: 'Eukaryota',
    gtC: 0.02,
    sharePct: 0.0036,
    parentSharePct: 20,
    taxid: 9823,
    linkType: 'species',
    icon: 'i-mdi-pig-variant-outline',
    color: '#ea580c',
    uncertaintyFold: '~1.3-fold',
    uncertaintyNote:
      '~140 Mt wet mass (~20 Mt C / 0.02 Gt C); second-largest domesticated mammal after cattle.',
    refIds: ['bar-on-2018', 'greenspoon-2023', 'signore-galilei-2026'],
  },
  {
    id: 'picea-mariana',
    label: 'Black Spruce (Picea mariana)',
    shortLabel: 'Picea mariana',
    parentId: 'land-plants',
    column: 3,
    domain: 'Eukaryota',
    gtC: 5.5,
    sharePct: 1,
    parentSharePct: 1.22,
    taxid: 3335,
    linkType: 'species',
    icon: 'i-mdi-pine-tree',
    color: '#16a34a',
    uncertaintyFold: '~2-fold',
    uncertaintyNote:
      'Estimated >11 Gt wet mass (~5.5 Gt C) across North American & boreal forests; likely Earth’s most massive single species (unsequenced in RefSeq).',
    refIds: ['signore-galilei-2026', 'bar-on-2018'],
  },
  {
    id: 'larix-gmelinii',
    label: 'Dahurian Larch (Larix gmelinii)',
    shortLabel: 'Larix gmelinii',
    parentId: 'land-plants',
    column: 3,
    domain: 'Eukaryota',
    gtC: 4.2,
    sharePct: 0.764,
    parentSharePct: 0.933,
    taxid: 71402,
    linkType: 'species',
    icon: 'i-mdi-pine-tree',
    color: '#16a34a',
    uncertaintyFold: '~2-fold',
    uncertaintyNote:
      'At least ~8.4 Gt wet mass (~4.2 Gt C) in Russian forest inventories (Rosleshoz); dominant boreal tree species (unsequenced in RefSeq).',
    refIds: ['signore-galilei-2026', 'bar-on-2018'],
  },
  {
    id: 'saccharum-officinarum',
    label: 'Sugar cane (Saccharum officinarum)',
    shortLabel: 'Saccharum officinarum',
    parentId: 'land-plants',
    column: 3,
    domain: 'Eukaryota',
    gtC: 0.3,
    sharePct: 0.055,
    parentSharePct: 0.067,
    taxid: 4547,
    linkType: 'species',
    icon: 'i-mdi-sprout-outline',
    color: '#16a34a',
    uncertaintyFold: '~2-fold',
    uncertaintyNote:
      '~2 Gt annual global harvest (~0.3 Gt C standing/annual biomass; FAO / Signore Galilei 2026; unsequenced in RefSeq).',
    refIds: ['signore-galilei-2026', 'bar-on-2018'],
  },
  {
    id: 'euphausia-superba',
    label: 'Antarctic krill (Euphausia superba)',
    shortLabel: 'Euphausia superba',
    parentId: 'arthropods',
    column: 3,
    domain: 'Eukaryota',
    gtC: 0.038,
    sharePct: 0.0069,
    parentSharePct: 3.17,
    taxid: 6819,
    linkType: 'species',
    icon: 'i-mdi-shrimp',
    color: '#a855f7',
    uncertaintyFold: '~2-fold',
    uncertaintyNote:
      '~379 Mt wet biomass (~0.038 Gt C) in the Southern Ocean; largest wild animal species by biomass (Atkinson et al. 2009; unsequenced in RefSeq).',
    refIds: ['atkinson-2009', 'bar-on-2018', 'signore-galilei-2026'],
  },
]

export const BIOMASS_BY_TAXID: ReadonlyMap<number, BiomassNode> = new Map([
  ...BIOMASS_NODES.filter(
    n => n.taxid != null && n.id !== 'bacteria-subsurface' && n.id !== 'bacteria-surface'
  ).map(n => [n.taxid as number, n] as const),
  ...BIOMASS_SPECIES_NODES.filter(n => n.taxid != null).map(n => [n.taxid as number, n] as const),
])

export function getBiomassByTaxid(
  taxid: number,
  speciesRow?: SpeciesRow | null
): BiomassNode | undefined {
  const curated = BIOMASS_BY_TAXID.get(taxid)
  if (curated) return curated

  if (!speciesRow || speciesRow.biomass_gtc == null) return undefined

  const gtC = speciesRow.biomass_gtc
  const isDomesticated = speciesRow.biomass_kind === 'domesticated'
  const isMarine = speciesRow.biomass_kind === 'wild-marine'
  const parentId = isDomesticated ? 'livestock' : 'wild-mammals'
  const parentGtC = isDomesticated ? 0.1 : 0.007
  const foldRatio =
    speciesRow.biomass_high_gtc && gtC > 0 ? Math.max(1.2, speciesRow.biomass_high_gtc / gtC) : 2
  const uncertaintyFold = `~${foldRatio >= 10 ? Math.round(foldRatio) : foldRatio.toFixed(1)}-fold`
  const wetText =
    speciesRow.biomass_wet_mt != null ? `~${formatWetMt(speciesRow.biomass_wet_mt)} wet mass` : ''

  return {
    id: `species-${speciesRow.species_taxid}`,
    label: speciesRow.scientific_name,
    shortLabel: speciesRow.scientific_name,
    parentId,
    column: 3,
    domain: speciesRow.domain,
    gtC,
    sharePct: Number(((gtC / BIOMASS_TOTAL_GTC) * 100).toPrecision(3)),
    parentSharePct: Number(((gtC / parentGtC) * 100).toPrecision(3)),
    taxid: speciesRow.species_taxid,
    linkType: 'species',
    icon: isMarine ? 'i-mdi-fish' : 'i-mdi-paw',
    color: isDomesticated ? '#ea580c' : isMarine ? '#38bdf8' : '#fb7185',
    uncertaintyFold,
    uncertaintyNote: isDomesticated
      ? `${wetText}; domesticated mammal biomass from FAO / Greenspoon et al. (2023).`
      : isMarine
        ? `${wetText}; wild marine mammal biomass from Greenspoon et al. (2023).`
        : `${wetText}; wild terrestrial mammal biomass inferred by Greenspoon et al. (2023).`,
    refIds: ['greenspoon-2023'],
  }
}

export function getAncestorIds(id: string): Set<string> {
  const ancestors = new Set<string>()
  let current = NODE_BY_ID.get(id)
  while (current?.parentId) {
    if (ancestors.has(current.parentId)) break
    ancestors.add(current.parentId)
    current = NODE_BY_ID.get(current.parentId)
  }
  return ancestors
}

export function getDescendantIds(id: string): Set<string> {
  const descendants = new Set<string>()
  const queue: string[] = [id]
  while (queue.length > 0) {
    const currentId = queue.shift()
    if (!currentId) continue
    for (const node of BIOMASS_NODES) {
      if (node.parentId === currentId && !descendants.has(node.id)) {
        descendants.add(node.id)
        queue.push(node.id)
      }
    }
  }
  return descendants
}

export function formatWetMt(wetMt: number): string {
  if (wetMt >= 1000) {
    return `${Number((wetMt / 1000).toFixed(2))} Gt`
  }
  if (wetMt >= 1) {
    return `${Number(wetMt.toFixed(wetMt >= 10 ? 1 : 2))} Mt`
  }
  const kt = wetMt * 1000
  if (kt >= 1) {
    return `${Number(kt.toFixed(kt >= 10 ? 0 : 1))} kt`
  }
  const t = wetMt * 1e6
  if (t >= 1) {
    return `${Number(t.toFixed(t >= 10 ? 0 : 1))} t`
  }
  const kg = wetMt * 1e9
  if (kg >= 1) {
    return `${Math.round(kg)} kg`
  }
  return `${Math.round(wetMt * 1e12)} g`
}

export function formatGtC(gtC: number): string {
  if (gtC >= 1) {
    return `${Number.isInteger(gtC) ? gtC : Number(gtC.toFixed(1))} Gt C`
  }
  if (gtC >= 0.01) {
    return `${Number(gtC.toFixed(2))} Gt C`
  }
  const mtC = gtC * 1000
  if (mtC >= 1) {
    return `${Number(mtC.toFixed(mtC >= 10 ? 0 : 1))} Mt C`
  }
  const ktC = gtC * 1e6
  if (ktC >= 1) {
    return `${Number(ktC.toFixed(ktC >= 10 ? 0 : 1))} kt C`
  }
  const tC = gtC * 1e9
  if (tC >= 1) {
    return `${Number(tC.toFixed(tC >= 10 ? 0 : 1))} t C`
  }
  const kgC = gtC * 1e12
  if (kgC >= 1) {
    return `${Math.round(kgC)} kg C`
  }
  const gC = gtC * 1e15
  if (gC >= 1) {
    return `${Math.round(gC)} g C`
  }
  return '< 1 g C'
}

export function buildTreeOfLifeRoute(
  node: BiomassNode
): { path: string; query: Record<string, string> } | null {
  if (node.taxid == null) return null
  if (node.linkType === 'species') {
    return { path: '/', query: { species: String(node.taxid) } }
  }
  if (node.linkType === 'root') {
    return { path: '/', query: { taxon: String(node.taxid) } }
  }
  return { path: '/', query: { clade: String(node.taxid), taxon: String(node.taxid) } }
}
