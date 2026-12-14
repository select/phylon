<script setup lang="ts">
import { computed } from '#imports'
import { NuxtLink } from '#components'
import AssemblyGauge from '~/components/AssemblyGauge.vue'
import EvolutionaryTimeline from '~/components/EvolutionaryTimeline.vue'
import RightDetailDrawer from '~/components/RightDetailDrawer.vue'
import { useTimelineLevels, type TimelineLevelKey } from '~/composables/useTimelineLevels'
import { formatHumanYearsAgo } from '~/utils/format'
import { GEO_EONS, GEO_ERAS, GEO_PERIODS, type GeoSpan } from '~/utils/geology'
import { BIOMASS_NODES, BIOMASS_REFERENCES, formatGtC } from '~/utils/biomass'
import {
  DATA_SOURCE_GROUPS,
  GENOME_DATA_SOURCES,
  GENOME_PORTALS,
  MODEL_3D_DATA_SOURCES,
} from '~/utils/dataSources'
import { ORGANISM_SIZE_REFERENCES } from '~/utils/organismSizeSources'
import { GLOSSARY_TERMS, type GlossaryTermId } from '~/utils/glossary'

const props = defineProps<{
  termId: GlossaryTermId | null
  canGoBack?: boolean
}>()

const emit = defineEmits<{
  close: []
  back: []
  'select-term': [id: GlossaryTermId | null]
}>()

const { levels, activeCount, toggleLevel, resetLevels } = useTimelineLevels()

function levelKeyForGeoKind(kind: 'Period' | 'Era' | 'Eon'): TimelineLevelKey {
  return kind === 'Period' ? 'periods' : kind === 'Eon' ? 'eons' : 'eras'
}

function geoSpansForKind(kind: 'Period' | 'Era' | 'Eon'): GeoSpan[] {
  return kind === 'Period' ? GEO_PERIODS : kind === 'Eon' ? GEO_EONS : GEO_ERAS
}

function geoSpanStyle(span: GeoSpan) {
  const left = ((4200 - span.startMya) / 4200) * 100
  const width = ((span.startMya - span.endMya) / 4200) * 100
  return {
    left: `${left}%`,
    width: `${width}%`,
    backgroundColor: span.color,
  }
}

const activeTerm = computed(() =>
  props.termId ? (GLOSSARY_TERMS.find(t => t.id === props.termId) ?? null) : null
)
</script>

