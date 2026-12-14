import type { HabitatSourceId } from '#shared/types/habitats'

export interface HabitatSourceReference {
  id: HabitatSourceId
  shortLabel: string
  name: string
  authors: string
  year: number
  title: string
  doi?: string
  url: string
  license: string
  licenseUrl: string
  datasetVersion: string
  coverage: string
  note: string
  defaultCitation: string
}

/**
 * Central source catalog for species geographic distribution & habitat data.
 * Referenced by both `scripts/build-species-habitats.ts` and UI provenance views.
 */
export const HABITAT_SOURCES: Record<HabitatSourceId, HabitatSourceReference> = {
  'phylacine-1.2': {
    id: 'phylacine-1.2',
    shortLabel: 'PHYLACINE 1.2',
    name: 'PHYLACINE 1.2.1 (Current Mammal Ranges)',
    authors:
      'Faurby, S., Davis, M., Pedersen, R. Ø., Schowanek, S. D., Antonelli, A., & Svenning, J.-C.',
    year: 2018,
    title: 'PHYLACINE 1.2: The Phylogenetic Atlas of Mammal Macroecology',
    doi: '10.1002/ecy.2443',
    url: 'https://github.com/MegaPast2Future/PHYLACINE_1.2',
    license: 'CC-BY-4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
    datasetVersion: '1.2.1',
    coverage: 'Mammals (5,831 extant & late-Quaternary species)',
    note: 'IUCN-derived expert current range rasters in Behrmann equal-area projection (96.5 km cells), vectorized to WGS84 polygons.',
    defaultCitation:
      'Faurby, S., Davis, M., Pedersen, R. Ø., Schowanek, S. D., Antonelli, A., & Svenning, J.-C. (2018). PHYLACINE 1.2: The Phylogenetic Atlas of Mammal Macroecology. Ecology, 99(11), 2626.',
  },
  'kew-wcvp-tdwg': {
    id: 'kew-wcvp-tdwg',
    shortLabel: 'Kew WCVP + TDWG',
    name: 'Kew World Checklist of Vascular Plants + TDWG WGSRPD Level 3',
    authors: 'Govaerts, R., Nic Lughadha, E., Black, N., Turner, R., & Paton, A.',
    year: 2021,
    title:
      'The World Checklist of Vascular Plants, a continuously updated resource for exploring global plant diversity',
    doi: '10.1038/s41597-021-00997-6',
    url: 'https://powo.science.kew.org/',
    license: 'CC-BY-3.0',
    licenseUrl: 'https://creativecommons.org/licenses/by/3.0/',
    datasetVersion: 'WCVP / WGSRPD Level 3',
    coverage: 'Vascular plants (~350,000 species)',
    note: 'Expert native and introduced botanical country occurrences mapped onto TDWG Level 3 polygons.',
    defaultCitation:
      'Govaerts, R., Nic Lughadha, E., Black, N., Turner, R., & Paton, A. (2021). The World Checklist of Vascular Plants. Scientific Data, 8, 215; Brummitt, R. K. (2001). World Geographical Scheme for Recording Plant Distributions (TDWG Level 3).',
  },
  'obis-v3': {
    id: 'obis-v3',
    shortLabel: 'OBIS v3',
    name: 'Ocean Biodiversity Information System (OBIS)',
    authors: 'OBIS',
    year: 2024,
    title: 'Ocean Biodiversity Information System (OBIS) Occurrence Grid API v3',
    url: 'https://obis.org',
    license: 'CC0-1.0 / CC-BY-4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
    datasetVersion: 'OBIS API v3 (geohash-3)',
    coverage: 'Marine & brackish species (fishes, cetaceans, marine invertebrates, macroalgae)',
    note: 'Pre-binned geohash-3 occurrence grid cells dissolved into marine distribution polygons with realm flags.',
    defaultCitation:
      'OBIS (2024). Ocean Biodiversity Information System. Intergovernmental Oceanographic Commission of UNESCO. https://obis.org',
  },
  'gbif-v2': {
    id: 'gbif-v2',
    shortLabel: 'GBIF Maps v2',
    name: 'Global Biodiversity Information Facility (GBIF)',
    authors: 'GBIF.org',
    year: 2024,
    title: 'GBIF Occurrence Density Maps API v2 & Species Backbone',
    url: 'https://www.gbif.org',
    license: 'CC0-1.0 / CC-BY-4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
    datasetVersion: 'GBIF Maps API v2 (MVT z=2 hex)',
    coverage: 'All Eukaryota (filtered wild observations)',
    note: 'Filtered wild observations (excluding fossils & living/zoo specimens) with singleton outlier pruning and dissolved hex density polygons.',
    defaultCitation:
      'GBIF.org (2024). GBIF Occurrence Download / Maps API v2. Global Biodiversity Information Facility. https://www.gbif.org',
  },
  wikidata: {
    id: 'wikidata',
    shortLabel: 'Wikidata',
    name: 'Wikidata Knowledge Graph',
    authors: 'Wikidata Contributors',
    year: 2024,
    title: 'Wikidata Taxon Statements (P685 → P141, P2974, P9714, P183)',
    url: 'https://www.wikidata.org',
    license: 'CC0-1.0',
    licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/',
    datasetVersion: 'SPARQL live',
    coverage: 'Cross-domain Eukaryota linked by NCBI Taxon ID (P685)',
    note: 'IUCN Red List conservation category (P141), habitat tags (P2974), endemicity (P183), and taxon range (P9714).',
    defaultCitation:
      'Wikidata Contributors (2024). Wikidata Knowledge Graph. Wikimedia Foundation. https://www.wikidata.org',
  },
  'iucn-local': {
    id: 'iucn-local',
    shortLabel: 'IUCN Red List',
    name: 'IUCN Red List Spatial Data (Local Import)',
    authors: 'IUCN',
    year: 2024,
    title: 'The IUCN Red List of Threatened Species — Spatial Data',
    url: 'https://www.iucnredlist.org',
    license: 'IUCN Non-Commercial Terms',
    licenseUrl: 'https://www.iucnredlist.org/terms/terms-of-use',
    datasetVersion: 'Local shapefile import',
    coverage: 'Assessed terrestrial, freshwater & marine species',
    note: 'Optional user-supplied local IUCN spatial polygons.',
    defaultCitation:
      'IUCN (2024). The IUCN Red List of Threatened Species. https://www.iucnredlist.org',
  },
}

export const HABITAT_SOURCE_LIST: HabitatSourceReference[] = Object.values(HABITAT_SOURCES)

export function getHabitatSource(
  sourceId: HabitatSourceId | string | null | undefined
): HabitatSourceReference | null {
  if (!sourceId) return null
  return HABITAT_SOURCES[sourceId as HabitatSourceId] ?? null
}

export function getHabitatSourceLabel(
  sourceId: HabitatSourceId | string | null | undefined
): string | null {
  if (!sourceId) return null
  return HABITAT_SOURCES[sourceId as HabitatSourceId]?.shortLabel ?? sourceId
}

export function formatHabitatCitation(
  sourceId: HabitatSourceId,
  matchedName?: string,
  externalKey?: string
): string {
  const ref = HABITAT_SOURCES[sourceId]
  if (sourceId === 'wikidata' && externalKey) {
    const label = matchedName ? ` (${matchedName})` : ''
    return `Wikidata Contributors. ${externalKey}${label}. https://www.wikidata.org/wiki/${externalKey}`
  }
  if (matchedName && externalKey) {
    return `${ref.defaultCitation} [${matchedName}; key: ${externalKey}]`
  }
  return ref.defaultCitation
}
