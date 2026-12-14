# Tree of Life

An interactive explorer for **103,642 species** across all four domains of life—combining **99,168 sequenced genomes**, **103,526 individual organism size & volume records (99.9%)**, **26,204 maximum lifespan estimates**, **4,702 species-level biomass estimates**, **4,690 species habitat range maps**, **95 curated exact-species 3D models**, an evolutionary phylogram, and Earth's carbon biomass flow—running **100% in your browser** with sharded SQLite WebAssembly.

**Live Demo:** [select.github.io/tree-of-life](https://select.github.io/tree-of-life/) · **[Interactive Data Sources & Citations](https://select.github.io/tree-of-life/?glossary=data-sources)**

<p align="center">
  <img src="./docs/screenshots/tree-of-life-overview.png" alt="Evolutionary Phylogram, Histograms & Genome Explorer" width="100%" />
</p>

<p align="center">
  <img src="./docs/screenshots/tree-of-life-dark.png" alt="Dark Mode — Mammalia Biomass Flow & Clade Detail Panel" width="49%" />
  <img src="./docs/screenshots/tree-of-life-biomass.png" alt="Earth Biomass Flow & Landmark Species" width="49%" />
</p>

## Features

- **Evolutionary Phylogram & Geological Timescale** — Interactive rectangular phylogram spanning 4.2 billion years of evolution (Open Tree of Life topology anchored to TimeTree 5 divergence ages) with toggleable ICS geological **Periods**, **Eras**, and **Eons**.
- **Earth Biomass Flow** — Interactive Sankey-style biomass flow showing how Earth's ~550 Gt C is distributed across Bacteria, Archaea, Viruses, Plants, Fungi, Protists, and Animals (with `Sqrt`, `Linear`, and `Log` scale modes and deep clade expansion).
- **Virtual-Scrolling Species Table (103,642 Species)** — Instant sorting and filtering across **99,168 sequenced genomes** (Bacteria `80,466`, Viruses `14,845`, Eukaryota `2,442`, Archaea `1,415`), **103,526 organism size/volume records**, **26,204 maximum lifespan estimates**, **4,702 species-level biomass estimates**, **4,690 habitat ranges**, and **95 3D models**, with stacked genome-composition bars, GC %, global biomass, body length, volume, and lifespan progress bars.
- **Brushable Multi-Range Histograms** — Drag-select one or more ranges across **Genome Size**, **Protein-Coding Share**, **Gene Density**, **GC Content**, **Species Biomass**, **Body Length**, and **Lifespan** to cross-filter the entire dataset in real time.
- **Individual Organism Size, Mass, Volume & 3D Scale Viewer** — Physical dimensions spanning 10 orders of magnitude (`13 nm` viruses to `49 m` trees & `25 m` blue whales) across **103,526 species (99.9%)**, with species-level and clade-level scale rulers plus an interactive Three.js 3D comparison scene featuring **95 exact-species `.glb` models** and **14 scale references**.
- **Maximum Lifespan & Longevity** — Dedicated species and clade **Longevity** cards (`1 day` to `500 yr` log-scale ruler) backed by **26,204 species** from AnAge Build 14, Wikidata, and Wikipedia with full taxonomic basis provenance (`species`, `genus`, `family`, `order`, `class`).
- **Species Habitat & Distribution Maps** — **4,690 species** with native/present-natural geographic ranges (PHYLACINE 1.2, Kew WCVP/TDWG, GBIF & OBIS) rendered on a Natural Earth 2D equal-area map and interactive 3D globe.
- **Editorial Species & Clade Stories & Glossary** — Slide-over detail panels with Wikipedia summaries & imagery (`103,588` links, `6,280` exact species articles), evolutionary stem/crown timelines, genome composition breakdowns, browser-streamed RefSeq gene-length histograms, and a built-in **Glossary** with per-source provenance.
- **URL-Synced Deep Links & Dark Mode** — Shareable URLs for any clade, species, sort order, histogram selection, or glossary topic, with automatic responsive column collapsing and light/dark themes.

## Architecture

Tree of Life ships as a **pure static site** on GitHub Pages (`nuxt generate`) with zero backend servers. The source SQLite database is losslessly trimmed, pre-aggregated, and split into a lightweight `bootstrap.json` + 5 gzipped SQLite shards (`9.85 MB` gzipped total) that load lazily inside a dedicated Web Worker using `@sqlite.org/sqlite-wasm` (`:memory:` + `sqlite3_deserialize`) and the browser **Cache API**—no `COOP`/`COEP` headers required.

```mermaid
flowchart TB
    subgraph UI["Main Thread (Nuxt 4 / Vue 3)"]
        Tree["Phylogram & Biomass Flow"]
        Hist["Brushable Histograms"]
        Table["Virtual Species Table"]
        Panel["Species / Clade / Glossary Panels · 3D & Maps"]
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
        ShardGz["species-*.db.gz (135.8 KB – 6.53 MB)"]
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
- [`docs/habitats.md`](./docs/habitats.md) — Species geographic range pipeline (PHYLACINE 1.2, Kew WCVP/TDWG, GBIF/OBIS)

## Data Sources & Citations

Explore all primary archives, trait syntheses, and exact imported datapoint counts directly in the app's **[Data Sources & References](https://select.github.io/tree-of-life/?glossary=data-sources)** page, or read the full bibliography in **[`docs/data-sources.md`](./docs/data-sources.md)**:

- **[Genomes & Taxonomy](https://select.github.io/tree-of-life/?glossary=genome-size)**: [NCBI RefSeq & Taxonomy](https://www.ncbi.nlm.nih.gov/refseq/) (O'Leary et al. 2016; Schoch et al. 2020), live-streamed RefSeq feature tables, plus 11 linked specialist genome portals (GoaT, GTDB, Ensembl, UCSC, GenomeArk, Darwin Tree of Life, ENA, MycoCosm, Phytozome, BV-BRC, NCBI Datasets).
- **[Phylogeny & Geological Timescale](https://select.github.io/tree-of-life/?glossary=evolutionary-timeline)**: [Open Tree of Life](https://opentreeoflife.org) (Hinchliff et al. 2015), [TimeTree 5](https://timetree.org) (Kumar et al. 2022), [ICS International Chronostratigraphic Chart](https://stratigraphy.org/chart), and [iTOL v6](https://itol.embl.de) (Letunic & Bork 2024).
- **[Earth & Species Biomass (9 studies)](https://select.github.io/tree-of-life/?glossary=biomass)**: Bar-On et al. (2018), Greenspoon et al. (2023), Magnabosco et al. (2018), Hatton et al. (2021), Rosenberg et al. (2023), van den Hoogen et al. (2019), Schultheiss et al. (2022), Atkinson et al. (2009), and Signore Galilei (2026).
- **[Individual Size, Mass & Volume (103,526 species)](https://select.github.io/tree-of-life/?glossary=body-size)**: Madin et al. (2020), ViralZone/ICTV, COMBINE (2021), FungalTraits (2020), FishBase, Rainford et al. (2016), GIFT (2020), AVONET (2022), BioNumbers/BNID, ReptTraits (2024), WoRMS, AmphiBIO (2017), Wikipedia, AnAge 14, and Wikidata.
- **[Longevity & Maximum Lifespan (26,204 species)](https://select.github.io/tree-of-life/?glossary=lifespan)**: AnAge (Build 14; Tacutu et al. 2018), Wikidata (`P2250`), and English Wikipedia.
- **[Species Ranges & Habitats (4,690 species)](https://select.github.io/tree-of-life/?glossary=species-range)**: PHYLACINE 1.2 (Faurby et al. 2018), Kew WCVP / TDWG (Govaerts et al. 2021), GBIF & OBIS, and Natural Earth 110m basemap.
- **[3D Organism & Scale Models (95 species + 14 refs)](https://select.github.io/tree-of-life/?glossary=3d-models)**: Curated `.glb` models from Sketchfab (`33`), Poly Pizza (`27` + `10` scale refs), Creazilla (`24`), Quaternius Showcase (`9`), and Smithsonian 3D (`2`).
- **Encyclopedic Metadata & Imagery (103,588 links)**: [Wikipedia REST API](https://en.wikipedia.org) & Wikimedia Commons (CC BY-SA) and [Wikidata](https://www.wikidata.org) (CC0).

## Tech Stack

- [Nuxt 4](https://nuxt.com/) & [Vue 3](https://vuejs.org/) (static SPA via `nuxt generate`)
- [@sqlite.org/sqlite-wasm](https://sqlite.org/wasm) in a dedicated Web Worker
- [Three.js](https://threejs.org/) for 3D organism scale comparisons & habitat globes
- [UnoCSS](https://unocss.dev/) & [Iconify](https://iconify.design/)
- [d3-hierarchy](https://d3js.org/d3-hierarchy), [topojson-client](https://github.com/topojson/topojson-client) & [VueUse](https://vueuse.org/)
- [oxlint](https://oxc.rs/) & [oxfmt](https://oxc.rs/) for fast linting and formatting

## Setup & Development

```bash
# Install dependencies (automatically stages SQLite WASM assets)
pnpm install

# Start the local development server
pnpm dev

# Fast format + lint + typecheck (~7s)
pnpm check

# Production build check (outputs to /tmp/tree-of-life-build and cleans up)
pnpm build:check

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
│   ├── components/         # Phylogram, BiomassFlow, Histograms, Size/Lifespan/Habitat Cards, 3D Viewer, Detail Panels
│   ├── composables/        # useGenomesDb, useSpeciesHabitat, useWikipediaSummary, useGlossary, ...
│   ├── layouts/            # Responsive 3-pane explorer shell & header navigation
│   ├── pages/              # Main explorer (index.vue)
│   ├── utils/              # dataSources.ts, taxaModels.ts, scaleReferences.ts, glossary.ts, geology.ts, stories
│   └── workers/            # genomes.worker.ts (SQLite WASM + lazy shard ATTACH)
├── shared/
│   ├── types/              # Shared TypeScript interfaces (genomes.ts, worker.ts)
│   └── utils/              # Pure SQL builders, 3D/geo species lists, histogram binning (speciesSql.ts)
├── scripts/                # Shard builder, phylo backbone builder, organism size & habitat builders
├── public/
│   ├── db/                 # Generated bootstrap.json & gzipped SQLite shards
│   ├── habitats/           # Per-species WGS84 habitat range JSONs
│   ├── models/             # Normalized .glb organism & scale reference models
│   └── sqlite-wasm/        # Staged SQLite WASM runtime assets
└── docs/                   # Architecture plans, data sources & screenshots
```
