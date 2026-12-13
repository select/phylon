export interface OrganismSizeReference {
  id: string
  shortLabel: string
  authors: string
  year: number
  title: string
  journal: string
  doi?: string
  url: string
  coverage: string
  note: string
}

/**
 * Peer-reviewed datasets and authoritative databases used to enrich individual
 * organism body length, width, mass, and biovolume in `data/genomes.db`.
 */
export const ORGANISM_SIZE_REFERENCES: OrganismSizeReference[] = [
  {
    id: 'madin-2020',
    shortLabel: 'Madin et al. 2020',
    authors: 'Madin, J. S., Nielsen, D. A., Brbic, M., et al.',
    year: 2020,
    title: 'A synthesis of bacterial and archaeal phenotypic trait data',
    journal: 'Scientific Data, 7, 170',
    doi: '10.1038/s41597-020-0497-4',
    url: 'https://doi.org/10.1038/s41597-020-0497-4',
    coverage: 'Bacteria & Archaea (66,673 species & genus medians)',
    note: 'Cell diameter, length, and morphology used to compute geometric cell biovolume.',
  },
  {
    id: 'viralzone-ictv',
    shortLabel: 'ViralZone / ICTV',
    authors: 'Hulo, C., de Castro, E., Masson, P., et al. (SIB ViralZone & ICTV)',
    year: 2011,
    title: 'ViralZone: a knowledge resource to understand virus diversity',
    journal: 'Nucleic Acids Research, 39(Database issue), D576–D582',
    doi: '10.1093/nar/gkq901',
    url: 'https://doi.org/10.1093/nar/gkq901',
    coverage: 'Viruses (11,572 species via family morphology)',
    note: 'Family- and order-level virion capsid dimensions and shapes.',
  },
  {
    id: 'combine-2021',
    shortLabel: 'COMBINE 2021',
    authors: 'Soria, C. D., Pacifici, M., Di Marco, M., Stephen, S. M., & Rondinini, C.',
    year: 2021,
    title: 'COMBINE: a coalesced mammal database of intrinsic and extrinsic traits',
    journal: 'Ecology, 102(6), e03344',
    doi: '10.1002/ecy.3344',
    url: 'https://doi.org/10.1002/ecy.3344',
    coverage: 'Mammals (4,476 species)',
    note: 'Adult body mass and head-body length across extant Mammalia.',
  },
  {
    id: 'fungaltraits-2020',
    shortLabel: 'FungalTraits 2020',
    authors: 'Põlme, S., Abarenkov, K., Henrik Nilsson, R., et al.',
    year: 2020,
    title: 'FungalTraits: a user-friendly traits database of fungi and fungus-like stramenopiles',
    journal: 'Fungal Diversity, 105, 1–16',
    doi: '10.1007/s13225-020-00466-2',
    url: 'https://doi.org/10.1007/s13225-020-00466-2',
    coverage: 'Fungi (667 species via genus/family cell & spore traits)',
    note: 'Yeast cell, spore, and fruiting-body size traits across fungal lineages.',
  },
  {
    id: 'fishbase',
    shortLabel: 'FishBase',
    authors: 'Froese, R., & Pauly, D. (Eds.)',
    year: 2024,
    title: 'FishBase: World Wide Web electronic publication',
    journal: 'fishbase.org',
    url: 'https://www.fishbase.org',
    coverage: 'Fish (336 species & genus medians)',
    note: 'Standard/total body length and maximum wet mass across ray-finned and cartilaginous fishes.',
  },
  {
    id: 'rainford-2016',
    shortLabel: 'Rainford et al. 2016',
    authors: 'Rainford, J. L., Hofreiter, M., & Mayhew, P. J.',
    year: 2016,
    title:
      'Phylogenetic analyses suggest that diversification and body size evolution are independent in insects',
    journal: 'BMC Evolutionary Biology, 16, 8',
    doi: '10.1186/s12862-015-0570-3',
    url: 'https://doi.org/10.1186/s12862-015-0570-3',
    coverage: 'Insects (325 species via family medians)',
    note: 'Family-level body length estimates across Hexapoda.',
  },
  {
    id: 'gift-2020',
    shortLabel: 'GIFT 2020',
    authors: 'Weigelt, P., König, C., & Kreft, H.',
    year: 2020,
    title: 'GIFT – A Global Inventory of Floras and Traits for macroecology and biogeography',
    journal: 'Journal of Biogeography, 47(1), 16–43',
    doi: '10.1111/jbi.13623',
    url: 'https://doi.org/10.1111/jbi.13623',
    coverage: 'Plants (202 species & genus medians)',
    note: 'Maximum vegetative plant height across vascular land plants.',
  },
  {
    id: 'avonet-2022',
    shortLabel: 'AVONET 2022',
    authors: 'Tobias, J. A., Sheard, C., Pigot, A. L., et al.',
    year: 2022,
    title: 'AVONET: morphological, ecological and geographical data for all birds',
    journal: 'Ecology Letters, 25(3), 581–597',
    doi: '10.1111/ele.13898',
    url: 'https://doi.org/10.1111/ele.13898',
    coverage: 'Birds (158 species)',
    note: 'Adult body mass and wing/body morphometrics across extant Aves.',
  },
  {
    id: 'protist-bnid',
    shortLabel: 'BioNumbers / BNID',
    authors: 'Milo, R., Jorgensen, P., Moran, U., Weber, G., & Springer, M.',
    year: 2010,
    title: 'BioNumbers—the database of key numbers in molecular and cell biology',
    journal: 'Nucleic Acids Research, 38(Database issue), D750–D753',
    doi: '10.1093/nar/gkp889',
    url: 'https://doi.org/10.1093/nar/gkp889',
    coverage: 'Protists & Protozoa (126 species via genus cell dimensions)',
    note: 'Cell lengths and biovolumes for unicellular eukaryotes (supplemented by Nordic Microalgae).',
  },
  {
    id: 'repttraits-2024',
    shortLabel: 'ReptTraits 2024',
    authors: 'Oskyrko, O., Mi, C., Meiri, S., & Du, W.',
    year: 2024,
    title: 'ReptTraits: a comprehensive dataset of ecological traits in reptiles',
    journal: 'Scientific Data, 11, 243',
    doi: '10.1038/s41597-024-03079-5',
    url: 'https://doi.org/10.1038/s41597-024-03079-5',
    coverage: 'Reptiles (72 species & genus medians)',
    note: 'Snout-vent length, total length, and adult body mass across Lepidosauria, Testudines, and Crocodylia.',
  },
  {
    id: 'worms',
    shortLabel: 'WoRMS',
    authors: 'WoRMS Editorial Board',
    year: 2024,
    title: 'World Register of Marine Species (WoRMS) Trait Attributes',
    journal: 'marinespecies.org',
    doi: '10.14284/170',
    url: 'https://doi.org/10.14284/170',
    coverage: 'Marine Invertebrates (53 species)',
    note: 'Body size attributes for marine mollusks, crustaceans, cnidarians, and annelids.',
  },
  {
    id: 'amphibio-2017',
    shortLabel: 'AmphiBIO 2017',
    authors: 'Oliveira, B. F., São-Pedro, V. A., Santos-Barrera, G., Penone, C., & Costa, G. C.',
    year: 2017,
    title: 'AmphiBIO, a global database for amphibian ecological traits',
    journal: 'Scientific Data, 4, 170123',
    doi: '10.1038/sdata.2017.123',
    url: 'https://doi.org/10.1038/sdata.2017.123',
    coverage: 'Amphibians (38 species & genus medians)',
    note: 'Maximum body size (SVL/total length) and estimated body mass across Amphibia.',
  },
  {
    id: 'wikidata',
    shortLabel: 'Wikidata',
    authors: 'Wikidata Contributors',
    year: 2024,
    title: 'Wikidata Taxon Physical Measurements (P685 / P225 → P2043, P2048, P2067)',
    journal: 'wikidata.org',
    url: 'https://www.wikidata.org',
    coverage: 'Cross-domain Eukaryota (22 species)',
    note: 'SI-normalized height, length, width, and mass statements linked by NCBI Taxon ID.',
  },
]

const REF_BY_ID = new Map<string, OrganismSizeReference>(
  ORGANISM_SIZE_REFERENCES.map(ref => [ref.id, ref])
)

const EXTRA_LABELS: Record<string, string> = {
  'invertebrate-family': 'Invertebrate family synthesis',
  curated: 'Curated reference',
}

export function getOrganismSizeReference(
  sourceKey: string | null | undefined
): OrganismSizeReference | null {
  if (!sourceKey) return null
  return REF_BY_ID.get(sourceKey) ?? null
}

export function getOrganismSizeSourceLabel(sourceKey: string | null | undefined): string | null {
  if (!sourceKey) return null
  return REF_BY_ID.get(sourceKey)?.shortLabel ?? EXTRA_LABELS[sourceKey] ?? sourceKey
}
