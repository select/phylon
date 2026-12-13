# Organism Size: Eukaryote Coverage Pass & Table / Side-Panel UI Integration Plan

## 1. Overview

Building on the initial organism size enrichment (`82,911 / 103,642` species = `80.0%`, `docs/organism-size-plan.md`), this plan covers two coordinated upgrades:

1. **Eukaryote Size Coverage Pass** — close the coverage gaps in **Fish (`305+` spp.)**, **Reptiles & Amphibians (`~113` spp.)**, **Plants (`225` spp.)**, **Fungi (`668` spp.)**, **Invertebrates (`534` spp.)**, and **Protists (`126` spp.)**, bringing overall Eukaryota coverage from ~68% to **>90%**.
2. **Table, Histogram, Tooltip & Side-Panel UI Integration** — expose physical length, mass, and volume consistently across the species table (`app/pages/index.vue`), log₁₀ histogram filter, hover preview tooltip (`UnifiedPreviewTooltip.vue`), `SpeciesDetailPanel.vue`, and clade-level physical scale summaries in `TaxonDetailPanel.vue`.

---

## 2. Phase 1 — Eukaryote Coverage Pass (`scripts/enrich-organism-size.ts`)

Extend `scripts/enrich-organism-size.ts` (keeping all downloads cached under `data/size-sources/` and preserving priority `'species' > 'genus' > 'family'`):

### 2.1 Bugfix from Pass 1

- Only write `size_source` / `size_basis` when at least one numeric field (`body_length_m`, `body_width_m`, `body_mass_g`, `body_volume_m3`) is non-null (cleans up 14 null-metric Wikidata rows from Pass 1).

### 2.2 Additional Open Datasets by Sparse Clade

| Target Group in `genomes.db`                                                                                                                       | Rows Unmatched | Open Source to Add                                                                                                                                                                                                                                                | Matching Strategy                                                                                                                                                                                        | Expected Lift               |
| -------------------------------------------------------------------------------------------------------------------------------------------------- | -------------: | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- |
| **Fish** (`Actinopteri` 305, `Chondrichthyes` 25, jawless 8)                                                                                       |           ~329 | **FishBase** open Parquet/CSV (`species` table via HuggingFace `cboettig/fishbase` or GitHub `rfishbase` / FishBase snapshot)                                                                                                                                     | `scientific_name` exact match (`Length` cm → `body_length_m`, `Weight` g → `body_mass_g` & `body_volume_m3`, fallback allometry $W = 0.01 \cdot L_{\text{cm}}^3$ when only length exists) + genus median | **+280–310 spp. (~90%+)**   |
| **Amphibians & Reptiles** (`Amphibia` 39, `Lepidosauria` 47, turtles/crocs 27)                                                                     |           ~108 | **AmphiBIO** (Oliveira et al. 2017, Figshare CSV: `Body_size_mm`) + **Feldman et al. (2016) / Meiri (2018)** Reptile body mass & SVL CSV                                                                                                                          | `scientific_name` match + genus median                                                                                                                                                                   | **+90–105 spp. (~85–95%)**  |
| **Plants** (`Magnoliopsida` 200, `Pinopsida` 7, ferns/mosses/algae 18)                                                                             |           ~221 | **Díaz et al. (2016) _Nature_** global plant spectrum CSV (`plant_height_m`) + **Wikidata SPARQL** querying by `wdt:P225` (taxon name) _and_ `wdt:P685` (NCBI taxid) for `P2048` (height)                                                                         | `scientific_name` + genus median fallback                                                                                                                                                                | **+160–200 spp. (~75–90%)** |
| **Fungi** (`Eurotiomycetes` 171, `Sordariomycetes` 146, `Dothideomycetes` 71, `Pichiomycetes` 47, `Agaricomycetes` 40, `Saccharomycetes` 33, etc.) |           ~667 | **FungalTraits** (Põlme et al. 2020) / **Aguilar-Trigueros** fungal spore/cell dimensions + curated family/class yeast-cell & spore/fruiting-body lookup table (clearly marked `size_basis = 'family'` / `'genus'`)                                               | Genus match from FungalTraits, then class/family typical cell/spore size                                                                                                                                 | **+500–620 spp. (~75–93%)** |
| **Invertebrates** (`Insecta` 340, `Arachnida` 32, `Bivalvia` 20, `Malacostraca` 19, `Anthozoa` 19, etc.)                                           |           ~530 | **Rainford et al. (2016)** insect family body-length CSV (open Dryad/GitHub) + **WoRMS REST API** (cached JSON for marine invertebrates) + Wikidata `P225` name queries                                                                                           | Species match first, then family-level median (`size_basis = 'family'`) for insects/arachnids/bivalves                                                                                                   | **+380–460 spp. (~75–88%)** |
| **Protozoa / Protists** (`Aconoidasida` 30, `Kinetoplastea` 21, `Conoidasida` 21, ciliates, diatoms, etc.)                                         |           ~126 | Curated protist cell-size & biovolume table by genus/family/class (e.g., _Plasmodium_, _Trypanosoma_, _Leishmania_, _Toxoplasma_, _Paramecium_, _Tetrahymena_, _Dictyostelium_, diatoms, dinoflagellates — sourced from **Nordic Microalgae / PhytoBase / BNID**) | Genus & family match (`size_basis = 'genus' \| 'family'`)                                                                                                                                                | **+95–115 spp. (~75–90%)**  |

