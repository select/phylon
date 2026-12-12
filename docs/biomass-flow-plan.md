# Earth Biomass Flow Diagram — Architecture & Implementation Plan

## 1. Overview & Goals

Add an interactive **Earth Biomass Flow Diagram** (`/biomass`) to **Tree of Life** that visualizes how Earth's ~550 gigatons of carbon (**Gt C**) are distributed across domains, kingdoms, and major animal clades—styled after Google Analytics **Goal Flow** (left-to-right hierarchical node cards connected by proportional cubic-bezier flow ribbons, with interactive path highlighting and a sortable breakdown table underneath).

Key goals:

1. **Scientifically verified dataset** grounded in Bar-On, Phillips & Milo (2018) _PNAS_ with post-2018 refinements (Greenspoon et al. 2023, Magnabosco et al. 2018, Hatton et al. 2021, Rosenberg et al. 2023, van den Hoogen et al. 2019), complete with uncertainty ranges and clickable DOI citations.
2. **Tight Tree of Life integration**: every taxonomic node carries its verified NCBI `taxid` from `data/genomes.db` so users can click directly into the explorer (`/?clade=<taxid>&taxon=<taxid>` or `/?species=9606`), with cross-links from the top header (right next to **Glossary**), the Glossary itself, and the Phylogram header.
3. **Readable across 5+ orders of magnitude**: Plants (`450 Gt C`, 82%) and Wild birds (`0.002 Gt C`, 0.0004%) span a `225,000×` ratio. Provide a **Linear vs. Sqrt (balanced) vs. Log₁₀** visual scale toggle plus minimum hairline ribbon thickness (`2px`) so tiny clades remain hoverable, clickable, and legible.
4. **Zero-server static compatibility**: pure client-side TypeScript data module (`app/utils/biomass.ts`) + SVG/HTML Vue component (`app/components/BiomassFlowChart.vue`), fully compatible with `nuxt generate` and GitHub Pages (`app.baseURL`).

---

## 2. Verified Biomass Dataset (Gt C)

### 2.1 Primary & Supplemental References

| Ref ID              | Short Label                             | Full Citation                                                                                                                                                                                                                                        | DOI / URL                                   |
| ------------------- | --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| `bar-on-2018`       | Bar-On et al. 2018 (_PNAS_)             | Bar-On, Y. M., Phillips, R., & Milo, R. (2018). _The biomass distribution on Earth_. PNAS, 115(25), 6506–6511.                                                                                                                                       | `https://doi.org/10.1073/pnas.1711842115`   |
| `greenspoon-2023`   | Greenspoon et al. 2023 (_PNAS_)         | Greenspoon, L., Krieger, E., Sender, R., Rosenberg, Y., Bar-On, Y. M., Moran, U., Antman, T., Meiri, S., Roll, U., Noor, E., & Milo, R. (2023). _The global biomass of wild mammals_. PNAS, 120(10), e2204892120.                                    | `https://doi.org/10.1073/pnas.2204892120`   |
| `magnabosco-2018`   | Magnabosco et al. 2018 (_Nat. Geosci._) | Magnabosco, C., Lin, L.-H., Dong, H., Bomberg, M., Ghiorse, W., Stan-Lotter, H., Pedersen, K., Kieft, T. L., van Heerden, E., & Onstott, T. C. (2018). _The biomass and biodiversity of the continental subsurface_. Nature Geoscience, 11, 707–717. | `https://doi.org/10.1038/s41561-018-0221-6` |
| `hatton-2021`       | Hatton et al. 2021 (_PNAS_)             | Hatton, I. A., Heneghan, R. F., Bar-On, Y. M., & Galbraith, E. D. (2021). _The global ocean size spectrum from bacteria to whales_. Science Advances, 7(46), eabh3732.                                                                               | `https://doi.org/10.1126/sciadv.abh3732`    |
| `rosenberg-2023`    | Rosenberg et al. 2023 (_Sci. Adv._)     | Rosenberg, Y., Bar-On, Y. M., Fromm, A., Ostikar, M., Shoshany, A., Giz, O., & Milo, R. (2023). _The global biomass and number of terrestrial arthropods_. Science Advances, 9(5), eabq4049.                                                         | `https://doi.org/10.1126/sciadv.abq4049`    |
| `vandenhoogen-2019` | van den Hoogen et al. 2019 (_Nature_)   | van den Hoogen, J., Geisen, S., Routh, D., et al. (2019). _Soil nematode abundance and functional group composition at a global scale_. Nature, 572, 194–198.                                                                                        | `https://doi.org/10.1038/s41586-019-1418-6` |

