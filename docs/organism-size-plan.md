# Individual Organism Size, Mass & Volume — Implementation Plan

## 1. Goal

Enrich `data/genomes.db` and the Tree of Life UI with **individual organism physical dimensions** (`length`, `width`, `mass`, and `volume`) across Bacteria, Archaea, Viruses, and Eukaryota, sourced exclusively from open, reproducible scientific datasets and built statically into the sharded browser SQLite databases (`public/db/*.db.gz`).

---

## 2. Unified Database Schema (`data/genomes.db` → `species`)

Add 6 nullable columns to `species` (idempotent `ALTER TABLE` if not already present):

| Column           | SQL Type | Units / Values                     | Description                                                                                                                                                                                                 |
| ---------------- | -------- | ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `body_length_m`  | `REAL`   | meters (`m`)                       | Characteristic linear dimension: capsid diameter/length (viruses), cell length (prokaryotes/protists), body/SVL length (animals), max height (plants). Spans ~10 orders of magnitude (`2e-8 m` to `1e2 m`). |
| `body_width_m`   | `REAL`   | meters (`m`)                       | Optional second dimension: cell diameter/width, capsid width, or wingspan where available.                                                                                                                  |
| `body_mass_g`    | `REAL`   | grams (`g`)                        | Typical adult individual wet mass (or cell mass derived from `volume * 1.05e6 g/m³` for microbes).                                                                                                          |
| `body_volume_m3` | `REAL`   | cubic meters (`m³`)                | Individual biovolume: computed geometrically from `(length, width, shape)` for microbes/viruses (sphere, capsule/rod, filament), or `body_mass_g * 1e-6` (~1 g/cm³ living tissue density) for animals.      |
| `size_basis`     | `TEXT`   | `'species' \| 'genus' \| 'family'` | Taxonomic level of the measurement so users always know direct measurements vs. genus/family estimates.                                                                                                     |
| `size_source`    | `TEXT`   | short citation key                 | Source identifier: `'madin-2020'`, `'combine-2021'`, `'avonet-2022'`, `'viralzone-ictv'`, `'wikidata'`, `'curated'`.                                                                                        |

> **Geometry formulas for microbes & viruses:**
>
> - **Coccus / sphere / icosahedral capsid** (`d = width ?? length`): $V = \frac{\pi}{6} d^3$
> - **Rod / bacillus / capsule** (`L = length`, `d = width`, `L >= d`): $V = \frac{\pi}{4} d^2 (L - d) + \frac{\pi}{6} d^3$
> - **Filament / helical / pleomorphic**: cylinder approximation $V = \frac{\pi}{4} d^2 L$
> - **Animal wet mass → volume**: $V\text{ (m}^3\text{)} = m\text{ (g)} \times 10^{-6}$ (tissue density $\approx 1.0\text{ g/cm}^3$)

---

## 3. Data Sources & Ingestion Pipeline (`scripts/enrich-organism-size.ts`)

Create a standalone, idempotent, resumable TypeScript script (`scripts/enrich-organism-size.ts`) that caches raw downloads under `data/size-sources/` (ensure `data/` remains gitignored) and enriches `data/genomes.db` in priority order (never overwriting a `'species'` measurement with a `'genus'`/`'family'` estimate):

1. **Bacteria & Archaea — Madin et al. (2020) _Scientific Data_**
   - Download `condensed_species_NCBI.csv` from `https://raw.githubusercontent.com/bacteria-archaea-traits/bacteria-archaea-traits/master/output/condensed_species_NCBI.csv` (or fallback release URL / Figshare if moved; verify HTTP 200 and inspect header columns dynamically).
   - Extract `species_tax_id`, `d1_lo`, `d1_up` (cell diameter in µm), `d2_lo`, `d2_up` (cell length in µm), `cell_shape`.
   - Join directly on `species_taxid` (`size_basis = 'species'`, `size_source = 'madin-2020'`).
   - Compute genus medians from matched rows and backfill unmatched Bacteria/Archaea species sharing the same `genus` (`size_basis = 'genus'`, `size_source = 'madin-2020'`).

2. **Mammals — COMBINE (Soria et al. 2021 _Ecology_) / PanTHERIA**
   - Download COMBINE `trait_data_imputed.csv` or `trait_data_reported.csv` (prefer reported, fallback to imputed for adult body mass `adult_mass_g` and head-body length `adult_body_length_mm`) from the public Figshare/GitHub mirror (or PanTHERIA `PanTHERIA_1-0_WR05_Aug2008.txt` from Ecological Archives if needed).
   - Match by normalized binomial `scientific_name` against `vertebrate_mammalian` rows (`size_basis = 'species'`, `size_source = 'combine-2021'` or `'pantheria'`).

3. **Birds — AVONET (Tobias et al. 2022 _Ecology Letters_)**
   - Download AVONET species trait CSV (`AVONET1_BirdLife.csv` or `AVONET2_eBird.csv` from public GitHub/Figshare mirror) if reachable; extract `Mass` (g) and `Wing.Length` / `Beak.Length_Culmen` + approximate body length.
   - Match by `scientific_name` (`size_basis = 'species'`, `size_source = 'avonet-2022'`).