After running `scripts/enrich-organism-size.ts`, re-run `scripts/build-db-shards.ts` to regenerate `public/db/*.db.gz` and `public/db/bootstrap.json`.

---

## 3. Phase 2 — UI Integration in Table, Histograms & Side Panels

Follow the exact architecture already used for `biomass` (`BiomassCard.vue`, `biomassRanges`, `SPECIES_SORT_KEYS`, `TaxonDetailPanel.vue`, `UnifiedPreviewTooltip.vue`).

### 3.1 Shared Types, SQL & Worker (`shared/` + `app/workers/genomes.worker.ts`)

1. **`shared/types/genomes.ts`**:
   - Add `'body_length'` and `'body_volume'` to `SPECIES_SORT_KEYS`.
   - Add `bodyLength: HistogramData` to `HistogramsResponse`.
   - Extend `TaxonDetailResponse.stats` with clade physical-size aggregates:
     ```ts
     sizedSpecies: number
     minBodyLengthM: number | null
     maxBodyLengthM: number | null
     medianBodyLengthM: number | null
     minBodyVolumeM3: number | null
     maxBodyVolumeM3: number | null
     medianBodyVolumeM3: number | null
     ```
2. **`shared/utils/speciesSql.ts`**:
   - Add `'body_length'` (`body_length_m`) and `'body_volume'` (`body_volume_m3`) to `SORT_SQL`, `NOT_NULL_COLUMN_SQL`, and `SpeciesMetricRow`.
   - Add `bodyLengthRanges?: NumericRange[]` to `HistogramFilterParams` and `buildSpeciesWhereClause`.
   - Compute `bodyLength` log₁₀ histogram in `computeHistogramsFromRows` (domain `1e-8 m` to `1e2 m`, 28 bins, matching `biomass`).
3. **`app/workers/genomes.worker.ts`**:
   - Parse `params.bodyLengthRanges` in `handleSpecies`, `handleSpeciesIds`, and `handleHistograms`.
   - In `handleTaxonDetail`, select `body_length_m, body_volume_m3` alongside genome metrics and compute `sizedSpecies`, `min/median/max` for both `body_length_m` and `body_volume_m3`.

### 3.2 Reusable Side-Panel Card (`app/components/OrganismSizeCard.vue`)

Extract the size widget currently inline in `SpeciesDetailPanel.vue` into a shared component `app/components/OrganismSizeCard.vue` (mirroring `BiomassCard.vue`, Iconify icons only — zero emojis) with two clean modes:

- **Species mode** (used in `SpeciesDetailPanel.vue`):
  - Metric grid: **Length** (`i-mdi-ruler`), **Width** (`i-mdi-arrow-left-right`, when present), **Mass** (`i-mdi-weight`), **Volume** (`i-mdi-cube-outline`).
  - **Log₁₀ Size Ruler** (`10 nm` virus → `1 µm` bacterium → `1 mm` nematode → `1 m` human → `100 m` redwood) with a single blue marker dot positioned at `log10(body_length_m)`.
  - Provenance pill: `Species measurement` / `Genus estimate` / `Family estimate` + human-readable source citation (e.g., `Madin et al. 2020`, `COMBINE 2021`, `FishBase`, `AVONET 2022`, `ViralZone / ICTV`).
  - Optional glossary info button linking to `'body-size'`.
- **Clade mode** (used in `TaxonDetailPanel.vue`):
  - Header meta: `sizedSpecies / sequencedSpecies` species with size data.
  - Summary pills: **Median Length**, **Length Span** (`min – max`), **Median Volume** (and volume span).
  - **Log₁₀ Size Ruler** showing a **highlighted horizontal span bar** from `minBodyLengthM` to `maxBodyLengthM` plus a **median diamond marker** at `medianBodyLengthM` — instantly showing whether a clade spans 1 order of magnitude (e.g. _Aves_) or 9 orders of magnitude (e.g. _Eukaryota_!).

### 3.3 Side Panel Integration