> **Accounting Note (displayed in UI methodology callout):** Bar-On et al. (2018) report total Earth biomass as **~550 Gt C** (sum of Table 1 medians = `545.2 Gt C`: Eukaryota `468` + Bacteria `70` + Archaea `7` + Viruses `0.2`). Within Animals (`~2 Gt C` headline), individual phylum/group medians sum to `~2.59 Gt C` due to independent log-normal uncertainty distributions. Percentages of Earth total are computed against `550 Gt C` (headline convention), while ribbon widths normalize child shares smoothly against their parent's visual height.

### 2.2 Complete Hierarchy Mapped to Verified `data/genomes.db` Taxids

Every `taxid` below was verified directly against `data/genomes.db` (`taxa_nodes` and `phylo_nodes`). Colors align with `TaxonomyPhylogram.vue` (`DOMAIN_COLORS`) and `app/utils/format.ts` (`TAXON_ICON_BY_TAXID`).

#### Column 0 — Root

| `id`   | `label`           | `parentId` | `gtC` | `sharePct` | `taxid` (DB verified) | Color Token | `uncertaintyNote`                                                                             | Refs          |
| ------ | ----------------- | ---------- | ----: | ---------: | --------------------: | ----------- | --------------------------------------------------------------------------------------------- | ------------- |
| `life` | All Life on Earth | `null`     | `550` |      `100` | `1` (`Life` / `root`) | `#64748b`   | ~1.6-fold uncertainty (~450–650 Gt C); dominated by land plants & deep subsurface prokaryotes | `bar-on-2018` |

#### Column 1 — Domains & Acellular Root

| `id`        | `label`   | `parentId` | `gtC` | `sharePct` |                 `taxid` (DB verified) | Color Token | `uncertaintyNote`                                                                                                                                    | Refs                             |
| ----------- | --------- | ---------- | ----: | ---------: | ------------------------------------: | ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------- |
| `eukaryota` | Eukaryota | `life`     | `468` |     `85.1` | `2759` (`Eukaryota`, 2,442 seq. spp.) | `#10b981`   | ~1.2-fold; 96% is terrestrial plant biomass                                                                                                          | `bar-on-2018`                    |
| `bacteria`  | Bacteria  | `life`     |  `70` |     `12.7` |    `2` (`Bacteria`, 80,412 seq. spp.) | `#6366f1`   | ~10-fold; ~90% in deep continental & marine subsurface (Magnabosco 2018 estimates 23–31 Gt C continental subsurface; ~7 Gt C soil, ~1.3 Gt C marine) | `bar-on-2018`, `magnabosco-2018` |
| `archaea`   | Archaea   | `life`     |   `7` |     `1.27` |   `2157` (`Archaea`, 1,415 seq. spp.) | `#f59e0b`   | ~13-fold; predominantly deep marine & continental subsurface (~0.5 Gt C soil, ~0.3 Gt C marine water column)                                         | `bar-on-2018`, `magnabosco-2018` |
| `viruses`   | Viruses   | `life`     | `0.2` |    `0.036` | `10239` (`Viruses`, 14,845 seq. spp.) | `#a855f7`   | ~20-fold; ~10³¹ particles globally, mostly marine bacteriophages (~0.03–0.2 Gt C)                                                                    | `bar-on-2018`                    |

#### Column 2 — Eukaryota Kingdoms / Supergroups & Prokaryote Habitats (Optional Context)

