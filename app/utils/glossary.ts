export type GlossaryTermId =
  | 'genome-size'
  | 'total-genes'
  | 'protein-coding'
  | 'assembly-level'
  | 'gc-content'
  | 'genome-composition'
  | 'gene-length'
  | 'evolutionary-timeline'
  | 'geologic-timescale'
  | 'biomass'
  | 'body-size'
  | 'lifespan'
  | 'species-range'
  | '3d-models'
  | 'data-sources'

export interface GlossaryTerm {
  id: GlossaryTermId
  title: string
  category: string
  shortSummary: string
  summary: string
  details: string[]
  link?: { label: string; to: string }
  assemblyLevels?: { level: string; description: string }[]
  examples?: { label: string; value: string; note?: string }[]
  compositionItems?: {
    label: string
    dotClass: string
    description: string
    geoKind?: 'Period' | 'Era' | 'Eon'
  }[]
}

export const GLOSSARY_TERMS: GlossaryTerm[] = [
  {
    id: 'assembly-level',
    title: 'Assembly Level',
    category: 'Genome Quality',
    shortSummary: 'Completeness & contiguity of the RefSeq genome assembly (4 stages).',
    summary:
      'Indicates how contiguous and complete the sequenced genome assembly is in NCBI RefSeq, from fragmented contigs up to gapless chromosomes.',
    details: [
      'Higher assembly levels reduce missing genes, split exons, and underestimated repeat or transposon fractions.',
    ],
    assemblyLevels: [
      {
        level: 'Complete Genome',
        description:
          'All chromosomes are gapless with no unplaced scaffolds or ambiguous bases (common in bacteria and viruses).',
      },
      {
        level: 'Chromosome',
        description:
          'Sequences are anchored to chromosomes, though some internal gaps or unlocalized scaffolds may remain.',
      },
      {
        level: 'Scaffold',
        description:
          'Contigs are ordered and oriented into scaffolds using paired reads or long-range links, with gaps between them.',
      },
      {
        level: 'Contig',
        description:
          'Contiguous overlapping sequence reads without higher-level scaffolding into chromosomes.',
      },
    ],
  },
  {
    id: 'gc-content',
    title: 'GC Content (%)',
    category: 'Sequence Composition',
    shortSummary: 'Share of G+C base pairs vs A+T across the genome.',
    summary:
      'The percentage of nitrogenous bases in the genome that are guanine (G) or cytosine (C) rather than adenine (A) or thymine (T).',
    details: [
      'G–C pairs form three hydrogen bonds (versus two for A–T), giving high-GC DNA higher thermal stability.',
      'In eukaryotes, regional GC variation ("isochores") correlates with gene density, recombination rate, and codon usage.',
    ],
    examples: [
      { label: 'Endosymbiotic bacteria', value: '~13–20%', note: 'Extreme AT-bias' },
      { label: 'Homo sapiens', value: '41.0%', note: 'Mammalian typical' },
      { label: 'Actinomycetota (e.g. Streptomyces)', value: '~70–75%', note: 'High-GC bacteria' },
    ],
  },
  {
    id: 'genome-size',
    title: 'Genome Size',
    category: 'Genome Architecture',
    shortSummary: 'Total haploid assembly length in bp, kb, Mb, or Gb.',
    summary:
      'Total haploid length of the reference genome assembly in base pairs (bp), kilobases (kb), megabases (Mb), or gigabases (Gb).',
    details: [
      'Across the Tree of Life, genome size varies by more than 100,000-fold—largely driven by non-coding DNA, introns, and transposable elements rather than gene count alone.',
    ],
    examples: [
      { label: 'Typical RNA/DNA Virus', value: '2 kb – 300 kb' },
      { label: 'Escherichia coli', value: '~4.6 Mb' },
      { label: 'Homo sapiens', value: '3.10 Gb' },
      { label: 'Lungfish / Salamanders', value: '30 – 120+ Gb' },
    ],
  },
  {
    id: 'total-genes',
    title: 'Total Genes',
    category: 'Gene Annotation',
    shortSummary: 'All annotated RefSeq gene loci (coding + non-coding + pseudogenes).',
    summary:
      'Total number of annotated gene loci in the NCBI RefSeq feature table, combining protein-coding genes, non-coding RNAs, and pseudogenes.',
    details: [
      'Gene density (genes per Mb) is tightly packed in prokaryotes (~900–1,000 genes/Mb) and much sparser in large multicellular eukaryotes (e.g. ~19 genes/Mb in humans).',
    ],
    examples: [
      { label: 'Bacteria (typical)', value: '1,000 – 8,000 genes', note: '~950 genes/Mb' },
      { label: 'Homo sapiens', value: '59,807 loci', note: '~19 genes/Mb' },
    ],
  },
  {
    id: 'protein-coding',
    title: 'Protein-Coding & bp / Coding Gene',
    category: 'Gene Annotation',
    shortSummary: 'Translated gene count and average genomic footprint per coding gene.',
    summary:
      'Count of genes translated into proteins, alongside the average genomic footprint (genome size divided by protein-coding gene count).',
    details: [
      'While bacteria typically carry 500–10,000 protein-coding genes with ~1 kb/gene, complex eukaryotes rarely exceed 20,000–40,000 protein-coding genes (excluding polyploids) but expand bp/gene via long introns and regulatory regions.',
    ],
    examples: [
      { label: 'Bacteria (typical)', value: '~1.0 kb / gene' },
      { label: 'Caenorhabditis elegans', value: '~5.0 kb / gene' },
      { label: 'Homo sapiens', value: '~155 kb / gene' },
    ],
  },
  {
    id: 'genome-composition',
    title: 'Genome Composition Breakdown',
    category: 'Genome Architecture',
    shortSummary:
      'Partition into exons, introns, ncRNAs, transposons, repeats, and intergenic DNA.',
    summary:
      'Estimated partition of the assembly into coding exons, introns & UTRs, non-coding RNAs & pseudogenes, transposable elements, tandem repeats, and regulatory/intergenic DNA.',
    details: [
      'Exon and gene spans come directly from RefSeq annotations; transposon, repeat, and regulatory shares are modeled from kingdom/clade-specific genomic proportions.',
    ],
    compositionItems: [
      {
        label: 'Coding exons',
        dotClass: 'bg-[#2383e2]',
        description: 'Protein-coding sequence (CDS) translated into amino acids.',
      },
      {
        label: 'Introns & UTRs',
        dotClass: 'bg-[#34a853]',
        description: 'Spliced-out intronic regions and 5′/3′ untranslated regions within genes.',
      },
      {
        label: 'ncRNA & pseudogenes',
        dotClass: 'bg-[#9a6dd7]',
        description: 'rRNA, tRNA, lncRNA, miRNA, and non-functional gene copies.',
      },
      {
        label: 'Transposons & ERVs',
        dotClass: 'bg-[#d9730d]',
        description: 'Mobile genetic elements (LINEs, SINEs, DNA transposons, retroviruses).',
      },
      {
        label: 'Repeats',
        dotClass: 'bg-[#06b6d4]',
        description: 'Tandem repeats, microsatellites, and centromeric satellite DNA.',
      },
      {
        label: 'Regulatory & intergenic',
        dotClass: 'bg-[#9b9b9b]',
        description: 'Promoters, enhancers, insulators, and intergenic spacers.',
      },
    ],
  },
  {
    id: 'gene-length',
    title: 'Gene Length Distribution',
    category: 'Gene Annotation',
    shortSummary: 'Log₁₀ histogram of individual gene lengths from RefSeq feature tables.',
    summary:
      'Log₁₀-spaced histogram of individual annotated gene lengths (from transcription start to stop, including introns) parsed from RefSeq feature tables.',
    details: [
      'Prokaryotes show a narrow unimodal peak around ~900 bp, whereas eukaryotes display a broader, right-skewed distribution extending past 100 kb due to multi-intron genes.',
    ],
  },
  {
    id: 'evolutionary-timeline',
    title: 'Evolutionary & Geological Timeline',
    category: 'Phylogenetics',
    shortSummary: 'Stem divergence, crown diversification, and Earth’s 4.2-billion-year Eras/Eons.',
    summary:
      'Shows when a lineage diverged from its sister clade (stem branch in blue) and when it diversified into its extant crown group (in purple), mapped against Earth’s 4.2-billion-year geological Eras and Eons.',
    details: [
      'Divergence ages are anchored to TimeTree 5 median molecular clock estimates and mapped onto the Open Tree of Life resolved backbone.',
    ],
    compositionItems: [
      {
        label: 'Gray — Shared history before this group branched off',
        dotClass: 'bg-[#9b9b9b]',
        description:
          'From the origin of life (~4.2 billion years ago) up until this group’s ancestor split away from its closest relatives. During this gray span, its ancestors were still shared with other major groups (for example, before mammals separated from reptiles).',
      },
      {
        label: 'Blue — One single lineage before it started branching',
        dotClass: 'bg-[#2383e2]',
        description:
          'Starts when this group first broke away on its own (the blue date on the top-left) and lasts until it began splitting into different sub-groups. Think of it as the "trunk" of the branch—for example, early mammal ancestors evolving on their own before splitting into marsupials and placental mammals. When viewing a single species, the blue bar runs all the way to Today.',
      },
      {
        label: 'Purple — Branching into all living members today',
        dotClass: 'bg-[#6366f1]',
        description:
          'Starts when this group began splitting into its modern branches (the purple date on the top-right) and continues to Today. Every living family, genus, and species inside this group diversified during this purple span. For a single species, there is no purple segment because it is already at Today.',
      },
    ],
  },
  {
    id: 'geologic-timescale',
    title: 'Geologic Timescale',
    category: 'Phylogenetics',
    shortSummary: 'Periods, Eras, and Eons across Earth’s 4.2-billion-year timeline.',
    summary:
      'Divides Earth’s 4.2-billion-year history into nested intervals—Eons, Eras, and Periods—following the International Commission on Stratigraphy (ICS) color standard.',
    details: [
      'Eras are shown by default so the timeline stays compact. You can toggle Periods, Eras, and Eons below or directly from any timeline widget; clicking any colored segment opens its geological detail panel.',
    ],
    compositionItems: [
      {
        label: 'Periods — Fine-grained chapters (Cambrian, Jurassic, Cretaceous…)',
        dotClass: 'bg-[#34b2c9]',
        geoKind: 'Period',
        description:
          'Subdivisions within each Era (tens of millions of years each), marking major evolutionary radiations and extinction events such as the Cambrian explosion, Jurassic, and Cretaceous.',
      },
      {
        label: 'Eras — Major chapters of life (default)',
        dotClass: 'bg-[#99c08d]',
        geoKind: 'Era',
        description:
          'Broad intervals within Eons—such as Paleoproterozoic, Mesoproterozoic, Neoproterozoic, Paleozoic, Mesozoic, and Cenozoic—shown by default.',
      },
      {
        label: 'Eons — Longest planetary spans (billions of years)',
        dotClass: 'bg-[#f0047f]',
        geoKind: 'Eon',
        description:
          'The four largest intervals of Earth’s history: Hadean, Archean, Proterozoic, and Phanerozoic.',
      },
    ],
  },
  {
    id: 'biomass',
    title: 'Earth Biomass (Gt C)',
    category: 'Global Ecology',
    shortSummary: 'Distribution of ~550 gigatons of carbon across all living organisms on Earth.',
    summary:
      'Total global biomass is estimated at ~550 gigatons of carbon (Gt C) across all domains of life (Bar-On et al., 2018, PNAS).',
    details: [
      'Terrestrial plants dominate Earth’s living carbon at ~450 Gt C (~82%), followed by bacteria (~70 Gt C, ~13%, mostly in deep subsurface aquifers and sediments), fungi (~12 Gt C), archaea (~7 Gt C), and protists (~4 Gt C).',
      'All animals combined account for only ~2 Gt C (~0.36% of total biomass), led by arthropods (~1.2 Gt C) and fish (~0.7 Gt C). Humans (~0.06 Gt C) and domesticated livestock (~0.1 Gt C) outweigh all wild mammals (~0.007 Gt C) by more than 20-fold.',
    ],
    examples: [
      { label: 'Plants (Viridiplantae)', value: '~450 Gt C', note: '~82% of Earth biomass' },
      { label: 'Bacteria', value: '~70 Gt C', note: '~13% (mostly deep subsurface)' },
      { label: 'Animals (Metazoa)', value: '~2 Gt C', note: '~0.36% of Earth biomass' },
      { label: 'Homo sapiens', value: '~0.06 Gt C', note: 'vs ~0.007 Gt C wild mammals' },
    ],
  },
  {
    id: 'body-size',
    title: 'Individual Body Size & Volume',
    category: 'Organismal Biology',
    shortSummary:
      'Linear body length (m), mass (g), and biovolume (m³) across 10 orders of magnitude.',
    summary:
      'Physical dimensions of an individual organism—characteristic length (m), width or diameter (m), body mass (g), and biovolume (m³)—spanning from 20 nm viruses to 100 m redwoods.',
    details: [
      'When only body mass is reported (e.g. mammals, birds, reptiles, or fish), biovolume is estimated assuming living-tissue density ≈ 1 g/cm³ (1 kg ≈ 1 L = 10⁻³ m³). When only cell dimensions are reported (e.g. bacteria, archaea, or protists), biovolume is derived from standard geometric approximations (rods, spheres, or ellipsoids).',
      'Badges indicate whether a value comes from a direct species-level measurement or a genus/family-level median estimate when species-specific measurements are unavailable.',
    ],
    examples: [
      { label: 'Typical virus', value: '20 – 300 nm', note: '~10⁻²³ – 10⁻²⁰ m³' },
      { label: 'Escherichia coli', value: '~2 µm', note: '~1 µm³ (~1 pg)' },
      { label: 'Drosophila melanogaster', value: '~2.5 mm', note: '~1 mg (~1 mm³)' },
      { label: 'Homo sapiens', value: '~1.7 m', note: '~62–70 kg (~65 L)' },
      { label: 'Sequoia sempervirens', value: '~100 m', note: 'Tallest living trees' },
    ],
  },
  {
    id: 'species-range',
    title: 'Species Range & Distribution',
    category: 'Biogeography',
    shortSummary:
      'Where a species lives: expert range polygons and georeferenced occurrence records.',
    summary:
      'Geographic distribution of a species, combining expert extent-of-occurrence polygons (where populations are known or expected to live) with georeferenced occurrence records, distinguishing native, reintroduced, introduced, and seasonal ranges.',
    details: [
      'When multiple datasets cover the same species, native range polygons are merged (union) while retaining per-feature provenance.',
      'Occurrence records are de-duplicated and thinned for display; reported range areas use the WGS84 spherical area of native polygons.',
    ],
    examples: [
      { label: 'Homo sapiens', value: 'Global', note: 'Cosmopolitan distribution' },
      { label: 'Panthera tigris', value: '~1.2M km²', note: 'Fragmented native range' },
      { label: 'Single-island endemic', value: '<1,000 km²', note: 'Restricted to one island' },
    ],
  },
  {
    id: '3d-models',
    title: '3D Organism & Scale Models',
    category: 'Visuals & Scale',
    shortSummary:
      'Normalized exact-species silhouettes and scale reference models in the 3D comparison viewer.',
    summary:
      'Curated low-poly and photogrammetry .glb models (95 exact-species organism models plus 9 organism scale references and 5 Earth biomass references) rendered in a stylized Three.js toon scene.',
    details: [
      'All taxon models are matched strictly by exact NCBI species_taxid (no genus or family fallbacks) and scaled to each species’ measured body_length_m.',
      'Every .glb is pre-normalized (feet/base at y = 0, longest axis = 1.0, uncompressed geometry) with full author and licence provenance (CC0 1.0, CC BY, or Creazilla Open License).',
    ],
    examples: [
      {
        label: 'Exact-species 3D models',
        value: '95 species',
        note: 'Animals, plants, molluscs & insects',
      },
      {
        label: 'Organism scale references',
        value: '9 references',
        note: '100 nm virus to 85 m sequoia',
      },
      { label: 'Biomass scale references', value: '5 references', note: '1.7 m person to country' },
    ],
  },
  {
    id: 'lifespan',
    title: 'Maximum Lifespan',
    category: 'Organism Traits',
    shortSummary: 'Maximum recorded longevity (years) across 26,204 animal species.',
    summary:
      'Maximum recorded lifespan in years compiled primarily from AnAge (Build 14) with supplementary species-level records from Wikidata and English Wikipedia.',
    details: [
      'When an exact species record is unavailable in AnAge 14, longevity is propagated from the nearest taxonomic median (genus, family, order, or class) and tagged with its exact lifespan_basis.',
      'Shown on a logarithmic scale from 1 day to 500 years alongside familiar benchmarks (mouse 4 yr, dog 24 yr, human 122 yr).',
    ],
    examples: [
      { label: 'Drosophila melanogaster', value: '~50 d', note: 'Short-lived model insect' },
      { label: 'Mus musculus (Mouse)', value: '4 yr', note: 'AnAge 14 maximum longevity' },
      { label: 'Homo sapiens (Human)', value: '122.5 yr', note: 'Longest verified human' },
      { label: 'Somniosus microcephalus', value: '392 yr', note: 'Greenland shark' },
    ],
  },
  {
    id: 'data-sources',
    title: 'Data Sources & References',
    category: 'Reference',
    shortSummary:
      'All primary databases, trait syntheses, genome portals, and imported datapoint counts.',
    summary:
      'Complete provenance for the 103,642 sequenced species in Tree of Life—linking each topic reference page and reporting how many datapoints were imported from every database and trait synthesis.',
    details: [
      'Each domain combines authoritative primary archives (NCBI RefSeq & Taxonomy, TimeTree 5, Open Tree of Life) with peer-reviewed trait, biomass, and biogeography syntheses.',
      'Select any topic page below to inspect domain-specific methodology, or browse the per-reference import counts.',
    ],
  },
]
