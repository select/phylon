export interface GenomePortalInfo {
  id: number
  name: string
  category: string
  url: string
  coverage: string
  description: string
}

export interface ImportedReferenceItem {
  id: string
  name: string
  citation: string
  url: string
  doi?: string
  importedCount: string
  scope: string
  notes: string
}

export interface ImportedReferenceGroup {
  id: string
  title: string
  totalSummary: string
  glossaryTerm?:
    | 'genome-size'
    | 'evolutionary-timeline'
    | 'biomass'
    | 'body-size'
    | 'lifespan'
    | 'species-range'
    | '3d-models'
  glossaryLabel?: string
  items: readonly ImportedReferenceItem[]
}

export const GENOME_PORTALS: readonly GenomePortalInfo[] = [
  {
    id: 1,
    name: 'GoaT (Genomes on a Tree)',
    category: 'Overview & Tracker',
    url: 'https://goat.genomehubs.org/',
    coverage: 'All Eukaryota (~54,168 tracked)',
    description: 'Interactive Tree of Life overview & Earth BioGenome Project tracker',
  },
  {
    id: 2,
    name: 'NCBI Datasets',
    category: 'Primary Archive',
    url: 'https://www.ncbi.nlm.nih.gov/datasets/genome/',
    coverage: 'All Life (~4.83M assemblies)',
    description: 'Master public genome repository for Eukaryotes, Bacteria, Archaea, and Viruses',
  },
  {
    id: 3,
    name: 'GTDB (Genome Taxonomy Database)',
    category: 'Overview & Tracker',
    url: 'https://gtdb.ecogenomic.org/',
    coverage: 'Bacteria & Archaea (901,341 genomes; 189,801+ species)',
    description: 'Phylogenetically consistent taxonomy and species clusters for prokaryotes',
  },
  {
    id: 4,
    name: 'UCSC Genome Browser',
    category: 'Genome Browser',
    url: 'https://genome.ucsc.edu/',
    coverage: '109 core species (239 assemblies) + GenArk',
    description: 'Interactive chromosome/gene/track browser',
  },
  {
    id: 5,
    name: 'Ensembl',
    category: 'Genome Browser',
    url: 'https://www.ensembl.org/',
    coverage: '356 Vertebrates (+ Plants, Fungi, Metazoa, Protists, Bacteria)',
    description: 'Annotated genome browser with comparative genomics and variation',
  },
  {
    id: 6,
    name: 'GenomeArk',
    category: 'Consortium Repository',
    url: 'https://www.genomeark.org/',
    coverage: 'EBP, VGP, T2T high-quality genomes',
    description: 'Chromosome-level reference genomes and raw sequencing data',
  },
  {
    id: 7,
    name: 'Darwin Tree of Life',
    category: 'Consortium Portal',
    url: 'https://portal.darwintreeoflife.org/',
    coverage: '3,689+ UK & Ireland eukaryotes',
    description: 'Sequencing all 70,000 eukaryotic species of Britain and Ireland',
  },
  {
    id: 8,
    name: 'ENA (European Nucleotide Archive)',
    category: 'Primary Archive',
    url: 'https://www.ebi.ac.uk/ena/browser/home',
    coverage: 'All Life (INSDC mirror)',
    description: 'EMBL-EBI public nucleotide and genome archive',
  },
  {
    id: 9,
    name: 'JGI MycoCosm',
    category: 'Taxon Portal',
    url: 'https://mycocosm.jgi.doe.gov/',
    coverage: 'Thousands of Fungi',
    description: 'Comparative fungal genomics portal',
  },
  {
    id: 10,
    name: 'JGI Phytozome',
    category: 'Taxon Portal',
    url: 'https://phytozome-next.jgi.doe.gov/',
    coverage: 'Plants',
    description: 'Comparative plant genomics portal',
  },
  {
    id: 11,
    name: 'BV-BRC',
    category: 'Taxon Portal',
    url: 'https://www.bv-brc.org/',
    coverage: 'Bacteria & Viruses',
    description: 'Bacterial and Viral Bioinformatics Resource Center',
  },
]