| `id`                  | `label`                  | `parentId`  | `gtC` | `sharePct` |                    `taxid` (DB verified) | Color Token | `uncertaintyNote`                                                                                                      | Refs                             |
| --------------------- | ------------------------ | ----------- | ----: | ---------: | ---------------------------------------: | ----------- | ---------------------------------------------------------------------------------------------------------------------- | -------------------------------- |
| `plants`              | Plants (`Viridiplantae`) | `eukaryota` | `450` |     `81.8` | `33090` (`Viridiplantae`, 222 seq. spp.) | `#16a34a`   | ~1.2-fold; ~99.8% land plants (`Embryophyta`, `3193`, ~70% stems/wood, ~30% roots), ~1 Gt C marine plants & macroalgae | `bar-on-2018`                    |
| `fungi`               | Fungi                    | `eukaryota` |  `12` |     `2.18` |          `4751` (`Fungi`, 668 seq. spp.) | `#d97706`   | ~3-fold; predominantly terrestrial soil mycorrhizae & saprotrophs (~0.3 Gt C marine)                                   | `bar-on-2018`                    |
| `protists`            | Protists (SAR & others)  | `eukaryota` |   `4` |     `0.73` |          `2698737` (`Sar`, 73 seq. spp.) | `#06b6d4`   | ~4-fold; paraphyletic eukaryotic microbes (~2 Gt C terrestrial soil, ~2 Gt C marine phytoplankton & heterotrophs)      | `bar-on-2018`, `hatton-2021`     |
| `animals`             | Animals (`Metazoa`)      | `eukaryota` |   `2` |     `0.36` |     `33208` (`Metazoa`, 1,426 seq. spp.) | `#e11d48`   | ~5-fold; ~70% marine (inverted ocean biomass pyramid), ~30% terrestrial                                                | `bar-on-2018`, `hatton-2021`     |
| `bacteria-subsurface` | Deep Subsurface Bacteria | `bacteria`  |  `60` |     `10.9` |                  `2` (links to Bacteria) | `#4f46e5`   | ~10-fold; continental & subseafloor aquifers/sediments (Magnabosco 2018 suggests lower end ~23–31 Gt C)                | `bar-on-2018`, `magnabosco-2018` |
| `bacteria-surface`    | Soil & Marine Bacteria   | `bacteria`  |  `10` |     `1.82` |                  `2` (links to Bacteria) | `#818cf8`   | ~3-fold; ~7 Gt C terrestrial soils + ~1.3–3 Gt C marine pelagic & benthic                                              | `bar-on-2018`                    |

#### Column 3 — Major Plant & Animal Clades

_(Plants split into Land vs. Marine; Animals expanded into all 10 major groups from Bar-On et al. 2018 Fig. 1 + Greenspoon 2023)_

