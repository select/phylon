# Species Habitat & Geographic Distribution Extraction Pipeline

This document describes the automated extraction pipeline that builds per-species geographic range GeoJSON assets (`public/habitats/taxa/<taxid>.json`) and the compact index (`public/habitats/manifest.json`) from open, programmatically fetchable biogeographic sources.

## Architecture & Output Layout

```text
public/habitats/
  manifest.json            # Compact tuple index [sourceIdx, kindIdx, realmBitmask]
  taxa/<taxid>.json        # Per-species RFC 7946 GeoJSON + summary + full provenance

data/habitat-sources/      # Gitignored bulk downloads, API cache, and checkpoint DB
  api-cache/               # Per-taxon cached JSON/MVT/GeoTIFF responses
  checkpoint.sqlite        # Resumable SQLite progress tracker
  phylacine-1.2.zip        # Bulk PHYLACINE 1.2.1 mammal archive (when >25 mammals)
  wcvp.zip                 # Kew World Checklist of Vascular Plants (~88 MB)
  tdwg-level3.geojson      # TDWG WGSRPD Level 3 botanical country polygons
```

## Source Priority Waterfall

1. **Mammalia** (`vertebrate_mammalian`):
   - Primary: **PHYLACINE 1.2.1** (`CC-BY-4.0`) — 96.5 km Behrmann equal-area expert rasters vectorized to WGS84 polygons.
   - Fallback: **OBIS v3** (for marine mammals) -> **GBIF Maps v2** (filtered wild observations).
2. **Vascular Plants** (`Streptophyta` / `plant`):
   - Primary: **Kew WCVP + TDWG Level 3** (`CC-BY-3.0` / `CC-BY-4.0`) — native & introduced botanical country polygons.
   - Fallback: **GBIF Maps v2**.
3. **Marine & Brackish Taxa** (`Actinopteri`, `Chondrichthyes`, `Cnidaria`, `Echinodermata`, `Porifera`, `Cephalopoda`, `Ascidiacea`, etc.):
   - Primary: **OBIS v3** (`CC0 / CC-BY-4.0`) — geohash-3 occurrence grids dissolved into polygons.
   - Fallback: **GBIF Maps v2** (for freshwater/terrestrial species in mixed classes).
4. **All Other Eukaryota** (birds, reptiles, amphibians, insects, arachnids, fungi, protozoa):
   - Primary: **GBIF Maps v2** (`CC0 / CC-BY-4.0`) — MVT hex density tiles filtered strictly to wild `basisOfRecord` (`HUMAN_OBSERVATION`, `MACHINE_OBSERVATION`, `OBSERVATION`, plus `PRESERVED_SPECIMEN` only when wild count `< 50`; never `FOSSIL_SPECIMEN` or `LIVING_SPECIMEN`), with singleton outlier pruning.
   - Fallback: **OBIS v3**.
5. **Cross-Domain Metadata Enrichment**:
   - **Wikidata SPARQL** (`CC0-1.0`) — batched `VALUES ?taxid` queries via NCBI Taxon ID (`P685`) for IUCN Red List status (`P141`), habitat tags (`P2974`), endemicity (`P183`), and range labels (`P9714`).

All provenance metadata and citations are cataloged in `app/utils/habitatSources.ts` and embedded per species in `provenance.sources`.

## CLI Usage

```bash
# 1. Test on a starter set across mammals, fish, birds, and plants
pnpm habitats:build --taxids 9606,9689,9694,29073,8049,3702,9733,9172 --report /tmp/habitat-qa.json

# 2. Full Eukaryota extraction (resumable via data/habitat-sources/checkpoint.sqlite)
pnpm habitats:build --domains eukaryota

# 3. Staged rollout by taxonomic group or limit
pnpm habitats:build --groups vertebrate_mammalian --limit 500
pnpm habitats:build --groups plant

# 4. Dry run (no files written to public/habitats/)
pnpm habitats:build --taxids 9689,3702 --dry-run --report /tmp/habitat-dry.json
```

### CLI Flags

| Flag                       | Default                             | Description                                                             |
| -------------------------- | ----------------------------------- | ----------------------------------------------------------------------- |
| `--domains <list>`         | `eukaryota`                         | Comma-separated domains (`eukaryota,bacteria,archaea,viruses` or `all`) |
| `--groups <list>`          | _(none)_                            | Filter by `ncbi_group` (e.g. `vertebrate_mammalian,plant`)              |
| `--taxids <list>`          | _(none)_                            | Target specific `species_taxid` values                                  |
| `--sources <list>`         | `phylacine,wcvp,obis,gbif,wikidata` | Enable/disable specific adapters                                        |
| `--limit <n>`              | _(unlimited)_                       | Process at most `N` pending species                                     |
| `--resume` / `--no-resume` | `--resume`                          | Skip taxids already marked `done` or `no_data` in `checkpoint.sqlite`   |
| `--force`                  | `false`                             | Re-process and overwrite existing `public/habitats/taxa/<taxid>.json`   |
| `--refresh-cache`          | `false`                             | Bypass `data/habitat-sources/api-cache/` and re-fetch upstream APIs     |
| `--concurrency <n>`        | `4`                                 | Max concurrent species workers (`1..16`)                                |
| `--max-vertices <n>`       | `1200`                              | Adaptive vertex cap per species                                         |
| `--dry-run`                | `false`                             | Compute ranges and report without writing `public/habitats/`            |
| `--report <path>`          | _(none)_                            | Write JSON QA report with per-species stats and source breakdown        |

## Extending to More Species Later

- **After updating `data/genomes.db`:** Run `pnpm habitats:build --domains eukaryota` — only newly added `species_taxid` rows are fetched, and `public/habitats/manifest.json` is rebuilt automatically from all files in `public/habitats/taxa/`.
- **Adding specific non-eukaryote species:** Run `pnpm habitats:build --taxids 562,10090 --force`.
- **Re-tuning geometry simplification without network calls:** Run `pnpm habitats:build --force --max-vertices 800` (reads from `data/habitat-sources/api-cache/` and bulk archives).
- **Refreshing stale bulk datasets:** Delete `data/habitat-sources/wcvp.zip` or `data/habitat-sources/phylacine-1.2.zip` and re-run with `--force`.