export const GENOME_DATA_SOURCES: readonly ImportedReferenceItem[] = [
  {
    id: 'ncbi-refseq',
    name: 'NCBI RefSeq',
    citation: "O'Leary et al. (2016), Nucleic Acids Research",
    url: 'https://doi.org/10.1093/nar/gkv1189',
    doi: '10.1093/nar/gkv1189',
    importedCount: '103,642 species',
    scope: '26,185 RefSeq reference genomes · 98,675 annotated gene counts',
    notes:
      'Representative assembly per species with genome size (bp), GC%, assembly level, total genes, and protein-coding gene counts.',
  },
  {
    id: 'ncbi-taxonomy',
    name: 'NCBI Taxonomy',
    citation: 'Schoch et al. (2020), Database',
    url: 'https://doi.org/10.1093/database/baaa062',
    doi: '10.1093/database/baaa062',
    importedCount: '130,273 taxon nodes',
    scope: 'Domain, kingdom, phylum, class, order, family, genus, and species',
    notes: 'Hierarchical classification backbone linking all 103,642 sequenced species.',
  },
]

export const MODEL_3D_DATA_SOURCES: readonly ImportedReferenceItem[] = [
  {
    id: 'sketchfab',
    name: 'Sketchfab',
    citation:
      'Community CC0 & CC BY 4.0 3D models (including Digital Atlas of Ancient Life & ffish.asia)',
    url: 'https://sketchfab.com/',
    importedCount: '33 species',
    scope: '14 CC0 + 19 CC BY 4.0 models (mammals, birds, molluscs, insects & plants)',
    notes: 'Includes split Animal_Kit_1.0 meshes, marine mammals, shells, insects, and crops.',
  },
  {
    id: 'polypizza',
    name: 'Poly Pizza',
    citation: 'Poly by Google, Quaternius & Kenney (CC BY 3.0 / CC0 1.0)',
    url: 'https://poly.pizza/',
    importedCount: '27 species + 10 refs',
    scope: '24 CC BY 3.0 + 3 CC0 1.0 taxon models + 10 scale comparison references',
    notes: 'Low-poly animals for exact species plus organism and Earth-biomass scale references.',
  },
  {
    id: 'creazilla',
    name: 'Creazilla',
    citation: 'Creazilla Open License 3D collection',
    url: 'https://creazilla.com/',
    importedCount: '24 species',
    scope: 'Creazilla Open License (Homo sapiens, mammals, birds, reptiles & fish)',
    notes: 'Curated low-poly organism silhouettes normalized for scale comparison.',
  },
  {
    id: 'quaternius-showcase',
    name: 'Quaternius Showcase (GitHub)',
    citation: 'Quaternius CC0 animal pack via trebeljahr/quaternius-showcase',
    url: 'https://github.com/trebeljahr/quaternius-showcase',
    importedCount: '9 species',
    scope: 'CC0 1.0 (marine & freshwater fish, deer, fox, dolphin)',
    notes: 'Low-poly CC0 animal models normalized to exact species taxids.',
  },
  {
    id: 'smithsonian-3d',
    name: 'Smithsonian 3D Open Access',
    citation: 'Smithsonian Institution Digitization Program Office (CC0 1.0)',
    url: 'https://3d.si.edu/',
    importedCount: '2 species',
    scope: 'CC0 1.0 (Limulus polyphemus & Phyllopteryx taeniolatus)',
    notes: 'Museum specimen 3D scans decompressed to plain .glb for browser rendering.',
  },
]