| `id`            | `label`                     | `parentId` |   `gtC` | `sharePct` |                    `taxid` (DB verified) | Link Type   | `uncertaintyNote`                                                                                                             | Refs                               |
| --------------- | --------------------------- | ---------- | ------: | ---------: | ---------------------------------------: | ----------- | ----------------------------------------------------------------------------------------------------------------------------- | ---------------------------------- |
| `land-plants`   | Land Plants (`Embryophyta`) | `plants`   |   `449` |     `81.6` |    `3193` (`Embryophyta`, 211 seq. spp.) | clade       | ~1.2-fold; forests hold ~80% of terrestrial plant carbon (~70% woody stems, ~30% roots)                                       | `bar-on-2018`                      |
| `marine-plants` | Marine Plants & Algae       | `plants`   |     `1` |     `0.18` |     `3041` (`Chlorophyta`, 11 seq. spp.) | clade       | ~3-fold; seagrasses, green/red/brown macroalgae (`Rhodophyta` `2763`, `Phaeophyceae` `2870`)                                  | `bar-on-2018`                      |
| `arthropods`    | Arthropods                  | `animals`  |   `1.2` |    `0.218` |     `6656` (`Arthropoda`, 405 seq. spp.) | clade       | ~15-fold; ~1.0 Gt C marine (copepods, krill) + ~0.2 Gt C terrestrial (insects, spiders, ants; Rosenberg 2023)                 | `bar-on-2018`, `rosenberg-2023`    |
| `fish`          | Fish (`Actinopterygii`)     | `animals`  |   `0.7` |    `0.127` | `7898` (`Actinopterygii`, 307 seq. spp.) | clade       | ~8-fold; dominated by marine mesopelagic & pelagic teleosts (`Teleostei` `32443`)                                             | `bar-on-2018`, `hatton-2021`       |
| `annelids`      | Annelids                    | `animals`  |   `0.2` |    `0.036` |          `6340` (`Annelida`, 1 seq. sp.) | clade       | ~6-fold; terrestrial earthworms & marine polychaetes                                                                          | `bar-on-2018`                      |
| `mollusks`      | Mollusks                    | `animals`  |   `0.2` |    `0.036` |        `6447` (`Mollusca`, 40 seq. spp.) | clade       | ~3-fold; bivalves, gastropods, cephalopods (soft tissue carbon, excluding shells)                                             | `bar-on-2018`                      |
| `cnidarians`    | Cnidarians                  | `animals`  |   `0.1` |    `0.018` |        `6073` (`Cnidaria`, 24 seq. spp.) | clade       | ~4-fold; jellyfish, corals, sea anemones                                                                                      | `bar-on-2018`                      |
| `livestock`     | Livestock (Domesticated)    | `animals`  |   `0.1` |    `0.018` |         `9895` (`Bovidae`, 15 seq. spp.) | clade       | ~1.2-fold; cattle (~60%), pigs (~20%), sheep/goats, poultry (~0.005 Gt C); ~630 Mt wet domesticated mammals (Greenspoon 2023) | `bar-on-2018`, `greenspoon-2023`   |
| `humans`        | Humans (`Homo sapiens`)     | `animals`  |  `0.06` |    `0.011` |                  `9606` (`Homo sapiens`) | **species** | ~1.1-fold; ~8 billion people (~390 Mt wet mass); ~8× all wild mammals combined                                                | `bar-on-2018`, `greenspoon-2023`   |
| `nematodes`     | Nematodes                   | `animals`  |  `0.02` |   `0.0036` |         `6231` (`Nematoda`, 8 seq. spp.) | clade       | ~4-fold; ~4.4×10²⁰ soil nematodes globally (van den Hoogen 2019 estimates ~0.03 Gt C in topsoil)                              | `bar-on-2018`, `vandenhoogen-2019` |
| `wild-mammals`  | Wild Mammals                | `animals`  | `0.007` |   `0.0013` |      `40674` (`Mammalia`, 272 seq. spp.) | clade       | ~2-fold; ~0.003 Gt C land + ~0.004 Gt C marine (Greenspoon 2023 refines to ~22 Mt wet land + ~40 Mt wet marine ≈ ~0.009 Gt C) | `bar-on-2018`, `greenspoon-2023`   |
| `wild-birds`    | Wild Birds (`Aves`)         | `animals`  | `0.002` |   `0.0004` |           `8782` (`Aves`, 170 seq. spp.) | clade       | ~3-fold; ~3× smaller than domesticated poultry (~0.005 Gt C)                                                                  | `bar-on-2018`                      |

---

## 3. Sankey / Goal-Flow Diagram Design

### 3.1 Visual Aesthetic (Google Analytics Goal Flow Style)

- **4 left-to-right columns** with crisp column headers (`Earth Total`, `Domains`, `Kingdoms & Habitats`, `Major Clades`):
  - Column 0: `All Life (~550 Gt C)`
  - Column 1: `Eukaryota`, `Bacteria`, `Archaea`, `Viruses`
  - Column 2: `Plants`, `Fungi`, `Protists`, `Animals`, `Deep Subsurface Bacteria`, `Soil & Marine Bacteria`
  - Column 3: `Land Plants`, `Marine Plants & Algae`, plus the 10 `Animals` groups sorted descending by `gtC`.
- **Node Card anatomy** (HTML overlay or foreignObject/positioned cards aligned with SVG coordinates, matching Notion-clean `theme-*` tokens in light & dark mode):
  - **Top accent bar** (`3px` height) in the node's domain/clade color, with a subtle filled percentage progress strip indicating share of parent.
  - **Title row**: Iconify icon (reusing `TAXON_ICON_BY_TAXID` where available) + crisp label.
  - **Metrics row**: bold `Gt C` value (e.g., `450 Gt C`, `0.06 Gt C`, `7 Mt C` for `<0.01 Gt C` with `Gt C` tooltip) + muted `% of Earth` & `% of parent`.
  - **Focus / Explorer affordance**: subtle arrow icon (`i-mdi-arrow-top-right`) or click action to open in Tree of Life.