1. **`app/components/SpeciesDetailPanel.vue`**:
   - Replace the inline Individual Size & Volume markup with `<OrganismSizeCard mode="species" ... />` inside its existing `StoryChapter`.
   - Add a concise 1-sentence editorial scale comparison via `buildSizeStory(species)` in `app/utils/speciesStory.ts` (comparing to intuitive benchmarks: virus `100 nm`, _E. coli_ `2 µm`, grain of sand `1 mm`, human `1.7 m`, blue whale `25 m`).
2. **`app/components/TaxonDetailPanel.vue`**:
   - Add `'size'` to the dynamic `StoryChapter` numeral sequence whenever `detail.stats.sizedSpecies > 0`.
   - Render `<StoryChapter :numeral="chapterNumeral('size')" title="Physical Scale" />` with `<OrganismSizeCard mode="clade" ... />`.
3. **`app/utils/glossary.ts`**:
   - Add `'body-size'` (`Individual Body Size & Volume`) to `GlossaryTermId` and `GLOSSARY_TERMS`, explaining linear length vs. biovolume, the ~1 g/cm³ living-tissue density conversion, and species vs. genus/family provenance badges.

### 3.4 Main Species Table, Histogram & Hover Tooltip (`app/pages/index.vue` + `UnifiedPreviewTooltip.vue`)

1. **Table Columns (`app/pages/index.vue`)**:
   - Add two toggleable, sortable columns alongside `Biomass`:
     - **`Body Length`** (`key: 'body_length'`, `i-mdi-ruler`): displays `formatPhysicalLength(row.body_length_m)` + a compact log₁₀ progress bar (`10 nm → 100 m`, indigo/blue accent). Shows a subtle `~` prefix when `size_basis !== 'species'` with tooltip explaining basis + source.
     - **`Volume`** (`key: 'body_volume'`, `i-mdi-cube-outline`): displays `formatPhysicalVolume(row.body_volume_m3)` with hover title showing `formatPhysicalMass(row.body_mass_g)`.
   - Add both to the column-visibility picker and `notNullColumns` filter support (plus URL query sync for `bodyLengthRanges`).
2. **Histogram Filter (`app/pages/index.vue`)**:
   - Add a brushable **`Body Length`** `<HistogramChart>` (`Log₁₀-spaced individual length (m)`, `glossary-term="body-size"`, wired to `bodyLengthRanges`) in the histogram strip so users can drag-filter e.g. _"all organisms between 1 µm and 10 µm"_ or _"all organisms > 1 m"_ and watch the table + genome-size histograms cross-filter live!
3. **Hover Preview Tooltip (`app/components/UnifiedPreviewTooltip.vue`)**:
   - Accept optional `bodyLengthM`, `bodyMassG`, `bodyVolumeM3`, `sizeBasis` props and pass them from `index.vue` when hovering table rows.
   - Render a clean compact row (`i-mdi-ruler` + `1.7 m · 70 kg · 70 L`) beneath the genome/biomass bars when available.

---

## 4. Parallel Workstream Split

```
Phase 1 (Data)
  └─ S1: scripts/enrich-organism-size.ts (FishBase, AmphiBIO, Reptiles, Díaz/Wikidata plants,
         FungalTraits, Rainford insects, WoRMS, Protists) + scripts/build-db-shards.ts
        │
Phase 2 (Parallelizable Code & UI)
  ├─ S2: Backend/Types — shared/types/genomes.ts, shared/utils/speciesSql.ts,
  │      app/workers/genomes.worker.ts, shared/types/worker.ts (if needed)
  └─ S3: UI — app/components/OrganismSizeCard.vue, SpeciesDetailPanel.vue,
         TaxonDetailPanel.vue, UnifiedPreviewTooltip.vue, app/pages/index.vue,
         app/utils/speciesStory.ts, app/utils/glossary.ts
        │
Phase 3 (Verification)
  └─ S4: Rebuild shards if bootstrap histograms changed + `pnpm check` + spot-check UI & DB
```

### Verification Checklist

- [ ] Overall Eukaryota size coverage rises from ~68% to **>85–90%** (Fish, Reptiles/Amphibians, Plants, Fungi, Invertebrates, Protists all populated with verified provenance).
- [ ] `public/db/*.db.gz` and `public/db/bootstrap.json` rebuilt with updated species sizes and `bodyLength` default histogram.
- [ ] Sorting by `Body Length` and `Volume` works across all 103k species; brushing the `Body Length` histogram cross-filters the table and other histograms.
- [ ] `SpeciesDetailPanel` and `TaxonDetailPanel` both render `<OrganismSizeCard>` cleanly in light and dark mode (species pin vs. clade min–median–max span).
- [ ] `pnpm check` (`oxfmt && oxlint && vue-tsc --noEmit`) passes with 0 errors.