export const DATA_SOURCE_GROUPS: readonly ImportedReferenceGroup[] = [
  {
    id: 'genomes',
    title: 'Genomes & Taxonomy',
    totalSummary: '103,642 species · 130,273 taxon nodes',
    glossaryTerm: 'genome-size',
    glossaryLabel: 'Genome Size & Portals',
    items: GENOME_DATA_SOURCES,
  },
  {
    id: 'phylogeny',
    title: 'Phylogeny & Evolutionary Timeline',
    totalSummary: '1,861 dated clades',
    glossaryTerm: 'evolutionary-timeline',
    glossaryLabel: 'Evolutionary Timeline',
    items: [
      {
        id: 'timetree-5',
        name: 'TimeTree 5',
        citation: 'Kumar et al. (2022), Molecular Biology and Evolution',
        url: 'https://doi.org/10.1093/molbev/msac174',
        doi: '10.1093/molbev/msac174',
        importedCount: '1,861 clades',
        scope: 'Divergence times & branch lengths (4.2 Ga to present)',
        notes:
          'Dated timetree backbone used for evolutionary timelines and phylogram branch lengths.',
      },
      {
        id: 'opentree',
        name: 'Open Tree of Life',
        citation: 'Hinchliff et al. (2015), PNAS',
        url: 'https://doi.org/10.1073/pnas.1423041112',
        doi: '10.1073/pnas.1423041112',
        importedCount: 'Topology synthesis',
        scope: 'Cross-domain phylogenetic topology (CC0)',
        notes:
          'Synthetic supertree topology bridging clades across Eukaryota, Bacteria, and Archaea.',
      },
      {
        id: 'itol-v6',
        name: 'iTOL v6',
        citation: 'Letunic & Bork (2024), Nucleic Acids Research',
        url: 'https://doi.org/10.1093/nar/gkae268',
        doi: '10.1093/nar/gkae268',
        importedCount: 'Visualization design',
        scope: 'Rectangular phylogram & clade-hover layout',
        notes: 'Inspired the interactive phylogram tree rendering and clade inspection controls.',
      },
      {
        id: 'ics-timescale',
        name: 'ICS International Chronostratigraphic Chart',
        citation: 'Cohen et al. (2013; updated 2023/2024), Episodes',
        url: 'https://stratigraphy.org/chart',
        importedCount: '4 eons · 10 eras · 22 periods',
        scope: 'Official geologic timescale boundaries & standard colours',
        notes: 'Powers the geologic timescale bar and clickable eon/era/period detail drawers.',
      },
    ],
  },
  {
    id: 'biomass',
    title: 'Global Earth Biomass',
    totalSummary: '4,702 species & clades',
    glossaryTerm: 'biomass',
    glossaryLabel: 'Global Biomass',
    items: [
      {
        id: 'baron-2018',
        name: 'The Biomass Distribution on Earth',
        citation: 'Bar-On, Phillips & Milo (2018), PNAS',
        url: 'https://doi.org/10.1073/pnas.1711842115',
        doi: '10.1073/pnas.1711842115',
        importedCount: 'Global clade budgets',
        scope: '~550 Gt C across domains, kingdoms, and phyla',
        notes:
          'Global carbon biomass budgets for plants, bacteria, fungi, archaea, protists, and animals.',
      },
      {
        id: 'greenspoon-2023',
        name: 'Global Biomass of Wild & Domestic Mammals',
        citation: 'Greenspoon et al. (2023), PNAS',
        url: 'https://doi.org/10.1073/pnas.2204892120',
        doi: '10.1073/pnas.2204892120',
        importedCount: '4,702 species entries',
        scope: 'Species-level mammal biomass estimates (Gt C & wet Mt)',
        notes:
          'Combined with Bar-On et al. (2018) to populate species and clade biomass distributions.',
      },
      {
        id: 'signore-galilei-2026',
        name: "What's Earth's dominant species by mass?",
        citation: 'Signore Galilei (2026), Blog essay (citing FAO, Canada NFI, Rosleshoz, USFS)',
        url: 'https://signoregalilei.com/2026/09/27/whats-earths-dominant-species-by-mass/',
        importedCount: 'Dominant species benchmarks',
        scope: 'Single-species global mass comparisons (spruce, larch, crops, livestock, krill)',
        notes:
          'The essay that inspired Phylon’s biomass explorer, comparing Earth’s heaviest species.',
      },
    ],
  },
  {
    id: 'body-size',
    title: 'Individual Body Size, Mass & Volume',
    totalSummary: '103,526 species with body size (99.9%)',
    glossaryTerm: 'body-size',
    glossaryLabel: 'Individual Body Size & Volume',
    items: [
      {
        id: 'madin-2020',
        name: 'Madin et al. (2020)',
        citation: 'Scientific Data 7, 170',
        url: 'https://doi.org/10.1038/s41597-020-0497-4',
        doi: '10.1038/s41597-020-0497-4',
        importedCount: '81,826 species',
        scope: 'Species, genus & family/order medians (Bacteria & Archaea)',
        notes: 'Cell diameter, length, and morphology used to compute geometric cell biovolume.',
      },
      {
        id: 'viralzone',
        name: 'ViralZone / ICTV',
        citation: 'Hulo et al. (2011), Nucleic Acids Research',
        url: 'https://doi.org/10.1093/nar/gkq901',
        doi: '10.1093/nar/gkq901',
        importedCount: '14,783 species',
        scope: 'Family & higher-taxon virion capsid dimensions (Viruses)',
        notes: 'Virion capsid diameters, lengths, and geometric particle biovolumes.',
      },
      {
        id: 'combine-2021',
        name: 'COMBINE (2021)',
        citation: 'Soria et al. (2021), Ecology',
        url: 'https://doi.org/10.1002/ecy.3344',
        doi: '10.1002/ecy.3344',
        importedCount: '4,702 species',
        scope: 'Species-level & genus-median body mass and length (Mammalia)',
        notes: 'Adult body mass and head-body length across mammals.',
      },
      {
        id: 'fungaltraits',
        name: 'FungalTraits (2020)',
        citation: 'Põlme et al. (2020), Fungal Diversity',
        url: 'https://doi.org/10.1007/s13225-020-00466-2',
        doi: '10.1007/s13225-020-00466-2',
        importedCount: '667 species',
        scope: '4 species + 644 genus + 19 family medians (Fungi)',
        notes: 'Fruiting body and spore/cell dimensions across fungal lineages.',
      },
      {
        id: 'fishbase',
        name: 'FishBase',
        citation: 'Froese & Pauly (2024)',
        url: 'https://www.fishbase.org/',
        importedCount: '339 species',
        scope: 'Species & genus/family medians (Fishes)',
        notes: 'Standard/total body length and length-weight mass estimates.',
      },
      {
        id: 'rainford-2016',
        name: 'Rainford et al. (2016)',
        citation: 'PLOS ONE 11(3), e0149108',
        url: 'https://doi.org/10.1371/journal.pone.0149108',
        doi: '10.1371/journal.pone.0149108',
        importedCount: '338 species',
        scope: 'Family & order body lengths (Insecta)',
        notes: 'Representative body lengths and biovolumes across hexapod lineages.',
      },
      {
        id: 'gift-2020',
        name: 'GIFT (2020)',
        citation: 'Weigelt et al. (2020), Journal of Biogeography',
        url: 'https://doi.org/10.1111/jbi.13623',
        doi: '10.1111/jbi.13623',
        importedCount: '211 species',
        scope: 'Species & genus/family medians (Vascular Plants)',
        notes: 'Maximum vegetative plant height across vascular plant species.',
      },
      {
        id: 'avonet-2022',
        name: 'AVONET (2022)',
        citation: 'Tobias et al. (2022), Ecology Letters',
        url: 'https://doi.org/10.1111/ele.13898',
        doi: '10.1111/ele.13898',
        importedCount: '166 species',
        scope: 'Species-level & genus-median body mass and length (Aves)',
        notes: 'Morphological trait measurements and body mass across birds.',
      },
      {
        id: 'invertebrate-family',
        name: 'Invertebrate family medians + WoRMS',
        citation: 'WoRMS Editorial Board & literature syntheses',
        url: 'https://www.marinespecies.org/',
        importedCount: '189 species',
        scope: '53 WoRMS species + 136 family medians (Invertebrates)',
        notes: 'Marine and terrestrial invertebrate body sizes.',
      },
      {
        id: 'protist-bnid',
        name: 'BioNumbers (Protists)',
        citation: 'Milo et al. (2010), Nucleic Acids Research',
        url: 'https://doi.org/10.1093/nar/gkp889',
        doi: '10.1093/nar/gkp889',
        importedCount: '126 species',
        scope: 'Genus medians (Protists & unicellular eukaryotes)',
        notes: 'Characteristic cell sizes for unicellular eukaryotes.',
      },
      {
        id: 'repttraits-2024',
        name: 'ReptTraits (2024)',
        citation: 'Oskyrko et al. (2024), Scientific Data',
        url: 'https://doi.org/10.1038/s41597-024-03079-5',
        doi: '10.1038/s41597-024-03079-5',
        importedCount: '70 species',
        scope: '68 species + 2 genus medians (Reptiles)',
        notes: 'Snout-vent / total length and body mass for squamates, turtles, and crocodilians.',
      },
      {
        id: 'amphibio-2017',
        name: 'AmphiBIO (2017)',
        citation: 'Oliveira et al. (2017), Scientific Data',
        url: 'https://doi.org/10.1038/sdata.2017.123',
        doi: '10.1038/sdata.2017.123',
        importedCount: '39 species',
        scope: 'Species & genus/family medians (Amphibians)',
        notes: 'Body length and mass for frogs, salamanders, and caecilians.',
      },
      {
        id: 'curated-wikidata',
        name: 'Wikipedia, AnAge, Wikidata & Curated',
        citation: 'Wikipedia, AnAge 14, Wikidata & landmark species',
        url: 'https://www.wikidata.org/',
        importedCount: '70 species',
        scope: '26 Wikipedia + 24 AnAge + 12 curated + 8 Wikidata species records',
        notes: 'Direct species-level sizes filling remaining Eukaryota gaps.',
      },
    ],
  },
  {
    id: 'lifespan',
    title: 'Longevity & Maximum Lifespan',
    totalSummary: '26,204 species with lifespan estimates',
    glossaryTerm: 'lifespan',
    glossaryLabel: 'Maximum Lifespan',
    items: [
      {
        id: 'anage-14',
        name: 'AnAge (Build 14)',
        citation: 'Tacutu et al. (2018), Nucleic Acids Research',
        url: 'https://genomics.senescence.info/species/',
        doi: '10.1093/nar/gkx1042',
        importedCount: '26,201 species',
        scope: '1,193 species + 2,514 genus + 22,494 family/order/class medians',
        notes: 'Maximum recorded longevity (years) across animals with taxonomic basis provenance.',
      },
      {
        id: 'wikidata-wiki-life',
        name: 'Wikidata & Wikipedia',
        citation: 'Wikidata P2250 & English Wikipedia',
        url: 'https://www.wikidata.org/',
        importedCount: '3 species',
        scope: 'Direct species-level longevity records',
        notes: 'Supplements AnAge where species longevity is reported on Wikidata or Wikipedia.',
      },
    ],
  },
  {
    id: 'habitats',
    title: 'Species Ranges & Habitats',
    totalSummary: '4,690 species with geographic ranges',
    glossaryTerm: 'species-range',
    glossaryLabel: 'Species Range & Distribution',
    items: [
      {
        id: 'phylacine-1-2',
        name: 'PHYLACINE 1.2',
        citation: 'Faurby et al. (2018), Ecology',
        url: 'https://doi.org/10.1002/ecy.2443',
        doi: '10.1002/ecy.2443',
        importedCount: '4,478 species',
        scope: 'Native & present-natural mammal range grids (96.5 km Behrmann)',
        notes: 'Expert range distributions vectorized to WGS84 polygons.',
      },
      {
        id: 'kew-wcvp-tdwg',
        name: 'Kew WCVP / TDWG',
        citation: 'Govaerts et al. (2021), Scientific Data',
        url: 'https://doi.org/10.1038/s41597-021-00997-6',
        doi: '10.1038/s41597-021-00997-6',
        importedCount: '210 species',
        scope: 'Botanical country (WGSRPD Level 3) native & introduced polygons',
        notes: 'World Checklist of Vascular Plants regional distribution records.',
      },
      {
        id: 'gbif-obis',
        name: 'GBIF & OBIS',
        citation:
          'Global Biodiversity Information Facility / Ocean Biodiversity Information System',
        url: 'https://www.gbif.org/',
        importedCount: '2 species',
        scope: '1 GBIF + 1 OBIS georeferenced occurrence grid',
        notes: 'De-duplicated occurrence density grids for marine and terrestrial species.',
      },
      {
        id: 'natural-earth',
        name: 'Natural Earth (world-atlas)',
        citation: 'Natural Earth 110m Physical Vectors (Public Domain)',
        url: 'https://www.naturalearthdata.com/',
        importedCount: '110m global basemap',
        scope: 'Land & coastline TopoJSON topology',
        notes:
          'Provides the shared world basemap for both the 2D equal-area map and 3D habitat globe.',
      },
    ],
  },
  {
    id: '3d-models',
    title: '3D Organism & Scale Models',
    totalSummary: '95 exact-species models · 14 scale references',
    glossaryTerm: '3d-models',
    glossaryLabel: '3D Models',
    items: MODEL_3D_DATA_SOURCES,
  },
  {
    id: 'other',
    title: 'Encyclopedic Summaries & Imagery',
    totalSummary: '103,588 Wikipedia & Wikidata links',
    items: [
      {
        id: 'wikipedia-wikidata',
        name: 'Wikipedia, Wikimedia Commons & Wikidata',
        citation: 'Wikimedia Foundation',
        url: 'https://www.wikipedia.org/',
        importedCount: '103,588 species',
        scope: '6,280 exact species articles + 97,308 ancestor/clade articles',
        notes: 'Taxon identifiers (P685), organism summaries, and reference images.',
      },
    ],
  },
]
