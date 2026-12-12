# Browser SQLite & Static GitHub Pages Implementation Plan

## 1. Executive Summary

This plan migrates **Tree of Life** from a Node/Nitro server backed by `better-sqlite3` (`data/genomes.db`, **68.56 MB** raw) to a **100% static Nuxt site hosted on GitHub Pages**, querying sharded SQLite databases directly in the browser via **SQLite WASM** in a Web Worker.

Key outcomes:

- **Zero backend server** — deployed via `nuxt generate` + GitHub Actions to GitHub Pages, with full `app.baseURL` support (`/tree-of-life/` or custom domain `/`).
- **No COOP/COEP headers required** — follows the proven `:memory:` + `sqlite3_deserialize` + `Cache API` pattern from `~/Dev/movies-deluxe/`, which works on GitHub Pages without `SharedArrayBuffer` or OPFS sync handles.
- **91% smaller total transfer, 98.5% smaller initial load**:
  - Original `data/genomes.db`: **68.56 MB raw** (13.37 MB gzipped).
  - Initial `/` Life paint: **`bootstrap.json` (~25 KB gz)** + **`core.db.gz` (0.97 MB gz)** = **~1.00 MB**.
  - Clicking Eukaryota (`2759`), Archaea (`2157`), or Viruses (`10239`) lazy-loads only that domain shard (**89 KB – 718 KB gz**).
  - Full-dataset queries (all Life / Bacteria) lazy-load the remaining domain shards in parallel (**6.18 MB gz total** across all 5 DB files), cached permanently in the browser's **Cache API** (`0 B` on repeat visits).
- **100% feature parity** — virtual scrolling table, multi-range histograms, taxonomy/phylogeny trees, `search-paths`, taxon & species detail panels, NCBI gene-length histograms (via browser CORS fetch + `DecompressionStream`), species compare view, and URL query sync.

---

## 2. Reference Architecture from `~/Dev/movies-deluxe/`

Inspection of `~/Dev/movies-deluxe/` revealed a production-tested browser SQLite architecture for Nuxt 4 + GitHub Pages:

| Pattern in `movies-deluxe`             | Implementation                                                                                                                                                                                                                                                 | Adoption in `tree-of-life`                                                                                                                                               |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **SQLite WASM in Web Worker**          | `app/workers/database.worker.ts` with FIFO message queue (`handleMessage`), `sqlite3InitModule({ locateFile })`, `new sqlite.oo1.DB(':memory:')`, `sqlite3_malloc` + `sqlite3_deserialize(..., SQLITE_DESERIALIZE_FREEONCLOSE \| SQLITE_DESERIALIZE_READONLY)` | **Adopt directly**, but use official **`@sqlite.org/sqlite-wasm`** instead of `sqlite-wasm-vec` (no vector search needed; smaller WASM binary).                          |
| **Dynamic `ATTACH DATABASE` sharding** | `ATTACH DATABASE ':memory:' AS embeddings_db` + `sqlite3_deserialize(db.pointer, 'embeddings_db', pMem, ...)`                                                                                                                                                  | **Adopt and extend** to attach up to 4 domain shards (`sp_eukaryota`, `sp_archaea`, `sp_viruses`, `sp_bacteria`) on demand (SQLite supports 10 attached DBs by default). |
| **Gzip streaming + Cache API**         | Fetch `.db.gz`, inspect first 16 bytes for gzip (`0x1f 0x8b`) vs SQLite magic (`SQLite format 3\0`), decompress with `DecompressionStream('gzip')`, persist uncompressed bytes in `caches.open('...-vN')` with `ETag`/`Last-Modified` background revalidation. | **Adopt directly** under cache prefix `tree-of-life-db-v` (versioned by schema/manifest).                                                                                |
| **WASM asset staging**                 | `scripts/copy-sqlite-wasm.ts` run in `postinstall`, copying `sqlite3.wasm` and `sqlite3.js` into `public/sqlite-wasm/`.                                                                                                                                        | **Adopt directly**, adjusting source path to `node_modules/@sqlite.org/sqlite-wasm/sqlite-wasm/jswasm`.                                                                  |
| **Nuxt / Vite config**                 | `vite.optimizeDeps.exclude`, `vite.worker.format = 'es'`, SSR `?worker` stub Vite plugin, `nitro.routeRules` for `/**/*.wasm` MIME type.                                                                                                                       | **Adopt directly**, plus `app.baseURL` handling via `useRuntimeConfig().app.baseURL`.                                                                                    |
| **GitHub Pages deployment**            | `.github/workflows/deploy-to-pages.yml` running `pnpm generate` -> `actions/upload-pages-artifact` (`.output/public`) -> `actions/deploy-pages`.                                                                                                               | **Adopt directly**, adding `.nojekyll` and `NUXT_APP_BASE_URL` env var support.                                                                                          |