<template>
  <RightDetailDrawer label="Genome & phylogeny glossary" @close="emit('close')">
    <!-- Header -->
    <div class="flex items-start justify-between gap-2 border-b border-theme-border pb-3">
      <div class="min-w-0">
        <div class="flex flex-wrap items-center gap-1.5">
          <button
            v-if="canGoBack"
            type="button"
            class="n-btn -ml-1.5 px-1.5 py-0.5 text-xs text-theme-textmuted hover:text-theme-text"
            @click="emit('back')"
          >
            <span class="i-mdi-arrow-left text-sm" aria-hidden="true" />
            <span>Back</span>
          </button>
          <button
            v-if="activeTerm"
            type="button"
            class="n-btn px-1.5 py-0.5 text-xs text-theme-textmuted hover:text-theme-text"
            @click="emit('select-term', null)"
          >
            <span class="i-mdi-book-open-variant-outline text-sm" aria-hidden="true" />
            <span>All terms</span>
          </button>
          <span v-else class="n-chip bg-theme-hover text-theme-textmuted">Glossary</span>
        </div>

        <h2 class="mt-2 text-lg font-bold leading-tight text-theme-text">
          {{ activeTerm ? activeTerm.title : 'Metrics & Terminology' }}
        </h2>
        <p v-if="!activeTerm" class="mt-1 text-xs text-theme-textmuted">
          Click any entry below for detailed explanations, visual scales, and examples.
        </p>
      </div>

      <button
        type="button"
        class="n-btn shrink-0 px-1.5 text-theme-textmuted"
        aria-label="Close glossary"
        @click="emit('close')"
      >
        <span class="i-mdi-close text-base" />
      </button>
    </div>

    <!-- Dedicated single-entry view -->
    <div v-if="activeTerm" class="mt-4 space-y-4">
      <div class="flex items-center gap-2">
        <span class="n-chip bg-theme-hover text-theme-textmuted">
          {{ activeTerm.category }}
        </span>
      </div>

      <div class="rounded-lg border border-theme-border bg-theme-surface/40 p-4">
        <p class="text-base leading-relaxed text-theme-text">
          {{ activeTerm.summary }}
        </p>
        <p
          v-for="(para, idx) in activeTerm.details"
          :key="idx"
          class="mt-2.5 text-base leading-relaxed text-theme-textmuted"
        >
          {{ para }}
        </p>
      </div>

      <!-- Optional cross-link action -->
      <div v-if="activeTerm.link">
        <NuxtLink
          :to="activeTerm.link.to"
          class="n-btn inline-flex items-center gap-1.5 border border-theme-border bg-theme-surface/60 px-3 py-1.5 text-sm font-medium text-theme-text transition-colors hover:border-[#2383e2]/60 hover:bg-theme-hover hover:text-[#2383e2] dark:hover:text-[#4ea1f3]"
        >
          <span class="i-mdi-chart-sankey text-base" aria-hidden="true" />
          <span>{{ activeTerm.link.label }}</span>
          <span class="i-mdi-arrow-right text-sm" aria-hidden="true" />
        </NuxtLink>
      </div>

      <!-- Assembly level circular progress gauges -->
      <div
        v-if="activeTerm.assemblyLevels?.length"
        class="rounded-lg border border-theme-border bg-theme-surface/40 p-3.5"
      >
        <div class="mb-2.5 text-xs font-medium text-theme-textmuted">RefSeq Assembly Stages</div>
        <div class="space-y-3">
          <div
            v-for="item in activeTerm.assemblyLevels"
            :key="item.level"
            class="flex items-start gap-3 rounded-md border border-theme-border/60 bg-theme-background/70 p-3"
          >
            <AssemblyGauge :level="item.level" :size="22" class="mt-0.5 shrink-0" />
            <div class="min-w-0">
              <div class="text-sm font-semibold text-theme-text">{{ item.level }}</div>
              <p class="mt-0.5 text-sm leading-relaxed text-theme-textmuted">
                {{ item.description }}
              </p>
            </div>
          </div>
        </div>
      </div>

      <!-- Live Evolutionary Timeline example (Gray / Blue / Purple) -->
      <div
        v-if="activeTerm.id === 'evolutionary-timeline' || activeTerm.id === 'geologic-timescale'"
        class="rounded-lg border border-theme-border bg-theme-surface/40 p-3.5"
      >
        <div class="mb-2 flex items-center justify-between gap-2">
          <span class="text-xs font-medium text-theme-textmuted">
            Example Timeline (e.g. a 724 Ma crown clade diverging 965 Ma)
          </span>
          <button
            v-if="levels.periods || !levels.eras || levels.eons"
            type="button"
            class="cursor-pointer text-[11px] text-theme-textmuted hover:text-theme-text hover:underline"
            @click="resetLevels"
          >
            Reset to Eras only
          </button>
        </div>
        <EvolutionaryTimeline :age-mya="724" :branch-length-mya="241" :interactive-geo="true" />
      </div>

      <!-- Color-coded legend items (Composition / Timeline) -->
      <div v-if="activeTerm.compositionItems?.length" class="py-1">
        <div class="mb-2.5 text-xs font-medium text-theme-textmuted">Components</div>
        <div class="space-y-3">
          <div
            v-for="item in activeTerm.compositionItems"
            :key="item.label"
            class="flex items-start gap-2.5"
          >
            <button
              v-if="item.geoKind"
              type="button"
              class="mt-1 shrink-0 cursor-pointer transition-colors disabled:cursor-not-allowed disabled:opacity-60"
              :class="
                levels[levelKeyForGeoKind(item.geoKind)]
                  ? 'text-[#2383e2] dark:text-[#4ea1f3]'
                  : 'text-theme-textmuted hover:text-theme-text'
              "
              :aria-pressed="levels[levelKeyForGeoKind(item.geoKind)]"
              :aria-label="`Toggle ${item.geoKind}s`"
              :disabled="levels[levelKeyForGeoKind(item.geoKind)] && activeCount === 1"
              @click="toggleLevel(levelKeyForGeoKind(item.geoKind))"
            >
              <span
                class="text-base"
                :class="
                  levels[levelKeyForGeoKind(item.geoKind)]
                    ? 'i-mdi-checkbox-marked'
                    : 'i-mdi-checkbox-blank-outline'
                "
                aria-hidden="true"
              />
            </button>
            <span
              v-else
              class="mt-1.5 inline-block size-2.5 shrink-0 rounded-xs"
              :class="item.dotClass"
              aria-hidden="true"
            />
            <div class="min-w-0 flex-1">
              <button
                v-if="item.geoKind"
                type="button"
                class="cursor-pointer text-left text-base font-medium text-theme-text transition-colors hover:text-[#2383e2] dark:hover:text-[#4ea1f3]"
                :disabled="levels[levelKeyForGeoKind(item.geoKind)] && activeCount === 1"
                @click="toggleLevel(levelKeyForGeoKind(item.geoKind))"
              >
                {{ item.label }}
              </button>
              <div v-else class="text-base font-medium text-theme-text">{{ item.label }}</div>
              <p class="mt-0.5 text-sm leading-relaxed text-theme-textmuted">
                {{ item.description }}
              </p>
              <div v-if="item.geoKind" class="relative mt-2 h-4 w-full overflow-hidden rounded">
                <div
                  v-for="span in geoSpansForKind(item.geoKind)"
                  :key="`${item.geoKind}-${span.label}`"
                  class="absolute inset-y-0 flex items-center justify-center border-r border-theme-background/70 text-[8.5px] font-medium leading-none last:border-r-0"
                  :class="span.darkText ? 'text-[#1f2937]' : 'text-white'"
                  :style="geoSpanStyle(span)"
                  :title="`${span.label} ${item.geoKind} (${formatHumanYearsAgo(span.startMya)} – ${formatHumanYearsAgo(span.endMya)})`"
                >
                  <span v-if="span.startMya - span.endMya >= 220" class="truncate px-0.5">
                    {{ span.startMya - span.endMya >= 600 ? span.label : span.shortLabel }}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- Biomass Breakdown & Methodology / References (for 'biomass' glossary entry) -->
      <template v-if="activeTerm.id === 'biomass'">
        <div class="rounded-lg border border-theme-border bg-theme-surface/40 p-3.5">
          <div class="mb-2.5 flex items-baseline justify-between gap-2">
            <span class="text-xs font-medium text-theme-textmuted">Biomass Breakdown</span>
            <span class="text-[11px] text-theme-textmuted">Total ~550 Gt C</span>
          </div>
          <div class="overflow-x-auto">
            <table class="w-full border-collapse text-left text-xs">
              <thead>
                <tr class="border-b border-theme-border text-[10.5px] text-theme-textmuted">
                  <th class="pb-1.5 pr-2 font-medium">Clade / Group</th>
                  <th class="pb-1.5 pr-2 text-right font-medium">Gt C</th>
                  <th class="pb-1.5 pr-2 text-right font-medium">% Earth</th>
                  <th class="pb-1.5 text-right font-medium">Uncert.</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-theme-border/50 tabular-nums">
                <tr v-for="row in [...BIOMASS_NODES].sort((a, b) => b.gtC - a.gtC)" :key="row.id">
                  <td class="py-1.5 pr-2">
                    <div class="flex items-center gap-1.5">
                      <span
                        class="inline-block size-2 shrink-0 rounded-full"
                        :style="{ backgroundColor: row.color }"
                        aria-hidden="true"
                      />
                      <span class="font-medium text-theme-text">
                        {{ row.shortLabel ?? row.label }}
                      </span>
                    </div>
                  </td>
                  <td class="py-1.5 pr-2 text-right font-mono font-semibold text-theme-text">
                    {{ formatGtC(row.gtC) }}
                  </td>
                  <td class="py-1.5 pr-2 text-right font-mono text-theme-textmuted">
                    {{ row.sharePct }}%
                  </td>
                  <td class="py-1.5 text-right font-mono text-[10.5px] text-theme-textmuted">
                    {{ row.uncertaintyFold }}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <div class="rounded-lg border border-theme-border bg-theme-surface/40 p-3.5">
          <div class="mb-2 text-xs font-medium text-theme-textmuted">
            Methodology &amp; References
          </div>
          <p class="mb-3 text-xs leading-relaxed text-theme-textmuted">
            Bar-On et al. (2018) report total Earth biomass as ~550 Gt C (sum of domain medians =
            545.2 Gt C: Eukaryota 468, Bacteria 70, Archaea 7, Viruses 0.2). Within Animals (~2 Gt C
            headline), individual phylum medians sum to ~2.59 Gt C due to independent log-normal
            uncertainty distributions.
          </p>
          <ol class="space-y-2.5 text-xs">
            <li
              v-for="(refItem, idx) in BIOMASS_REFERENCES"
              :key="refItem.id"
              class="border-t border-theme-border/50 pt-2 first:border-t-0 first:pt-0"
            >
              <div class="font-medium text-theme-text">
                {{ idx + 1 }}. {{ refItem.authors }} ({{ refItem.year }})
              </div>
              <div class="mt-0.5 text-theme-textmuted">
                <em>{{ refItem.title }}</em> · {{ refItem.journal }}
              </div>
              <div class="mt-0.5 text-[11px] text-theme-textmuted">
                {{ refItem.note }}
              </div>
              <a
                :href="refItem.url"
                target="_blank"
                rel="noopener noreferrer"
                class="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-[#2383e2] hover:underline dark:text-[#4ea1f3]"
              >
                <span class="i-mdi-open-in-new size-3" aria-hidden="true" />
                doi:{{ refItem.doi }}
              </a>
            </li>
          </ol>
        </div>
      </template>

      <!-- Longevity Data Sources (for 'lifespan' glossary entry) -->
      <template v-if="activeTerm.id === 'lifespan'">
        <div
          v-for="lifespanGroup in DATA_SOURCE_GROUPS.filter(g => g.id === 'lifespan')"
          :key="lifespanGroup.id"
          class="rounded-lg border border-theme-border bg-theme-surface/40 p-3.5"
        >
          <div class="mb-2 flex items-baseline justify-between gap-2">
            <span class="text-xs font-medium text-theme-textmuted">
              Data Sources &amp; References ({{ lifespanGroup.items.length }})
            </span>
            <span class="font-mono text-[11px] font-semibold text-theme-text">
              {{ lifespanGroup.totalSummary }}
            </span>
          </div>
          <ol class="space-y-2.5 text-xs">
            <li
              v-for="(refItem, idx) in lifespanGroup.items"
              :key="refItem.id"
              class="border-t border-theme-border/50 pt-2 first:border-t-0 first:pt-0"
            >
              <div class="flex items-baseline justify-between gap-2">
                <span class="font-medium text-theme-text"> {{ idx + 1 }}. {{ refItem.name }} </span>
                <span class="shrink-0 font-mono text-[11px] font-semibold text-theme-text">
                  {{ refItem.importedCount }}
                </span>
              </div>
              <div class="mt-0.5 text-theme-textmuted">{{ refItem.citation }}</div>
              <div class="mt-0.5 text-[11px] text-theme-textmuted">
                <span class="font-medium text-theme-text/80">{{ refItem.scope }}</span> —
                {{ refItem.notes }}
              </div>
              <a
                :href="refItem.url"
                target="_blank"
                rel="noopener noreferrer"
                class="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-[#2383e2] hover:underline dark:text-[#4ea1f3]"
              >
                <span class="i-mdi-open-in-new size-3" aria-hidden="true" />
                {{ refItem.doi ? `doi:${refItem.doi}` : refItem.url }}
              </a>
            </li>
          </ol>
        </div>
      </template>

      <!-- Genome Data Sources & Portals (for 'genome-size' glossary entry) -->
      <template v-if="activeTerm.id === 'genome-size'">
        <div class="rounded-lg border border-theme-border bg-theme-surface/40 p-3.5">
          <div class="mb-2 text-xs font-medium text-theme-textmuted">
            Data Sources &amp; References ({{ GENOME_DATA_SOURCES.length }})
          </div>
          <p class="mb-3 text-xs leading-relaxed text-theme-textmuted">
            Genome sizes, GC percentages, assembly levels, and gene counts are imported from one
            representative RefSeq/GenBank assembly per species across the NCBI Taxonomy backbone.
          </p>
          <ol class="space-y-2.5 text-xs">
            <li
              v-for="(refItem, idx) in GENOME_DATA_SOURCES"
              :key="refItem.id"
              class="border-t border-theme-border/50 pt-2 first:border-t-0 first:pt-0"
            >
              <div class="flex items-baseline justify-between gap-2">
                <span class="font-medium text-theme-text"> {{ idx + 1 }}. {{ refItem.name }} </span>
                <span class="shrink-0 font-mono text-[11px] font-semibold text-theme-text">
                  {{ refItem.importedCount }}
                </span>
              </div>
              <div class="mt-0.5 text-theme-textmuted">{{ refItem.citation }}</div>
              <div class="mt-0.5 text-[11px] text-theme-textmuted">
                <span class="font-medium text-theme-text/80">{{ refItem.scope }}</span> —
                {{ refItem.notes }}
              </div>
              <a
                :href="refItem.url"
                target="_blank"
                rel="noopener noreferrer"
                class="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-[#2383e2] hover:underline dark:text-[#4ea1f3]"
              >
                <span class="i-mdi-open-in-new size-3" aria-hidden="true" />
                {{ refItem.doi ? `doi:${refItem.doi}` : refItem.url }}
              </a>
            </li>
          </ol>
        </div>

        <div class="rounded-lg border border-theme-border bg-theme-surface/40 p-3.5">
          <div class="mb-2 text-xs font-medium text-theme-textmuted">
            Specialist Genome Portals ({{ GENOME_PORTALS.length }})
          </div>
          <ul class="divide-y divide-theme-border/60 text-xs">
            <li v-for="portal in GENOME_PORTALS" :key="portal.id" class="py-2 first:pt-0 last:pb-0">
              <a
                :href="portal.url"
                target="_blank"
                rel="noopener noreferrer"
                class="group/portal block"
              >
                <div class="flex items-baseline justify-between gap-2">
                  <span
                    class="font-medium text-theme-text group-hover/portal:text-[#2383e2] group-hover/portal:underline dark:group-hover/portal:text-[#4ea1f3]"
                  >
                    {{ portal.name }}
                  </span>
                  <span
                    class="shrink-0 text-[10px] uppercase tracking-[0.08em] text-theme-textmuted"
                  >
                    {{ portal.category }}
                  </span>
                </div>
                <div class="mt-0.5 text-[11px] leading-relaxed text-theme-textmuted">
                  {{ portal.coverage }} · {{ portal.description }}
                </div>
              </a>
            </li>
          </ul>
        </div>
      </template>

      <!-- All Data Sources & Imported Datapoints (for 'data-sources' glossary entry) -->
      <template v-if="activeTerm.id === 'data-sources'">
        <div
          v-for="group in DATA_SOURCE_GROUPS"
          :key="group.id"
          class="rounded-lg border border-theme-border bg-theme-surface/40 p-3.5"
        >
          <div class="mb-2.5 flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <div class="text-xs font-semibold text-theme-text">{{ group.title }}</div>
              <div class="text-[11px] text-theme-textmuted">{{ group.totalSummary }}</div>
            </div>
            <button
              v-if="group.glossaryTerm"
              type="button"
              class="inline-flex cursor-pointer items-center gap-1 rounded bg-theme-hover px-2 py-0.5 text-[11px] font-medium text-[#2383e2] hover:underline dark:text-[#4ea1f3]"
              @click="emit('select-term', group.glossaryTerm)"
            >
              <span>{{ group.glossaryLabel }}</span>
              <span class="i-mdi-chevron-right size-3.5" aria-hidden="true" />
            </button>
          </div>

          <ol class="space-y-2.5 text-xs">
            <li
              v-for="(refItem, idx) in group.items"
              :key="refItem.id"
              class="border-t border-theme-border/50 pt-2 first:border-t-0 first:pt-0"
            >
              <div class="flex items-baseline justify-between gap-2">
                <span class="font-medium text-theme-text"> {{ idx + 1 }}. {{ refItem.name }} </span>
                <span
                  class="shrink-0 rounded bg-theme-hover px-1.5 py-0.5 font-mono text-[10.5px] font-semibold tabular-nums text-theme-text"
                >
                  {{ refItem.importedCount }}
                </span>
              </div>
              <div class="mt-0.5 text-[11px] text-theme-textmuted">{{ refItem.citation }}</div>
              <div class="mt-0.5 text-[11px] text-theme-textmuted">
                <span class="font-medium text-theme-text/80">{{ refItem.scope }}</span> —
                {{ refItem.notes }}
              </div>
              <a
                :href="refItem.url"
                target="_blank"
                rel="noopener noreferrer"
                class="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-[#2383e2] hover:underline dark:text-[#4ea1f3]"
              >
                <span class="i-mdi-open-in-new size-3" aria-hidden="true" />
                {{ refItem.doi ? `doi:${refItem.doi}` : 'Open resource' }}
              </a>
            </li>
          </ol>
        </div>
      </template>

      <!-- 3D Model Portals & Imported Counts (for '3d-models' glossary entry) -->
      <div
        v-if="activeTerm.id === '3d-models'"
        class="rounded-lg border border-theme-border bg-theme-surface/40 p-3.5"
      >
        <div class="mb-2 text-xs font-medium text-theme-textmuted">
          3D Model Portals &amp; Imported Counts ({{ MODEL_3D_DATA_SOURCES.length }})
        </div>
        <p class="mb-3 text-xs leading-relaxed text-theme-textmuted">
          All 95 exact-species organism models and 14 scale comparison references are sourced from
          five open-licensed 3D repositories with per-model author and licence attribution.
        </p>
        <ol class="space-y-2.5 text-xs">
          <li
            v-for="(refItem, idx) in MODEL_3D_DATA_SOURCES"
            :key="refItem.id"
            class="border-t border-theme-border/50 pt-2 first:border-t-0 first:pt-0"
          >
            <div class="flex items-baseline justify-between gap-2">
              <span class="font-medium text-theme-text"> {{ idx + 1 }}. {{ refItem.name }} </span>
              <span
                class="shrink-0 rounded bg-theme-hover px-1.5 py-0.5 font-mono text-[10.5px] font-semibold tabular-nums text-theme-text"
              >
                {{ refItem.importedCount }}
              </span>
            </div>
            <div class="mt-0.5 text-[11px] text-theme-textmuted">{{ refItem.citation }}</div>
            <div class="mt-0.5 text-[11px] text-theme-textmuted">
              <span class="font-medium text-theme-text/80">{{ refItem.scope }}</span> —
              {{ refItem.notes }}
            </div>
            <a
              :href="refItem.url"
              target="_blank"
              rel="noopener noreferrer"
              class="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-[#2383e2] hover:underline dark:text-[#4ea1f3]"
            >
              <span class="i-mdi-open-in-new size-3" aria-hidden="true" />
              Open portal
            </a>
          </li>
        </ol>
      </div>

      <!-- Individual Body Size & Mass References (for 'body-size' glossary entry) -->
      <div
        v-if="activeTerm.id === 'body-size'"
        class="rounded-lg border border-theme-border bg-theme-surface/40 p-3.5"
      >
        <div class="mb-2 text-xs font-medium text-theme-textmuted">
          Data Sources &amp; References ({{ ORGANISM_SIZE_REFERENCES.length }})
        </div>
        <p class="mb-3 text-xs leading-relaxed text-theme-textmuted">
          Individual length, width, mass, and biovolume values are aggregated from peer-reviewed
          trait syntheses across all domains (prioritizing direct species measurements over genus or
          family medians).
        </p>
        <ol class="space-y-2.5 text-xs">
          <li
            v-for="(refItem, idx) in ORGANISM_SIZE_REFERENCES"
            :key="refItem.id"
            class="border-t border-theme-border/50 pt-2 first:border-t-0 first:pt-0"
          >
            <div class="font-medium text-theme-text">
              {{ idx + 1 }}. {{ refItem.authors }} ({{ refItem.year }})
            </div>
            <div class="mt-0.5 text-theme-textmuted">
              <em>{{ refItem.title }}</em> · {{ refItem.journal }}
            </div>
            <div class="mt-0.5 text-[11px] text-theme-textmuted">
              <span class="font-medium text-theme-text/80">{{ refItem.coverage }}</span> —
              {{ refItem.note }}
            </div>
            <a
              :href="refItem.url"
              target="_blank"
              rel="noopener noreferrer"
              class="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-[#2383e2] hover:underline dark:text-[#4ea1f3]"
            >
              <span class="i-mdi-open-in-new size-3" aria-hidden="true" />
              {{ refItem.doi ? `doi:${refItem.doi}` : refItem.shortLabel }}
            </a>
          </li>
        </ol>
      </div>

      <!-- Benchmark examples -->
      <div
        v-if="activeTerm.examples?.length"
        class="rounded-lg border border-theme-border bg-theme-surface/40 p-3.5"
      >
        <div class="mb-2 text-xs font-medium text-theme-textmuted">Typical Values</div>
        <div class="divide-y divide-theme-border/60 text-xs">
          <div
            v-for="ex in activeTerm.examples"
            :key="ex.label"
            class="flex items-baseline justify-between gap-2 py-2 first:pt-0 last:pb-0"
          >
            <div class="min-w-0">
              <div class="font-medium text-theme-text">{{ ex.label }}</div>
              <div v-if="ex.note" class="text-[11px] text-theme-textmuted">{{ ex.note }}</div>
            </div>
            <span class="shrink-0 font-mono text-xs font-semibold tabular-nums text-theme-text">
              {{ ex.value }}
            </span>
          </div>
        </div>
      </div>
    </div>

    <!-- Glossary Overview page (all entries) -->
    <div v-else class="mt-4 flex flex-col gap-3.5">
      <button
        v-for="term in GLOSSARY_TERMS"
        :key="term.id"
        type="button"
        class="group flex w-full cursor-pointer items-start justify-between gap-3 rounded-lg border border-theme-border bg-theme-surface/40 p-3.5 text-left transition-colors hover:border-[#2383e2]/60 hover:bg-theme-hover/60"
        @click="emit('select-term', term.id)"
      >
        <div class="min-w-0">
          <div class="flex flex-wrap items-center gap-2">
            <span
              class="text-base font-semibold text-theme-text group-hover:text-[#2383e2] dark:group-hover:text-[#4ea1f3]"
            >
              {{ term.title }}
            </span>
            <span class="rounded bg-theme-hover px-1.5 py-0.5 text-xs text-theme-textmuted">
              {{ term.category }}
            </span>
          </div>
          <p class="mt-1.5 text-sm leading-relaxed text-theme-textmuted">
            {{ term.shortSummary }}
          </p>
        </div>
        <span
          class="i-mdi-chevron-right mt-0.5 shrink-0 text-base text-theme-textmuted transition-transform group-hover:translate-x-0.5 group-hover:text-[#2383e2] dark:group-hover:text-[#4ea1f3]"
          aria-hidden="true"
        />
      </button>
    </div>
  </RightDetailDrawer>
</template>