4. **Viruses — ViralZone / ICTV Family-Level Virion Morphology Table**
   - Embed a verified lookup table of major viral families/orders (covering _Caudoviricetes_, _Myoviridae_, _Siphoviridae_, _Podoviridae_, _Autographiviridae_, _Microviridae_, _Inoviridae_, _Poxviridae_, _Herpesviridae_, _Orthoherpesviridae_, _Adenoviridae_, _Coronaviridae_, _Orthomyxoviridae_, _Paramyxoviridae_, _Filoviridae_, _Rhabdoviridae_, _Retroviridae_, _Flaviviridae_, _Picornaviridae_, _Parvoviridae_, _Papillomaviridae_, _Polyomaviridae_, _Reoviridae_, _Spinareoviridae_, _Sedoreoviridae_, _Togaviridae_, _Caliciviridae_, _Astroviridae_, _Hepadnaviridae_, _Circoviridae_, _Geminiviridae_, _Potyviridae_, _Virgaviridae_, _Tombusviridae_, _Bromoviridae_, _Baculoviridae_, _Mimiviridae_, _Phycodnaviridae_, _Iridoviridae_, _Nairoviridae_, _Hantaviridae_, _Peribunyaviridae_, _Arenaviridae_, _Picornavirales_, _Leviviricetes_, _Fiersviridae_, etc.) with verified capsid `length_nm`, `width_nm`, and `shape`.
   - Join via `species.family` (and fallback via `taxa_nodes` lineage for order/class like `Caudoviricetes`) with `size_basis = 'family'`, `size_source = 'viralzone-ictv'`.

5. **Cross-Domain Eukaryotes & Flagship Species — Wikidata SPARQL + Curated Landmarks**
   - Query Wikidata SPARQL (`https://query.wikidata.org/sparql`) in polite batches (e.g. 200 taxids/request, `User-Agent` header, 500 ms delay) for remaining unmatched Eukaryota (`plant`, `vertebrate_other`, `invertebrate`, `fungi`, `protozoa`) using `wdt:P685` (NCBI Taxon ID) to fetch `P2067` (mass), `P2048` (height), `P2043` (length), `P2049` (width), `P2050` (wingspan), normalizing units via `psn:` (SI normalized values in meters / kilograms!).
   - Include a small curated verification table (`size_source = 'curated'`) for key landmark & model organisms (_Homo sapiens_, _Mus musculus_, _Danio rerio_, _Drosophila melanogaster_, _Caenorhabditis elegans_, _Arabidopsis thaliana_, _Saccharomyces cerevisiae_, _Escherichia coli_, _Balaenoptera musculus_, _Sequoia sempervirens_, _Oryza sativa_, _Zea mays_) so flagship demos always have exact verified numbers.

6. **Coverage Report**
   - Print a clear summary table at the end of `scripts/enrich-organism-size.ts`: total matched species, % coverage per `ncbi_group`, breakdown by `size_basis` (`species` / `genus` / `family`), and min/max `body_length_m` and `body_volume_m3`.

---

## 4. Shard Build, Types & Worker Propagation

**Important:** Preserve all existing uncommitted changes in the working tree — only make minimal, targeted additions!

1. **`shared/types/genomes.ts`**:
   - Add `body_length_m`, `body_width_m`, `body_mass_g`, `body_volume_m3`, `size_basis`, `size_source` to `SpeciesRow`.
   - Add `'body_size'` (or `'body_length'`) to `SPECIES_SORT_KEYS` if adding table sorting.
2. **`shared/utils/speciesSql.ts`**:
   - Include the 6 new columns in `SPECIES_SELECT_COLUMNS` and map the sort key if added.
3. **`scripts/build-db-shards.ts`**:
   - Include the 6 new columns in `SourceSpeciesRow`, shard `CREATE TABLE species`, `INSERT`, and `bootstrap.json` species rows.
   - Re-run `pnpm exec tsx scripts/build-db-shards.ts` to regenerate `public/db/*.db.gz` and `public/db/bootstrap.json`.
4. **`app/workers/genomes.worker.ts`**:
   - Ensure `SELECT` projections and `SpeciesRow` mapping pass through the 6 new columns cleanly.

---

## 5. UI Presentation (`app/utils/format.ts` & `app/components/SpeciesDetailPanel.vue`)

1. **`app/utils/format.ts`**:
   - `formatPhysicalLength(meters: number | null | undefined): string` → auto-scales across `nm`, `µm`, `mm`, `cm`, `m`.
   - `formatPhysicalMass(grams: number | null | undefined): string` → auto-scales across `fg`, `pg`, `ng`, `µg`, `mg`, `g`, `kg`, `t`.
   - `formatPhysicalVolume(m3: number | null | undefined): string` → auto-scales across `nm³`, `µm³`, `mm³`, `cm³`, `L`, `m³`.
2. **`app/components/SpeciesDetailPanel.vue`**:
   - Add a clean **Individual Size & Volume** card (matching existing `BiomassCard.vue` / `EvolutionaryTimelineCard.vue` Notion-clean styling, Iconify icons only — zero emojis):
     - Shows Length, Width (if present), Mass (if present), and Volume.
     - Displays a compact **Log₁₀ Size Scale Bar** spanning `10 nm` (virus) → `1 µm` (bacterium) → `1 mm` (nematode) → `1 m` (human) → `100 m` (redwood) with a marker pin showing where this species sits.
     - Shows a subtle provenance pill (`Species-level` / `Genus estimate` / `Family estimate` + source name).

---

## 6. Verification Checklist

- [ ] `pnpm exec tsx scripts/enrich-organism-size.ts` completes cleanly and logs high coverage across Bacteria, Archaea, Viruses, Mammals, Birds, Plants, and Model Organisms.
- [ ] Spot-check `data/genomes.db` with `sqlite3` for _Homo sapiens_ (`9606`), _Escherichia coli_ (`562`), _Saccharomyces cerevisiae_ (`4932`), _SARS-CoV-2_ or a _Coronaviridae_ virus, and _Arabidopsis thaliana_ (`3702`).
- [ ] `pnpm exec tsx scripts/build-db-shards.ts` regenerates `public/db/*.db.gz` and `public/db/bootstrap.json` cleanly.
- [ ] `pnpm check` (`oxfmt && oxlint && vue-tsc --noEmit`) passes with 0 errors.