**Why `:memory:` + `sqlite3_deserialize` + Cache API beats OPFS / HTTP Range VFS here:**

1. GitHub Pages does not allow custom `COOP`/`COEP` headers, so OPFS `SharedArrayBuffer` / `Atomics.wait` is unavailable.
2. HTTP Range VFS (`sql.js-httpvfs`) issues dozens of sequential 4 KB range requests per recursive CTE (`WITH RECURSIVE clade`) or full-table histogram scan across 99k rows, resulting in multi-second latency on GitHub Pages.
3. In-memory deserialized SQLite shards run recursive CTEs, multi-range histogram scans, and 99k-row sorts in **<15 ms** in WASM, while domain sharding + gzip keeps network transfer to **0.97–6.18 MB**.

---

## 3. Audit of Current `tree-of-life` Repository

### 3.1 `data/genomes.db` Measured Breakdown

Measured directly from `data/genomes.db` (`71,897,088` bytes / **68.56 MB**, `page_size = 4096`, `page_count = 17,553`, `freelist_count = 9`, `13.37 MB` gzipped):

| Object                                 | Type  |    Rows | Raw Size | % of DB |
| -------------------------------------- | ----- | ------: | -------: | ------: |
| `species`                              | table |  99,168 | 46.92 MB |   68.4% |
| `taxa_nodes`                           | table | 124,671 |  8.84 MB |   12.9% |
| `idx_species_name`                     | index |       — |  3.14 MB |    4.6% |
| `idx_species_class`                    | index |       — |  2.23 MB |    3.3% |
| `idx_species_phylum`                   | index |       — |  2.09 MB |    3.0% |
| `idx_taxa_rank`                        | index |       — |  1.91 MB |    2.8% |
| `idx_species_domain`                   | index |       — |  1.66 MB |    2.4% |
| `idx_taxa_parent`                      | index |       — |  1.55 MB |    2.3% |
| `phylo_nodes`                          | table |   1,861 |  0.14 MB |    0.2% |
| `idx_phylo_taxid` + `idx_phylo_parent` | index |       — |  0.05 MB |    0.1% |
| `portals`                              | table |      11 | 0.004 MB |   <0.1% |

**`species` text column footprint (raw UTF-8 payload):**

- `ftp_path`: **8.20 MB** — **99,093 / 99,168 (99.92%)** match the deterministic formula `https://ftp.ncbi.nlm.nih.gov/genomes/all/{acc[0..2]}/{acc[4..6]}/{acc[7..9]}/{acc[10..12]}/{acc}_{assembly_name.replace(/ /g, '_')}/`; only **75 rows** differ!
- `ncbi_url`: **5.77 MB** — **99,168 / 99,168 (100.00%)** match `'https://www.ncbi.nlm.nih.gov/datasets/genome/' || best_accession || '/'`!
- Unused columns (`kingdom` 1.11 MB, `tax_order` 1.30 MB, `domain` 0.80 MB): **3.21 MB** — never selected by any endpoint (`domain` is derived from `ncbi_group` via `DOMAIN_SQL`).
- Active text columns: `scientific_name` (2.26 MB), `wikipedia_source` (1.67 MB), `best_accession` (1.42 MB), `genus` (1.39 MB), `class` (1.36 MB), `wikipedia_id` (1.23 MB), `phylum` (1.22 MB), `assembly_name` (1.20 MB), `family` (1.10 MB), `release_date` (0.95 MB), `assembly_level` (0.90 MB), `ncbi_group` (0.72 MB), `refseq_category` (0.54 MB).

**`species` distribution by canonical domain (`ncbi_group`):**

| Canonical Domain | `ncbi_group` values                                                                      |   Rows |  Share |
| ---------------- | ---------------------------------------------------------------------------------------- | -----: | -----: |
| `Bacteria`       | `bacteria`                                                                               | 80,466 | 81.14% |
| `Viruses`        | `viral`                                                                                  | 14,845 | 14.97% |
| `Eukaryota`      | `fungi`, `vertebrate_other`, `invertebrate`, `vertebrate_mammalian`, `plant`, `protozoa` |  2,442 |  2.46% |
| `Archaea`        | `archaea`                                                                                |  1,415 |  1.43% |

**`taxa_nodes` breakdown (124,671 rows):**