- **Proportional Cubic-Bezier Ribbons (SVG)**:
  - Smooth horizontal S-curves: `M x0 y0_top C midX y0_top, midX y1_top, x1 y1_top L x1 y1_bot C midX y1_bot, midX y0_bot, x0 y0_bot Z`.
  - Vertical exit ports on each parent card are stacked contiguously in child order so ribbons never cross unnecessarily.
  - **Three Visual Scale Modes** (segmented pill toggle in the diagram toolbar):
    1. **Balanced (Sqrt — default)**: `height ∝ √gtC` with `minHeight = 28px` for cards and `minRibbon = 2.5px` for ribbons — preserves clear visual hierarchy (Plants visibly huge, Bacteria medium, Animals compact, Wild birds hairline) while keeping every card readable without zooming.
    2. **Linear (True Proportional)**: `height ∝ gtC` (with `minRibbon = 1.5px` hairline and compact label pills for sub-1% clades) — dramatically demonstrates that Plants are 82% of all biomass and Animals are a razor-thin 0.36% sliver!
    3. **Log₁₀**: `height ∝ log10(gtC / 0.001)` — makes every clade from 450 Gt C down to 0.002 Gt C equally easy to inspect side-by-side.
  - **Quick Focus Filter** (optional toolbar pills: `All Life`, `Eukaryota`, `Animals (2 Gt C)`, `Prokaryotes`):
    - Selecting `Animals (2 Gt C)` re-roots or zooms the diagram onto `Animals -> 10 clades` so users can visually compare Arthropods (1.2 Gt C), Fish (0.7 Gt C), Livestock (0.1 Gt C), Humans (0.06 Gt C), and Wild mammals (0.007 Gt C) at full vertical resolution!

### 3.2 Interactivity

1. **Hover Path Highlighting**:
   - Hovering any node card or ribbon illuminates the full **ancestor-to-descendant flow path** (`opacity: 0.72` on active ribbons, `opacity: 0.12` on non-path ribbons; active cards get a subtle ring).
   - Floating **interactive tooltip** (reusing the RAF-throttled viewport-clamped positioning pattern from `TaxonomyPhylogram.vue`) displays:
     - Name, `Gt C`, `% of Earth`, `% of parent`
     - Uncertainty factor & ecological context (`uncertaintyNote`)
     - Short citation badge(s) (e.g., `Bar-On et al. 2018`, `Greenspoon et al. 2023`)
     - Hint: _"Click to filter path · Double-click or click link to open in Tree of Life"_
2. **Click Behavior**:
   - **Click node**: toggles **pinned focus** on that node (keeps its ancestor+descendant flow illuminated, filters the bottom breakdown table to that subtree, and shows a compact inline detail strip with direct **"Explore in Tree of Life →"** link and clickable DOI citation links).
   - **"Explore in Tree of Life" link**:
     - For clades (`linkType: 'clade'`): `<NuxtLink :to="{ path: '/', query: { clade: String(node.taxid), taxon: String(node.taxid) } }">`
     - For species (`Humans`, `taxid: 9606`): `<NuxtLink :to="{ path: '/', query: { species: '9606' } }">`
     - For root (`taxid: 1`): `<NuxtLink :to="{ path: '/', query: { taxon: '1' } }">`
3. **Sortable Breakdown Table (below the diagram)**:
   - Mirrors Google Analytics Goal Flow's bottom summary table.
   - Columns: `Clade / Group` (with domain color dot + icon), `Domain`, `Biomass (Gt C)`, `% of Earth`, `% of Parent`, `Uncertainty`, `Source` (clickable DOI link), and `Tree of Life` action link.
   - Supports sorting by Biomass, Name, % of Earth, and filtering by the currently pinned flow node or domain pills.
4. **Key Insights Callout Cards** (above or beside the table):
   - 3 concise data-driven highlights (e.g., _"Plants = 82% of all life"_, _"Humans + Livestock = 96% of mammal biomass"_, _"Deep subsurface holds ~90% of prokaryotes"_), each with inline citation link.
5. **Dedicated References Section** (bottom of `/biomass`):
   - Numbered bibliography listing all 6 peer-reviewed studies with full citation, key finding summary, and external DOI link (`target="_blank" rel="noopener noreferrer"`).

### 3.3 Navigation & Cross-Links

1. **Top Header (`app/layouts/default.vue`)**:
   - Add a **Biomass** `<NuxtLink to="/biomass">` button right next to the **Glossary** button in the top-right header bar (`i-mdi-chart-sankey` or `i-mdi-sprout-outline` + `Biomass` label, active highlight when `route.path === '/biomass'`).
   - Fix the center **Tree of Life** title button so when `!isSpeciesPage` (i.e. on `/biomass`), clicking it navigates back to `/` via `router.push('/')`.
