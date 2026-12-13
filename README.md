# Tree of Life

An interactive explorer for **103,642 species** across all four domains of life—combining **99,168 sequenced genomes**, **84,852 individual organism size & volume records**, **4,702 species-level biomass estimates**, an evolutionary phylogram, and Earth's carbon biomass flow—running **100% in your browser** with sharded SQLite WebAssembly.

**Live Demo:** [select.github.io/tree-of-life](https://select.github.io/tree-of-life/)

<p align="center">
  <img src="https://github.com/select/tree-of-life/blob/main/docs/screenshots/tree-of-life-overview.png?raw=true" alt="Evolutionary Phylogram, Histograms & Genome Explorer" width="100%" />
</p>

<p align="center">
  <img src="https://github.com/select/tree-of-life/blob/main/docs/screenshots/tree-of-life-dark.png?raw=true" alt="Dark Mode — Mammalia Biomass Flow & Clade Detail Panel" width="49%" />
  <img src="https://github.com/select/tree-of-life/blob/main/docs/screenshots/tree-of-life-biomass.png?raw=true" alt="Earth Biomass Flow & Landmark Species" width="49%" />
</p>

## Features

- **Evolutionary Phylogram & Geological Timescale** — Interactive rectangular phylogram spanning 4.2 billion years of evolution (Open Tree of Life topology anchored to TimeTree 5 divergence ages) with toggleable ICS geological **Periods**, **Eras**, and **Eons**.
- **Earth Biomass Flow** — Interactive Sankey-style biomass flow showing how Earth's ~550 Gt C is distributed across Bacteria, Archaea, Viruses, Plants, Fungi, Protists, and Animals (with `Sqrt`, `Linear`, and `Log` scale modes and deep clade expansion).
- **Virtual-Scrolling Species Table (103,642 Species)** — Instant sorting and filtering across **99,168 sequenced genomes** (Bacteria `80,466`, Viruses `14,845`, Eukaryota `2,442`, Archaea `1,415`), **4,702 species-level biomass estimates**, and **84,852 organism size/volume records**, with stacked genome-composition bars, GC %, global biomass, individual body length, and volume progress bars.
- **Brushable Multi-Range Histograms** — Drag-select one or more ranges across **Genome Size**, **Protein-Coding Share**, **Gene Density**, **GC Content**, **Species Biomass**, and **Body Length** to cross-filter the entire dataset in real time.
- **Individual Organism Size, Mass & Volume** — Physical dimensions spanning 10 orders of magnitude (`13 nm` viruses to `49 m` trees & `25 m` blue whales) across **84,852 species (81.9% overall, 95.7% of Eukaryota)**, with species-level pins and clade-level min–median–max scale rulers.
- **Editorial Species & Clade Stories** — Slide-over detail panels with Wikipedia summaries & imagery, evolutionary stem/crown timelines, genome composition breakdowns, browser-streamed RefSeq gene-length histograms, and a built-in **Glossary** with full peer-reviewed references.
- **URL-Synced Deep Links & Dark Mode** — Shareable URLs for any clade, species, sort order, or histogram selection, with automatic responsive column collapsing and light/dark themes.

## Architecture

Tree of Life ships as a **pure static site** on GitHub Pages (`nuxt generate`) with zero backend servers. The 69 MB source SQLite database is losslessly trimmed, pre-aggregated, and split into a lightweight `bootstrap.json` + 5 gzipped SQLite shards (`9.64 MB` gzipped total) that load lazily inside a dedicated Web Worker using `@sqlite.org/sqlite-wasm` (`:memory:` + `sqlite3_deserialize`) and the browser **Cache API**—no `COOP`/`COEP` headers required.

```mermaid
flowchart TB
    subgraph UI["Main Thread (Nuxt 4 / Vue 3)"]
        Tree["Phylogram & Biomass Flow"]
        Hist["Brushable Histograms"]
        Table["Virtual Species Table"]
        Panel["Species / Clade / Glossary Panels"]
        Comp["useGenomesDb Composable"]
    end

    subgraph Worker["Web Worker (genomes.worker.ts)"]
        Queue["FIFO Request Queue"]
        WASM["@sqlite.org/sqlite-wasm"]
        CoreDB["core.db (:memory:)<br/>phylo_nodes · taxa_nodes · portals"]
        Shards["ATTACH :memory: Domain Shards<br/>eukaryota · archaea · viruses · bacteria"]
        View["TEMP VIEW temp.species"]
    end

    subgraph Static["Static Assets (public/db/) + Cache API"]
        Boot["bootstrap.json<br/>Instant first paint & default histograms"]
        CoreGz["core.db.gz (1.36 MB)"]
        ShardGz["species-*.db.gz (134 KB – 6.36 MB)"]
    end

    Tree & Hist & Table & Panel --> Comp
    Comp -->|"Instant bootstrap"| Boot
    Comp -->|"postMessage()"| Queue
    Queue --> WASM
    WASM -->|"DecompressionStream + Cache API"| CoreGz & ShardGz
    CoreGz --> CoreDB
    ShardGz -->|"Lazy ATTACH by domain_mask"| Shards
    Shards --> View
    CoreDB <--> View
```

See the architecture & design docs under [`docs/`](./docs/):

- [`docs/browser-sqlite-plan.md`](./docs/browser-sqlite-plan.md) — Sharded SQLite WASM worker, lossless schema trimming, and static GitHub Pages deployment
- [`docs/biomass-flow-plan.md`](./docs/biomass-flow-plan.md) — Earth carbon biomass hierarchy, scaling modes, and citations
- [`docs/organism-size-plan.md`](./docs/organism-size-plan.md) & [`docs/organism-size-ui-and-eukaryotes-plan.md`](./docs/organism-size-ui-and-eukaryotes-plan.md) — Individual body length, mass, and biovolume enrichment pipeline & UI integration

## Data Sources & Citations

See **[`docs/data-sources.md`](./docs/data-sources.md)** for the complete bibliography with full citations, DOIs, coverage counts, and card-by-card attribution across all 5 categories:

- **Genomes & Taxonomy**: [NCBI RefSeq & Taxonomy](https://www.ncbi.nlm.nih.gov/refseq/) (O'Leary et al. 2016; Schoch et al. 2020), live-streamed RefSeq feature tables, plus 11 linked specialist genome portals (GoaT, GTDB, Ensembl, UCSC, GenomeArk, Darwin Tree of Life, ENA, MycoCosm, Phytozome, BV-BRC, NCBI Datasets).
- **Phylogeny & Geological Timescale**: [Open Tree of Life](https://opentreeoflife.org) (Hinchliff et al. 2015), [TimeTree 5](https://timetree.org) (Kumar et al. 2022), [ICS International Chronostratigraphic Chart](https://stratigraphy.org/chart), and [iTOL v6](https://itol.embl.de) (Letunic & Bork 2024).
- **Earth & Species Biomass (9 studies)**: Bar-On et al. (2018), Greenspoon et al. (2023), Magnabosco et al. (2018), Hatton et al. (2021), Rosenberg et al. (2023), van den Hoogen et al. (2019), Schultheiss et al. (2022), Atkinson et al. (2009), and Signore Galilei (2026).
- **Individual Size, Mass & Volume (13 datasets)**: Madin et al. (2020), ViralZone/ICTV, COMBINE (2021), FungalTraits (2020), FishBase, Rainford et al. (2016), GIFT (2020), AVONET (2022), BioNumbers/BNID, ReptTraits (2024), WoRMS, AmphiBIO (2017), and Wikidata (`P685`).
- **Encyclopedic Metadata & Imagery**: [Wikipedia REST API](https://en.wikipedia.org) & Wikimedia Commons (CC BY-SA) and [Wikidata](https://www.wikidata.org) (CC0).

## Tech Stack

- [Nuxt 4](https://nuxt.com/) & [Vue 3](https://vuejs.org/) (static SPA via `nuxt generate`)
- [@sqlite.org/sqlite-wasm](https://sqlite.org/wasm) in a dedicated Web Worker
- [UnoCSS](https://unocss.dev/) & [Iconify](https://iconify.design/)
- [d3-hierarchy](https://d3js.org/d3-hierarchy) & [VueUse](https://vueuse.org/)
- [oxlint](https://oxc.rs/) & [oxfmt](https://oxc.rs/) for fast linting and formatting

## Setup & Development

```bash
# Install dependencies (automatically stages SQLite WASM assets)
pnpm install

# Start the local development server
pnpm dev

# Fast format + lint + typecheck (~7s)
pnpm check

# Build static site for GitHub Pages
NUXT_APP_BASE_URL=/tree-of-life/ pnpm generate
```

### Rebuilding Data Shards (Local)

If you have the local source database (`data/genomes.db`, gitignored):

```bash
# Enrich species with individual organism size/mass/volume from open trait datasets
pnpm exec tsx scripts/enrich-organism-size.ts

# Rebuild public/db/bootstrap.json and all 5 gzipped SQLite shards
pnpm db:shards
```

## Project Structure

```
tree-of-life/
├── app/
│   ├── components/         # Phylogram, BiomassFlow, Histograms, OrganismSizeCard, Detail Panels
│   ├── composables/        # useGenomesDb, useSpeciesTree, useWikipediaSummary, useGlossary, ...
│   ├── layouts/            # Responsive 3-pane explorer shell & header navigation
│   ├── pages/              # Main explorer (index.vue)
│   ├── utils/              # Formatting, biomass & organism-size citations, geology, stories
│   └── workers/            # genomes.worker.ts (SQLite WASM + lazy shard ATTACH)
├── shared/
│   ├── types/              # Shared TypeScript interfaces (genomes.ts, worker.ts)
│   └── utils/              # Pure SQL builders & histogram binning (speciesSql.ts)
├── scripts/                # Shard builder, phylo backbone builder, organism size enricher
├── public/
│   ├── db/                 # Generated bootstrap.json & gzipped SQLite shards
│   └── sqlite-wasm/        # Staged SQLite WASM runtime assets
└── docs/                   # Architecture plans & screenshots
```