- `rank != 'species'`: **25,557 rows** (higher taxonomy: root, domains, kingdoms, phyla, classes, orders, families, genera, clades).
- `rank = 'species'`: **99,114 rows** — 100% exist in `species`; all have `species_count = 1`, `total_species_count = 1`, and non-null `age_mya` & `branch_length_mya`. Only **3 species** have sub-species children (`5741` _Giardia duodenalis_, `7719` _Ciona intestinalis_, `1986034` _Gequatrovirus G4_).
- 54 bacterial species in `species` are absent from `taxa_nodes`.

### 3.2 Server API Endpoints & Client Callers

| Endpoint                        | Client Callers                                                                                                                                | Purpose & Data Touched                                                                                                                                                                                       |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /api/species/ids`          | `app/pages/index.vue` (`useFetch`)                                                                                                            | Filtered + sorted `species_taxid[]`, `total`, `maxGenomeSize` (supports `q`, `domain`, `clade`, `excludeOutliers`, 6 multi-range histogram filters, 17 sort keys).                                           |
| `POST /api/species/batch`       | `app/pages/index.vue` (5 call sites: initial batch, virtual scroll window, tree select, landmark hover/click)                                 | Hydrate up to 500 `SpeciesRow`s by `species_taxid[]`. **Note:** existing bug on lines 383 & 419 expects `{ rows: SpeciesRow[] }` instead of `{ species: SpeciesRow[] }` — fix during migration.              |
| `GET /api/histograms`           | `app/pages/index.vue` (`useFetch`)                                                                                                            | 6 histograms (`genomeSize`, `codingGenePercent`, `estimatedGenomeGenePct`, `geneDensity`, `geneFootprint`, `gcContent`) with `selectedCount` overlay.                                                        |
| `GET /api/taxa`                 | `app/components/TaxonomyTreePanel.vue`, `app/components/TaxonToggle.vue`                                                                      | Load parent + children for `parent_taxid` (`mode=phylo\|taxonomy`, `simplified=1\|0`).                                                                                                                       |
| `GET /api/taxa/detail`          | `app/pages/index.vue`, `app/components/TaxonomyTreePanel.vue`, `app/components/TaxonDetailPanel.vue`, `app/components/SpeciesDetailPanel.vue` | Node metadata, ancestry breadcrumb, top 12 children, clade stats (min/max/median genome size, median GC, median genes, assembly level counts).                                                               |
| `GET /api/taxa/search-paths`    | `app/components/TaxonomyTreePanel.vue`                                                                                                        | Top 12 matching taxa/species by name or `best_accession` + ancestor `expandTaxids`.                                                                                                                          |
| `GET /api/summary`              | `app/components/TaxonDetailPanel.vue` (when `taxid === 1`)                                                                                    | Total species, domain counts, assembly level counts, `portals`.                                                                                                                                              |
| `GET /api/species-compare`      | `app/components/SpeciesCompare.vue` (`useFetch`)                                                                                              | Compare up to 25 species by `taxids` (defaults to 9 model organisms).                                                                                                                                        |
| `GET /api/species`              | `app/components/SpeciesCompare.vue`                                                                                                           | Typeahead search (`q`, `limit: 8`) to add species to comparison.                                                                                                                                             |
| `GET /api/species/gene-lengths` | `app/components/SpeciesDetailPanel.vue`                                                                                                       | Streams NCBI `*_feature_table.txt.gz` and bins gene lengths into 20 log10 bins. **Verified:** `https://ftp.ncbi.nlm.nih.gov` returns `Access-Control-Allow-Origin: *`, so this runs directly in the browser! |
| `GET /api/species/facets`       | _(unused in `app/`)_                                                                                                                          | Support in client service for completeness or deprecate cleanly.                                                                                                                                             |

External API calls that already run client-side (no changes needed):

- `https://en.wikipedia.org/api/rest_v1/page/summary/...` in `SpeciesDetailPanel.vue`, `TaxonDetailPanel.vue`, `GeoSpanDetailPanel.vue`.

---

## 4. Database Optimization & Sharding Design

### 4.1 Schema Optimizations (Lossless)

1. **Synthesize `ncbi_url` in SQL/JS**: drop the 5.77 MB `ncbi_url` column; compute `'https://www.ncbi.nlm.nih.gov/datasets/genome/' || best_accession || '/'` on read.
2. **Compress `ftp_path` via formula + 75-row override table**: drop the 8.20 MB `ftp_path` column; store only the 75 non-standard paths in `ftp_overrides(species_taxid INTEGER PRIMARY KEY, ftp_path TEXT NOT NULL)` (~5 KB in `core.db`).
3. **Drop unused `species` columns**: remove `kingdom`, `tax_order`, `domain` (3.21 MB raw).
4. **Move leaf species out of `taxa_nodes`**:
   - Keep `taxa_nodes` in `core.db` for `rank != 'species' OR child_count > 0` (**25,560 rows** instead of 124,671).
   - Store `parent_taxid INTEGER`, `age_mya REAL`, `branch_length_mya REAL` directly on each domain shard's `species` table.