2. **Phylogram / Tree Panel (`app/components/TaxonomyPhylogram.vue`)**:
   - Add a compact subtle link pill (`Biomass flow →` with `i-mdi-chart-sankey`) in the phylogram legend/toolbar linking to `/biomass`.
3. **Glossary (`app/utils/glossary.ts` + `app/components/GlossaryDetailPanel.vue`)**:
   - Add a `'biomass'` (`Earth Biomass (Gt C)`) entry to `GLOSSARY_TERMS` explaining Gt C, Bar-On et al. 2018 (~550 Gt C), and the 82% plant / 0.36% animal distribution, with an optional `link?: { label: string; to: string }` field rendered in `GlossaryDetailPanel.vue` pointing to `/biomass`.

---

## 4. TypeScript Data Model (`app/utils/biomass.ts`)

```ts
export type BiomassDomain = 'Life' | 'Eukaryota' | 'Bacteria' | 'Archaea' | 'Viruses'

export type BiomassScaleMode = 'sqrt' | 'linear' | 'log'

export interface BiomassReference {
  id: string
  shortLabel: string
  authors: string
  year: number
  title: string
  journal: string
  doi: string
  url: string
  note: string
}

export interface BiomassNode {
  id: string
  label: string
  shortLabel?: string
  parentId: string | null
  column: 0 | 1 | 2 | 3
  domain: BiomassDomain
  gtC: number
  /** Share of Earth's ~550 Gt C total biomass (0-100). */
  sharePct: number
  /** Share of parent node's biomass (0-100). */
  parentSharePct: number
  /** Verified NCBI taxid in data/genomes.db (null if non-taxonomic habitat split). */
  taxid: number | null
  linkType?: 'clade' | 'species' | 'root'
  icon: string
  color: string
  uncertaintyFold: string
  uncertaintyNote: string
  refIds: string[]
}
```

Pure helper functions exported from `app/utils/biomass.ts`:

- `BIOMASS_TOTAL_GTC = 550`
- `BIOMASS_REFERENCES: BiomassReference[]`
- `BIOMASS_NODES: BiomassNode[]`
- `getBiomassNode(id: string): BiomassNode | undefined`
- `getAncestorIds(id: string): Set<string>`
- `getDescendantIds(id: string): Set<string>`
- `formatGtC(gtC: number): string` (e.g., `450 Gt C`, `0.2 Gt C`, `60 Mt C` / `0.06 Gt C`, `7 Mt C` / `0.007 Gt C`)
- `buildTreeOfLifeRoute(node: BiomassNode): { path: string; query: Record<string, string> } | null`

---

## 5. Exact Files & Parallel Workstreams for `hydrogen` Workers

```
Phase 0 (Sequential, ~5m)
  └─ B0: Data Model & Verified Dataset (app/utils/biomass.ts)
        │
        ├── Phase 1 (3 Parallel Workers — zero file overlap!)
        │     ├─ B1: Sankey / Goal-Flow SVG Component (app/components/BiomassFlowChart.vue)
        │     ├─ B2: Header Nav & Cross-Links (app/layouts/default.vue,
        │     │      app/components/TaxonomyPhylogram.vue, app/utils/glossary.ts,
        │     │      app/components/GlossaryDetailPanel.vue)
        │     └─ B3: Page Shell, Insights, Sortable Table & References (app/pages/biomass.vue)
        │
        ▼
Phase 2 (Verification)
  └─ B4: Integration check (`pnpm typecheck`, `pnpm check`, `pnpm build:check` / `pnpm generate`)
```

### Workstream B0 — Verified Biomass Dataset & Helpers _(Prerequisite)_

- **Create**: `app/utils/biomass.ts`
  - All 6 `BIOMASS_REFERENCES`, all 22 `BIOMASS_NODES` (4 columns) with verified `taxid`s, `color` tokens, `icon` classes (`i-mdi-*` only, zero emojis), `uncertaintyFold`, `uncertaintyNote`, and `refIds`.
  - Pure traversal/formatting helpers (`getAncestorIds`, `getDescendantIds`, `formatGtC`, `buildTreeOfLifeRoute`).