5. **Precompute tree metadata in `core.db`**:
   - Add `child_count INTEGER NOT NULL` on `taxa_nodes` and `phylo_nodes` (eliminates correlated `COUNT(*)` subqueries).
   - Add `domain_mask INTEGER NOT NULL` bitmask on `taxa_nodes` and `phylo_nodes`:
     - `1` (`0b0001`) = `eukaryota`
     - `2` (`0b0010`) = `archaea`
     - `4` (`0b0100`) = `viruses`
     - `8` (`0b1000`) = `bacteria`
     - e.g. `root (1)` = `15`, `cellular organisms (131567)` = `11`, `Eukaryota (2759)` = `1`, `Homo (9605)` = `1`.
   - Allows O(1) shard routing before running any clade or tree query!
6. **Drop redundant indexes** (`idx_species_class`, `idx_species_phylum`, `idx_species_domain` — unused by `WHERE` clauses; keep only `idx_sp_parent` and `idx_sp_group` where needed), run `VACUUM`, and pre-compress every shard with `gzip -9`.

### 4.2 Concrete Shard Layout & Measured Byte Sizes

All sizes below were **measured empirically** by building and gzipping the shards from `data/genomes.db`:

| Artifact in `public/db/`  | Contents                                                                                                                                                                                                                                 |        Rows |     Raw Size | Gzipped Size | When Loaded                                     |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------: | -----------: | -----------: | ----------------------------------------------- |
| `bootstrap.json`          | Manifest (schema version, shard sizes/hashes), `SummaryResponse`, default `HistogramsResponse` (`excludeOutliers=false` & `true`), first 200 `SpeciesRow`s (`sort=name, dir=asc`), landmark species rows, default 9 `SpeciesCompareRow`s |           — |       ~95 KB |   **~25 KB** | Immediately on page load (before WASM finishes) |
| `core.db.gz`              | `phylo_nodes`, higher `taxa_nodes` (with `child_count`, `domain_mask`), `portals`, `ftp_overrides`, `meta`                                                                                                                               |      27,507 |      2.56 MB |  **0.97 MB** | On worker init (powers tree & clade routing)    |
| `species-archaea.db.gz`   | `species` (`ncbi_group = 'archaea'`)                                                                                                                                                                                                     |       1,415 |      0.33 MB |  **0.09 MB** | Lazy when `domain_mask & 2` needed              |
| `species-eukaryota.db.gz` | `species` (all Eukaryota `ncbi_group`s)                                                                                                                                                                                                  |       2,442 |      0.51 MB |  **0.20 MB** | Lazy when `domain_mask & 1` needed              |
| `species-viruses.db.gz`   | `species` (`ncbi_group = 'viral'`)                                                                                                                                                                                                       |      14,845 |      3.08 MB |  **0.72 MB** | Lazy when `domain_mask & 4` needed              |
| `species-bacteria.db.gz`  | `species` (`ncbi_group = 'bacteria'`)                                                                                                                                                                                                    |      80,466 |     17.85 MB |  **4.20 MB** | Lazy when `domain_mask & 8` needed              |
| **Total (all shards)**    | Complete database                                                                                                                                                                                                                        | **126,675** | **24.43 MB** |  **6.20 MB** | Only if user queries all Life or Bacteria       |

### 4.3 Dynamic Shard Attachment & Query Routing in the Worker

Inside `app/workers/genomes.worker.ts`:

1. `main` is always `core.db`.
2. Domain shards are attached lazily via:
   ```sql
   ATTACH DATABASE ':memory:' AS sp_eukaryota;
   ```
   followed by `sqlite3_deserialize(db.pointer, 'sp_eukaryota', pMem, len, len, FREEONCLOSE | READONLY)`.
3. After any shard attaches, the worker recreates a `TEMP VIEW` over currently attached shards:
   ```sql
   DROP VIEW IF EXISTS temp.species;
   CREATE TEMP VIEW temp.species AS
     SELECT * FROM sp_eukaryota.species
     UNION ALL SELECT * FROM sp_archaea.species ...;
   ```
   (Or queries only the exact attached schema(s) required for a single-domain clade!)
4. **Routing rules per user interaction**:
   - **Initial `/` Life view (no query params)**:
     - UI renders immediately from `bootstrap.json` (histograms, first 200 rows, landmark markers, summary).
     - Worker initializes SQLite WASM + `core.db.gz` (0.97 MB) in parallel so `TaxonomyTreePanel` is immediately interactive.
     - On first user interaction that needs full Life data (scroll past row 200, sort change, search, histogram brush, outlier toggle), worker fetches any unattached domain shards in parallel (HTTP/2 multiplexed) and caches them in `Cache API`.
   - **Deep link or clade click (`?clade=2759`, `?clade=9605`, `?domain=Eukaryota`)**:
     - Worker queries `SELECT domain_mask FROM taxa_nodes WHERE taxid = ?` (or `phylo_nodes`).
     - Attaches **only** the domain shard(s) indicated by `domain_mask` (e.g., Eukaryota = **204 KB gz**, Archaea = **89 KB gz**, Viruses = **718 KB gz**). Bacteria (4.20 MB gz) is **never downloaded**!
   - **Expanding a genus in `TaxonomyTreePanel`**:
     - `core.db` tells us `domain_mask` for that genus; worker attaches only that domain shard and unions higher `taxa_nodes` children with `sp_<domain>.species WHERE parent_taxid = ?`.
   - **`taxa/search-paths` & `species` search**:
     - Searches `core.db` (`phylo_nodes` + higher `taxa_nodes`) immediately; attaches all domain shards (if not already attached) to include species-level name & `best_accession` matches.
   - **Species Detail Panel (`gene-lengths`)**:
     - Look up `ftp_path` via `ftp_overrides` or deterministic formula from `best_accession` + `assembly_name`.
     - Fetch `https://ftp.ncbi.nlm.nih.gov/.../{dirName}_feature_table.txt.gz` directly in the browser (CORS verified: `Access-Control-Allow-Origin: *`), pipe through `DecompressionStream('gzip')`, stream-parse `gene` feature lines, compute the 20-bin log10 histogram, and cache the JSON result in `Cache API` (`tree-of-life-gene-lengths-v1`).
   - **`SpeciesCompare` default view**:
     - Default 9 taxids served instantly from `bootstrap.json`; adding a custom species via search attaches domain shards as needed.

### 4.4 Shard Generation Script (`scripts/build-db-shards.ts`)

Add `pnpm db:shards` (`tsx scripts/build-db-shards.ts`):

- Reads `data/genomes.db` (read-only via `better-sqlite3`).
- Validates source integrity (e.g., 100% `ncbi_url` formula match, counts).
- Builds `core.db`, `species-{archaea,eukaryota,viruses,bacteria}.db` in a temp dir, runs `VACUUM`, compresses each with `zlib.gzipSync(..., { level: 9 })` into `public/db/*.db.gz`.
- Generates `public/db/bootstrap.json` (including SHA-256 content hashes & byte sizes in `manifest` for cache busting).
- Prints a size summary table and exits non-zero if any row count or checksum assertion fails.

---

## 5. Static Site & GitHub Pages Hosting Architecture

### 5.1 Nuxt Configuration (`nuxt.config.ts`)

- **Static SPA rendering**: set `ssr: false` (all pages are interactive client-side views backed by SQLite WASM; the inline dark-mode script in `app.head.script` still runs before paint to prevent FOUC).
- **Dynamic `baseURL`**:
  ```ts
  app: {
    baseURL: process.env.NUXT_APP_BASE_URL || '/',
    head: { ... }
  }
  ```
  All client fetches to `public/db/*` and `public/sqlite-wasm/*` resolve via `const baseURL = useRuntimeConfig().app.baseURL` (normalized with trailing `/`).
- **Vite WASM & Worker config**:
  ```ts
  vite: {
    optimizeDeps: {
      exclude: ['@sqlite.org/sqlite-wasm'],
    },
    worker: {
      format: 'es',
    },
  }
  ```
- **Nitro static preset & WASM MIME type**:
  - `nitro.routeRules`: `'/**/*.wasm': { headers: { 'Content-Type': 'application/wasm' } }`.
  - Keep `ignore: ['.output', 'dist', 'data']`.
- **`/species` redirect**: `app/pages/species.vue` already redirects client-side via `navigateTo({ path: '/', query: route.query }, { replace: true })`; ensure `404.html` fallback or prerendered `/species/index.html` works on GitHub Pages.

### 5.2 GitHub Actions Workflow (`.github/workflows/deploy-to-pages.yml`)