- **Verify**: `pnpm check`.

### Workstream B1 — Sankey / Goal-Flow Component _(Parallel in Phase 1)_

- **Create**: `app/components/BiomassFlowChart.vue`
  - Props: `nodes: BiomassNode[]`, `scaleMode: BiomassScaleMode`, `focusRootId: string`, `selectedNodeId: string | null`.
  - Emits: `select-node: [id: string | null]`.
  - Responsive layout via `useElementSize` (horizontal scroll fallback on narrow mobile screens `< 768px` so the 4-column flow never squishes illegibly).
  - Computes column node Y-positions and contiguous stacked exit/entry port ranges for cubic-bezier SVG ribbons (`sqrt`, `linear`, `log` scales + minimum hairline thickness).
  - Hover path highlighting (ancestors + descendants), pinned selection ring, floating viewport-clamped tooltip with uncertainty & citation labels.
  - Strict explicit `#imports` and Iconify icons (zero emojis).
- **Verify**: `pnpm check`.

### Workstream B2 — Header Navigation & Cross-Links _(Parallel in Phase 1)_

- **Edit**: `app/layouts/default.vue`
  - Add `<NuxtLink to="/biomass">` (**Biomass**) right next to the **Glossary** button in the top-right header (`i-mdi-chart-sankey`).
  - Update the center **Tree of Life** button click handler so clicking it on `/biomass` navigates to `/`.
- **Edit**: `app/components/TaxonomyPhylogram.vue`
  - Add a compact `<NuxtLink to="/biomass">` pill (`Biomass`) in the phylogram legend/toolbar.
- **Edit**: `app/utils/glossary.ts` & `app/components/GlossaryDetailPanel.vue`
  - Add `'biomass'` to `GlossaryTermId` and `GLOSSARY_TERMS` with an optional `link: { label: 'Open Biomass Flow Diagram', to: '/biomass' }` rendered as a `<NuxtLink>` button in `GlossaryDetailPanel.vue`.
- **Verify**: `pnpm check`.

### Workstream B3 — Biomass Page, Breakdown Table & References _(Parallel in Phase 1)_

- **Create**: `app/pages/biomass.vue`
  - Uses `useHead({ title: 'Earth Biomass Flow · Tree of Life' })`.
  - Page header with title, subtitle (_"~550 Gt C across all life on Earth"_), quick-focus pills (`All Life`, `Eukaryota`, `Animals (2 Gt C)`, `Prokaryotes`), and Scale Mode toggle (`Balanced √`, `Linear`, `Log₁₀`).
  - Embeds `<BiomassFlowChart>` + pinned-node detail banner (with direct **"Explore in Tree of Life →"** `<NuxtLink>` and inline DOI chips).
  - 3 key-insight cards + sortable breakdown table (columns: Clade, Domain, Biomass Gt C, % Earth, % Parent, Uncertainty, Citations, Explorer Link) synced with `selectedNodeId`.
  - Dedicated **Methodology & References** section listing all 6 peer-reviewed citations with clickable DOI links.
- **Verify**: `pnpm typecheck && pnpm check`.

### Workstream B4 — Verification _(Phase 2)_

1. Run `pnpm typecheck` (regenerates `.nuxt/` routes for the new `app/pages/biomass.vue` page).
2. Run `pnpm check` (`oxfmt && oxlint && vue-tsc --noEmit`).
3. Run `pnpm build:check` (or `pnpm generate` if static mode is active) to confirm clean production build.
4. Manual/browser verification checklist:
   - Top header shows **Biomass** right next to **Glossary**; clicking toggles `/biomass`, clicking **Tree of Life** returns to `/`.
   - All 3 scale modes (`Balanced √`, `Linear`, `Log₁₀`) and focus presets (`All Life`, `Animals`) render smoothly with zero overlapping labels or clipped ribbons in both light and dark mode.
   - Hovering any node/ribbon illuminates its full root-to-leaf path and displays tooltip with uncertainty + citation.
   - Clicking **"Explore in Tree of Life"** on `Eukaryota` (`/?clade=2759&taxon=2759`), `Humans` (`/?species=9606`), or `Arthropods` (`/?clade=6656&taxon=6656`) lands on the exact taxon/species in the main explorer.
   - All 6 DOI links open their peer-reviewed papers cleanly.