- Trigger on push to `main` and `workflow_dispatch`.
- Steps:
  1. `actions/checkout@v4`
  2. `pnpm/action-setup@v4` + `actions/setup-node@v4` (Node 24, `cache: 'pnpm'`)
  3. `pnpm install --frozen-lockfile` (runs `postinstall` -> `nuxt prepare && tsx scripts/copy-sqlite-wasm.ts`)
  4. `NUXT_APP_BASE_URL=/tree-of-life/ pnpm generate`
  5. `touch .output/public/.nojekyll` (critical so GitHub Pages serves `_nuxt/`)
  6. `actions/configure-pages@v5` -> `actions/upload-pages-artifact@v3` (`path: .output/public`) -> `actions/deploy-pages@v4`

**How should `public/db/` reach GitHub Actions (since `data/genomes.db` is gitignored)?**

- **Recommended**: Commit the generated `public/db/*.db.gz` and `public/db/bootstrap.json` (**6.20 MB total**, 6 small files, all well under GitHub's 50 MB warning / 100 MB hard limit). Zero external storage dependencies, instant CI builds, reproducible deploys.
- **Alternative (if DB updates frequently)**: Upload `public/db/` tarball to a GitHub Release asset (`db-latest`) and download it in CI before `pnpm generate`.

---

## 6. Shared TypeScript Interfaces & Contracts

Define these first (Phase 0) so all parallel workers code against identical, strict types:

### 6.1 `shared/types/worker.ts` (New)

- `DomainShardId = 'eukaryota' | 'archaea' | 'viruses' | 'bacteria'`
- `DOMAIN_MASK_BITS: Record<DomainShardId, number>` (`{ eukaryota: 1, archaea: 2, viruses: 4, bacteria: 8 }`)
- `BootstrapManifest`: `{ version: string; generatedAt: string; shards: Record<'core' | DomainShardId, { file: string; rawBytes: number; gzBytes: number; sha256: string }> }`
- `BootstrapPayload`:
  - `manifest: BootstrapManifest`
  - `summary: SummaryResponse`
  - `defaultHistograms: { all: HistogramsResponse; noOutliers: HistogramsResponse }`
  - `defaultIds: { all: SpeciesIdsResponse; noOutliers: SpeciesIdsResponse }` _(optional or first 200 rows + total/maxGenomeSize)_
  - `defaultFirstPage: SpeciesRow[]`
  - `landmarkSpecies: SpeciesRow[]`
  - `defaultCompare: SpeciesCompareResponse`
- `GenomesWorkerRequest` (discriminated union by `type`):
  - `{ id: string; type: 'init'; baseURL: string; manifest: BootstrapManifest }`
  - `{ id: string; type: 'species-ids'; params: SpeciesIdsQueryParams }`
  - `{ id: string; type: 'species-batch'; ids: number[] }`
  - `{ id: string; type: 'species-search'; params: SpeciesSearchQueryParams }`
  - `{ id: string; type: 'species-compare'; taxids: number[] }`
  - `{ id: string; type: 'histograms'; params: HistogramsQueryParams }`
  - `{ id: string; type: 'taxa'; params: TaxaQueryParams }`
  - `{ id: string; type: 'taxa-detail'; params: TaxaDetailQueryParams }`
  - `{ id: string; type: 'taxa-search-paths'; params: TaxaSearchPathsQueryParams }`
  - `{ id: string; type: 'summary' }`
  - `{ id: string; type: 'species-ftp-path'; taxid: number }`
- `GenomesWorkerResponse` (discriminated union: `{ id: string; ok: true; data: unknown }` | `{ id: string; ok: false; error: string }` | `{ type: 'shard-progress'; shard: string; status: 'loading' | 'ready' }`).

### 6.2 `shared/utils/speciesSql.ts` (New — Runtime-Agnostic SQL & Pure Helpers)

Extract pure logic from `server/utils/speciesQuery.ts`, `server/api/histograms.get.ts`, and `server/api/species/gene-lengths.get.ts` with **zero `better-sqlite3` or `h3` imports** so both the Web Worker and Node build script share it:

- `DOMAIN_SQL`, `DOMAIN_GROUPS`, `SPECIES_SELECT_COLUMNS` (with synthesized `ncbi_url`), `SORT_EXPRESSIONS`
- `parseSort`, `parseDir`, `parseExcludeOutliers`, `parseCladeTaxid`, `parseNumericRanges`
- `buildSpeciesWhere` (updated to query `taxa_nodes` + `species.parent_taxid` cleanly)
- `buildLinearHistogram`, `buildLogHistogram`, `computeHistogramsFromRows`
- `buildGeneLengthHistogram`, `deriveFtpPath(accession, assemblyName, override)`

---

## 7. Parallelizable Workstreams for Hydrogen Workers

```
Phase 0 (Sequential, ~10m)
  └─ W0: Dependencies, Shared Types & Pure SQL/Histogram Utils
        │
        ├── Phase 1 (4 Parallel Workers — zero file overlap!)
        │     ├─ W1: Shard Builder & WASM Copy Scripts (scripts/, public/db/)
        │     ├─ W2: SQLite WASM Web Worker & Query Engine (app/workers/, app/types/)
        │     ├─ W3: Client Composable, Bootstrap Loader & Gene-Length Fetcher (app/composables/)
        │     └─ W4: Static Nuxt Config & GitHub Pages Workflow (nuxt.config.ts, .github/)
        │
        ▼
Phase 2 (Sequential or 2 Parallel Workers — UI Migration)
  ├─ W5a: Migrate app/pages/index.vue & app/components/SpeciesCompare.vue
  └─ W5b: Migrate TaxonomyTreePanel, TaxonDetailPanel, SpeciesDetailPanel, TaxonToggle
        │
        ▼
Phase 3 (Verification & Cleanup)
  └─ W6: Full check, static generate, browser smoke tests, remove/gate legacy server/api
```

### Workstream W0 — Dependencies, Shared Contracts & Pure Utils _(Prerequisite)_

- **Edit**: `package.json` (add `@sqlite.org/sqlite-wasm` to `dependencies`; add `db:shards` script; update `postinstall` to `nuxt prepare && tsx scripts/copy-sqlite-wasm.ts`).
- **Create**:
  - `shared/types/worker.ts` (all worker RPC & bootstrap manifest types).
  - `shared/utils/speciesSql.ts` (pure SQL builders, `DOMAIN_SQL`, `SORT_EXPRESSIONS`, `buildSpeciesWhere`, `computeHistogramsFromRows`, `buildGeneLengthHistogram`, `deriveFtpPath`).
- **Verify**: `pnpm install && pnpm check`.

### Workstream W1 — Shard Generator & WASM Asset Script _(Parallel in Phase 1)_

- **Create**:
  - `scripts/copy-sqlite-wasm.ts` (copies `sqlite3.wasm`, `sqlite3.js` from `node_modules/@sqlite.org/sqlite-wasm/sqlite-wasm/jswasm` to `public/sqlite-wasm/`).
  - `scripts/build-db-shards.ts` (generates `public/db/core.db.gz`, `public/db/species-{archaea,eukaryota,viruses,bacteria}.db.gz`, and `public/db/bootstrap.json`; verifies row counts and formula fidelity).
- **Edit**: `.gitignore` (ensure `public/sqlite-wasm/` is gitignored since `postinstall` generates it; decide whether `public/db/` is tracked).
- **Verify**: `pnpm tsx scripts/copy-sqlite-wasm.ts && pnpm db:shards` — assert all 6 files exist in `public/db/`, total size ~6.2 MB gz, and row counts sum to 99,168 species.

### Workstream W2 — SQLite WASM Web Worker & Query Handlers _(Parallel in Phase 1)_

- **Create**:
  - `app/types/sqlite-wasm.ts` (typed wrapper around `@sqlite.org/sqlite-wasm`).
  - `app/workers/genomes.worker.ts`:
    - FIFO message queue.
    - `sqlite3InitModule({ locateFile })` respecting `baseURL`.
    - `fetchShardBytes` with `.db.gz` streaming `DecompressionStream('gzip')`, SQLite magic validation, and `Cache API` (`tree-of-life-db-v1`) + background ETag/Last-Modified revalidation.
    - `ensureShards(mask: number)` using `ATTACH DATABASE ':memory:' AS sp_<domain>` + `sqlite3_deserialize` + `CREATE TEMP VIEW temp.species`.
    - All query handlers implementing exact parity with `server/api/*.ts`: `species-ids`, `species-batch`, `species-search`, `species-compare`, `histograms`, `taxa`, `taxa-detail`, `taxa-search-paths`, `summary`, `species-ftp-path`.
- **Verify**: `pnpm check`.

### Workstream W3 — Client Database Composable & Browser Gene-Length Service _(Parallel in Phase 1)_

- **Create**:
  - `app/composables/useGenomesDb.ts`:
    - Singleton client composable managing the Web Worker lifecycle, pending promise map, `isReady`, `loadingShards` reactive state (for subtle UI loading indicator when Bacteria shard downloads on demand).
    - Loads `bootstrap.json` immediately on first call (`${baseURL}db/bootstrap.json`), serves initial Life histograms / summary / first 200 rows / landmark rows / default compare rows with zero WASM wait.
    - Typed methods: `getSpeciesIds`, `getSpeciesBatch`, `searchSpecies`, `getSpeciesCompare`, `getHistograms`, `getTaxa`, `getTaxonDetail`, `getTaxaSearchPaths`, `getSummary`, `getGeneLengths`.
  - `app/utils/geneLengths.ts`:
    - Browser-side fetcher for NCBI `*_feature_table.txt.gz` using `fetch` + `DecompressionStream('gzip')` + streaming line reader + `buildGeneLengthHistogram` + `Cache API` (`tree-of-life-gene-lengths-v1`).
- **Verify**: `pnpm check`.

### Workstream W4 — Static Nuxt Config & GitHub Pages Workflow _(Parallel in Phase 1)_

- **Edit**: `nuxt.config.ts`:
  - `ssr: false`
  - `app.baseURL: process.env.NUXT_APP_BASE_URL || '/'`
  - `vite.optimizeDeps.exclude: ['@sqlite.org/sqlite-wasm']`, `vite.worker.format: 'es'`
  - `nitro.routeRules` for `/**/*.wasm` MIME type
- **Create**: `.github/workflows/deploy-to-pages.yml` (Node 24, pnpm, `NUXT_APP_BASE_URL=/tree-of-life/ pnpm generate`, `.nojekyll`, `actions/deploy-pages@v4`).
- **Verify**: `pnpm typecheck && pnpm check`.

### Workstream W5a — Migrate Main Explorer & Compare Views _(Parallel in Phase 2)_

- **Edit**:
  - `app/pages/index.vue`:
    - Replace `useFetch('/api/species/ids')`, `useFetch('/api/histograms')`, `$fetch('/api/taxa/detail')`, and all 5 `$fetch('/api/species/batch')` calls with `useGenomesDb()`.
    - Fix the existing `res.rows` -> `res.species` bug on landmark prefetch & click handlers (currently lines 383 & 419).
    - Show a lightweight non-blocking progress pill when a domain shard (e.g. Bacteria 4.2 MB) is downloading for the first time.
  - `app/components/SpeciesCompare.vue`:
    - Replace `useFetch('/api/species-compare')` and `$fetch('/api/species')` with `useGenomesDb()`.
- **Verify**: `pnpm check`.

### Workstream W5b — Migrate Tree & Detail Panels _(Parallel in Phase 2)_

- **Edit**:
  - `app/components/TaxonomyTreePanel.vue` (replace `/api/taxa`, `/api/taxa/search-paths`, `/api/taxa/detail`).
  - `app/components/TaxonDetailPanel.vue` (replace `/api/taxa/detail`, `/api/summary`).
  - `app/components/SpeciesDetailPanel.vue` (replace `/api/taxa/detail`, `/api/species/gene-lengths`).
  - `app/components/TaxonToggle.vue` (replace `/api/taxa`).
- **Verify**: `pnpm check`.

### Workstream W6 — Cleanup, Static Build & End-to-End Verification _(Phase 3)_

- **Audit**: `rg -n "/api/" app/` returns **0 matches**.
- **Decide on `server/api/`**: Remove unused `server/api/` and `server/utils/db.ts` (keeping `better-sqlite3` in `devDependencies` for `scripts/build-db-shards.ts` and `scripts/build-phylo-backbone.ts`) so `nuxt generate` has zero native runtime bindings.
- **Verification commands**:
  1. `pnpm db:shards`
  2. `pnpm typecheck`
  3. `pnpm check` (`oxfmt && oxlint && vue-tsc --noEmit`)
  4. `NUXT_APP_BASE_URL=/tree-of-life/ pnpm generate`
  5. Serve `.output/public` under `/tree-of-life/` (e.g., `npx serve` or `pnpm preview`) and verify:
     - Initial load network tab: only `bootstrap.json` (~25 KB) + `core.db.gz` (~0.97 MB) + `sqlite3.wasm` downloaded; `species-bacteria.db.gz` NOT downloaded yet.
     - Click Eukaryota (`2759`) -> only `species-eukaryota.db.gz` (204 KB) fetched; table, histograms, and tree update instantly.
     - Clear clade & scroll/sort/search -> remaining shards fetch once, populate Cache API; reload page -> 0 KB DB network transfer.
     - Toggle `simplified` / `phylo` tree modes, run tree search (`Homo sapiens`, `GCF_000001405`), brush multi-range histograms, toggle `excludeOutliers`, open Species Detail (verify gene-length histogram loads from NCBI FTP), open Taxon Detail (Life + clade), open Species Compare & add a species, verify URL query sync & deep-link reload (`/?clade=2759&sort=size&dir=desc`).
