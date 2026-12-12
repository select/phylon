<script setup lang="ts">
import { computed, ref, useHead } from '#imports'
import { NuxtLink } from '#components'
import BiomassFlowChart from '~/components/BiomassFlowChart.vue'
import PageHeader from '~/components/PageHeader.vue'
import {
  BIOMASS_NODES,
  BIOMASS_REFERENCES,
  buildTreeOfLifeRoute,
  formatGtC,
  getBiomassNode,
  getBiomassReference,
  getDescendantIds,
  type BiomassNode,
  type BiomassReference,
  type BiomassScaleMode,
} from '~/utils/biomass'

useHead({
  title: 'Earth Biomass Flow · Tree of Life',
})

type FocusPreset = {
  id: string
  label: string
  icon: string
}

const FOCUS_PRESETS: FocusPreset[] = [
  { id: 'life', label: 'All Life', icon: 'i-mdi-earth' },
  { id: 'eukaryota', label: 'Eukaryota', icon: 'i-mdi-leaf' },
  { id: 'animals', label: 'Animals (2 Gt C)', icon: 'i-mdi-paw' },
  { id: 'bacteria', label: 'Bacteria', icon: 'i-mdi-bacteria-outline' },
]

const SCALE_MODES: { value: BiomassScaleMode; label: string }[] = [
  { value: 'sqrt', label: 'Balanced (Sqrt)' },
  { value: 'linear', label: 'Linear' },
  { value: 'log', label: 'Log₁₀' },
]

type SortKey = 'label' | 'domain' | 'gtC' | 'sharePct' | 'parentSharePct'

const focusRootId = ref<string>('life')
const scaleMode = ref<BiomassScaleMode>('sqrt')
const selectedNodeId = ref<string | null>(null)
const sortKey = ref<SortKey>('gtC')
const sortDir = ref<'asc' | 'desc'>('desc')

const selectedNode = computed<BiomassNode | null>(() => {
  if (!selectedNodeId.value) return null
  return getBiomassNode(selectedNodeId.value) ?? null
})

const selectedNodeRefs = computed<BiomassReference[]>(() => {
  if (!selectedNode.value) return []
  return selectedNode.value.refIds
    .map(id => getBiomassReference(id))
    .filter((r): r is BiomassReference => Boolean(r))
})

const selectedNodeRoute = computed(() => {
  if (!selectedNode.value) return null
  return buildTreeOfLifeRoute(selectedNode.value)
})

function setFocusRoot(id: string) {
  focusRootId.value = id
  if (selectedNodeId.value && id !== 'life') {
    const allowed = getDescendantIds(id)
    allowed.add(id)
    if (!allowed.has(selectedNodeId.value)) {
      selectedNodeId.value = null
    }
  }
}

function toggleSort(key: SortKey) {
  if (sortKey.value === key) {
    sortDir.value = sortDir.value === 'desc' ? 'asc' : 'desc'
  } else {
    sortKey.value = key
    sortDir.value = key === 'label' || key === 'domain' ? 'asc' : 'desc'
  }
}

const activeFilterRootId = computed<string | null>(() => {
  if (selectedNodeId.value) return selectedNodeId.value
  if (focusRootId.value !== 'life') return focusRootId.value
  return null
})

const activeFilterNode = computed<BiomassNode | null>(() => {
  if (!activeFilterRootId.value) return null
  return getBiomassNode(activeFilterRootId.value) ?? null
})

const filteredNodes = computed<BiomassNode[]>(() => {
  const rootId = activeFilterRootId.value
  if (!rootId) return BIOMASS_NODES
  const allowed = getDescendantIds(rootId)
  allowed.add(rootId)
  return BIOMASS_NODES.filter(node => allowed.has(node.id))
})

const sortedNodes = computed<BiomassNode[]>(() => {
  const dir = sortDir.value === 'asc' ? 1 : -1
  return [...filteredNodes.value].sort((a, b) => {
    switch (sortKey.value) {
      case 'label':
        return a.label.localeCompare(b.label) * dir
      case 'domain':
        return a.domain.localeCompare(b.domain) * dir || b.gtC - a.gtC
      case 'sharePct':
        return (a.sharePct - b.sharePct) * dir
      case 'parentSharePct':
        return (a.parentSharePct - b.parentSharePct) * dir
      case 'gtC':
      default:
        return (a.gtC - b.gtC) * dir
    }
  })
})

function formatPct(pct: number): string {
  if (pct >= 10) return `${pct.toFixed(1)}%`
  if (pct >= 1) return `${pct.toFixed(2)}%`
  if (pct >= 0.01) return `${pct.toFixed(3)}%`
  return `${pct.toFixed(4)}%`
}

function getNodeRefs(node: BiomassNode): BiomassReference[] {
  return node.refIds
    .map(id => getBiomassReference(id))
    .filter((r): r is BiomassReference => Boolean(r))
}

function getRefUrl(id: string): string {
  return getBiomassReference(id)?.url ?? '#'
}

function handleTableRowClick(node: BiomassNode) {
  selectedNodeId.value = selectedNodeId.value === node.id ? null : node.id
}

function resetFilters() {
  selectedNodeId.value = null
  focusRootId.value = 'life'
}
</script>

<template>
  <div class="min-h-full pb-16">
    <PageHeader
      fluid
      compact
      title="Earth Biomass Flow"
      description="~550 Gt C across all life on Earth (Bar-On et al. 2018)"
    >
      <div class="flex flex-wrap items-center justify-between gap-3 pt-1">
        <!-- Quick-focus filter pills -->
        <div class="flex flex-wrap items-center gap-1.5" role="group" aria-label="Focus clade">
          <span class="mr-1 text-xs font-medium text-theme-textmuted">Focus:</span>
          <button
            v-for="preset in FOCUS_PRESETS"
            :key="preset.id"
            type="button"
            class="inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors"
            :class="
              focusRootId === preset.id
                ? 'border-theme-accent/50 bg-theme-accent/10 text-theme-text'
                : 'border-theme-border bg-theme-surface text-theme-textmuted hover:bg-theme-hover hover:text-theme-text'
            "
            @click="setFocusRoot(preset.id)"
          >
            <span :class="preset.icon" class="text-sm" aria-hidden="true" />
            <span>{{ preset.label }}</span>
          </button>
        </div>

        <!-- Scale Mode segmented toggle -->
        <div class="flex items-center gap-2">
          <span class="text-xs font-medium text-theme-textmuted">Scale:</span>
          <div
            class="inline-flex rounded-md border border-theme-border bg-theme-surface p-0.5 text-xs"
            role="group"
            aria-label="Biomass scale mode"
          >
            <button
              v-for="mode in SCALE_MODES"
              :key="mode.value"
              type="button"
              class="cursor-pointer rounded px-2.5 py-1 transition-colors"
              :class="
                scaleMode === mode.value
                  ? 'bg-theme-background font-medium text-theme-text shadow-xs'
                  : 'text-theme-textmuted hover:text-theme-text'
              "
              @click="scaleMode = mode.value"
            >
              {{ mode.label }}
            </button>
          </div>
        </div>
      </div>
    </PageHeader>

    <main class="mx-auto mt-4 w-full max-w-[1280px] space-y-6 px-2 sm:px-3 md:px-4">
      <!-- Flow Diagram Card -->
      <section class="n-card overflow-hidden p-3 sm:p-4" aria-label="Earth biomass flow diagram">
        <BiomassFlowChart
          :nodes="BIOMASS_NODES"
          :scale-mode="scaleMode"
          :focus-root-id="focusRootId"
          :selected-node-id="selectedNodeId"
          @select-node="selectedNodeId = $event"
        />
      </section>

      <!-- Pinned-Node Detail Banner -->
      <section
        v-if="selectedNode"
        class="n-card border-l-4 p-4 shadow-xs"
        :style="{ borderLeftColor: selectedNode.color }"
        aria-label="Selected clade details"
      >
        <div class="flex flex-wrap items-start justify-between gap-4">
          <div class="min-w-0 flex-1 space-y-2">
            <div class="flex flex-wrap items-center gap-2">
              <span
                class="inline-flex size-7 items-center justify-center rounded-md text-base text-white"
                :style="{ backgroundColor: selectedNode.color }"
                aria-hidden="true"
              >
                <span :class="selectedNode.icon" />
              </span>
              <h2 class="text-base font-semibold text-theme-text">
                {{ selectedNode.label }}
              </h2>
              <span class="n-chip border border-theme-border bg-theme-surface text-theme-textmuted">
                {{ selectedNode.domain }}
              </span>
              <span class="n-chip bg-theme-surface font-semibold tabular-nums text-theme-text">
                {{ formatGtC(selectedNode.gtC) }}
              </span>
              <span class="text-xs tabular-nums text-theme-textmuted">
                {{ formatPct(selectedNode.sharePct) }} of Earth
                <template v-if="selectedNode.parentId">
                  · {{ formatPct(selectedNode.parentSharePct) }} of parent
                </template>
              </span>
            </div>

            <p class="text-sm text-theme-textmuted">
              <span class="font-medium text-theme-text">{{ selectedNode.uncertaintyFold }}</span>
              — {{ selectedNode.uncertaintyNote }}
            </p>

            <div class="flex flex-wrap items-center gap-1.5 pt-0.5">
              <span class="text-xs text-theme-textmuted">Sources:</span>
              <a
                v-for="citation in selectedNodeRefs"
                :key="citation.id"
                :href="citation.url"
                target="_blank"
                rel="noopener noreferrer"
                class="n-chip border border-theme-border bg-theme-surface text-theme-text transition-colors hover:border-theme-accent/60 hover:bg-theme-hover"
              >
                <span>{{ citation.shortLabel }}</span>
                <span
                  class="i-mdi-open-in-new text-[11px] text-theme-textmuted"
                  aria-hidden="true"
                />
              </a>
            </div>
          </div>

          <div class="flex shrink-0 items-center gap-2">
            <NuxtLink
              v-if="selectedNodeRoute"
              :to="selectedNodeRoute"
              class="inline-flex items-center gap-1.5 rounded-md bg-theme-accent px-3 py-1.5 text-xs font-medium text-white transition-opacity hover:opacity-90"
            >
              <span>Explore in Tree of Life</span>
              <span class="i-mdi-arrow-right text-sm" aria-hidden="true" />
            </NuxtLink>
            <button
              type="button"
              class="inline-flex cursor-pointer items-center gap-1 rounded-md border border-theme-border bg-theme-surface px-2.5 py-1.5 text-xs font-medium text-theme-textmuted transition-colors hover:bg-theme-hover hover:text-theme-text"
              @click="selectedNodeId = null"
            >
              <span class="i-mdi-close text-sm" aria-hidden="true" />
              <span>Clear</span>
            </button>
          </div>
        </div>
      </section>

      <!-- 3 Concise Key Insight Cards -->
      <section aria-label="Key biomass insights">
        <div class="grid grid-cols-1 gap-3 md:grid-cols-3">
          <article class="n-card flex flex-col justify-between p-4">
            <div>
              <div
                class="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-emerald-600 dark:text-emerald-400"
              >
                <span class="i-mdi-sprout-outline text-base" aria-hidden="true" />
                <span>Plants = 82% of All Life</span>
              </div>
              <p class="mt-2 text-sm leading-relaxed text-theme-textmuted">
                Land plants (<span class="font-medium text-theme-text">449 Gt C</span>) and marine
                plants/algae (<span class="font-medium text-theme-text">1 Gt C</span>) account for
                ~450 of Earth's 550 Gt C, dominated by terrestrial woody stems and roots.
              </p>
            </div>
            <div class="mt-3 pt-2 border-t border-theme-border/60 text-xs text-theme-textmuted">
              Source:
              <a
                :href="getRefUrl('bar-on-2018')"
                target="_blank"
                rel="noopener noreferrer"
                class="n-link inline-flex items-center gap-0.5"
              >
                Bar-On et al. 2018
                <span class="i-mdi-open-in-new text-[11px]" aria-hidden="true" />
              </a>
            </div>
          </article>

          <article class="n-card flex flex-col justify-between p-4">
            <div>
              <div
                class="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-rose-600 dark:text-rose-400"
              >
                <span class="i-mdi-paw text-base" aria-hidden="true" />
                <span>Humans + Livestock vs. Wild Mammals</span>
              </div>
              <p class="mt-2 text-sm leading-relaxed text-theme-textmuted">
                Humans (<span class="font-medium text-theme-text">0.06 Gt C</span>) and livestock
                (<span class="font-medium text-theme-text">0.1 Gt C</span>) outweigh all wild
                mammals (<span class="font-medium text-theme-text">0.007 Gt C</span>) by more than
                20-fold—roughly 96% of mammal biomass.
              </p>
            </div>
            <div
              class="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-theme-border/60 pt-2 text-xs text-theme-textmuted"
            >
              <span>Sources:</span>
              <a
                :href="getRefUrl('bar-on-2018')"
                target="_blank"
                rel="noopener noreferrer"
                class="n-link inline-flex items-center gap-0.5"
              >
                Bar-On et al. 2018
                <span class="i-mdi-open-in-new text-[11px]" aria-hidden="true" />
              </a>
              <span>·</span>
              <a
                :href="getRefUrl('greenspoon-2023')"
                target="_blank"
                rel="noopener noreferrer"
                class="n-link inline-flex items-center gap-0.5"
              >
                Greenspoon et al. 2023
                <span class="i-mdi-open-in-new text-[11px]" aria-hidden="true" />
              </a>
            </div>
          </article>

          <article class="n-card flex flex-col justify-between p-4">
            <div>
              <div
                class="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-indigo-600 dark:text-indigo-400"
              >
                <span class="i-mdi-layers-triple-outline text-base" aria-hidden="true" />
                <span>Deep Subsurface Prokaryotes</span>
              </div>
              <p class="mt-2 text-sm leading-relaxed text-theme-textmuted">
                Roughly 90% of Bacteria (<span class="font-medium text-theme-text">60 Gt C</span>)
                and most Archaea (<span class="font-medium text-theme-text">7 Gt C</span>) live in
                deep continental and marine subsurface aquifers and sediments, with ~10-fold
                uncertainty.
              </p>
            </div>
            <div
              class="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-theme-border/60 pt-2 text-xs text-theme-textmuted"
            >
              <span>Sources:</span>
              <a
                :href="getRefUrl('bar-on-2018')"
                target="_blank"
                rel="noopener noreferrer"
                class="n-link inline-flex items-center gap-0.5"
              >
                Bar-On et al. 2018
                <span class="i-mdi-open-in-new text-[11px]" aria-hidden="true" />
              </a>
              <span>·</span>
              <a
                :href="getRefUrl('magnabosco-2018')"
                target="_blank"
                rel="noopener noreferrer"
                class="n-link inline-flex items-center gap-0.5"
              >
                Magnabosco et al. 2018
                <span class="i-mdi-open-in-new text-[11px]" aria-hidden="true" />
              </a>
            </div>
          </article>
        </div>
      </section>

      <!-- Sortable Breakdown Table -->
      <section class="n-card overflow-hidden" aria-label="Biomass breakdown table">
        <div
          class="flex flex-wrap items-center justify-between gap-2 border-b border-theme-border px-4 py-3"
        >
          <div class="flex items-center gap-2">
            <span class="i-mdi-table text-base text-theme-textmuted" aria-hidden="true" />
            <h2 class="text-sm font-semibold text-theme-text">Biomass Breakdown</h2>
            <span class="n-chip bg-theme-surface tabular-nums text-theme-textmuted">
              {{ sortedNodes.length }} {{ sortedNodes.length === 1 ? 'group' : 'groups' }}
            </span>
            <span
              v-if="activeFilterNode"
              class="n-chip border border-theme-accent/40 bg-theme-accent/10 text-theme-text"
            >
              Subtree: {{ activeFilterNode.shortLabel ?? activeFilterNode.label }}
            </span>
          </div>

          <button v-if="activeFilterNode" type="button" class="n-btn text-xs" @click="resetFilters">
            <span class="i-mdi-filter-remove-outline text-sm" aria-hidden="true" />
            <span>Show all clades</span>
          </button>
        </div>

        <div class="overflow-x-auto scrollbar-thin">
          <table class="w-full min-w-[820px] border-collapse">
            <thead class="bg-theme-surface/60">
              <tr>
                <th class="n-th pl-4">
                  <button
                    type="button"
                    class="inline-flex cursor-pointer items-center gap-1 hover:text-theme-text"
                    @click="toggleSort('label')"
                  >
                    <span>Clade</span>
                    <span
                      v-if="sortKey === 'label'"
                      :class="sortDir === 'asc' ? 'i-mdi-arrow-up' : 'i-mdi-arrow-down'"
                      class="text-xs text-theme-text"
                      aria-hidden="true"
                    />
                  </button>
                </th>
                <th class="n-th">
                  <button
                    type="button"
                    class="inline-flex cursor-pointer items-center gap-1 hover:text-theme-text"
                    @click="toggleSort('domain')"
                  >
                    <span>Domain</span>
                    <span
                      v-if="sortKey === 'domain'"
                      :class="sortDir === 'asc' ? 'i-mdi-arrow-up' : 'i-mdi-arrow-down'"
                      class="text-xs text-theme-text"
                      aria-hidden="true"
                    />
                  </button>
                </th>
                <th class="n-th text-right">
                  <button
                    type="button"
                    class="inline-flex cursor-pointer items-center justify-end gap-1 hover:text-theme-text"
                    @click="toggleSort('gtC')"
                  >
                    <span>Biomass (Gt C)</span>
                    <span
                      v-if="sortKey === 'gtC'"
                      :class="sortDir === 'asc' ? 'i-mdi-arrow-up' : 'i-mdi-arrow-down'"
                      class="text-xs text-theme-text"
                      aria-hidden="true"
                    />
                  </button>
                </th>
                <th class="n-th text-right">
                  <button
                    type="button"
                    class="inline-flex cursor-pointer items-center justify-end gap-1 hover:text-theme-text"
                    @click="toggleSort('sharePct')"
                  >
                    <span>% Earth</span>
                    <span
                      v-if="sortKey === 'sharePct'"
                      :class="sortDir === 'asc' ? 'i-mdi-arrow-up' : 'i-mdi-arrow-down'"
                      class="text-xs text-theme-text"
                      aria-hidden="true"
                    />
                  </button>
                </th>
                <th class="n-th text-right">
                  <button
                    type="button"
                    class="inline-flex cursor-pointer items-center justify-end gap-1 hover:text-theme-text"
                    @click="toggleSort('parentSharePct')"
                  >
                    <span>% Parent</span>
                    <span
                      v-if="sortKey === 'parentSharePct'"
                      :class="sortDir === 'asc' ? 'i-mdi-arrow-up' : 'i-mdi-arrow-down'"
                      class="text-xs text-theme-text"
                      aria-hidden="true"
                    />
                  </button>
                </th>
                <th class="n-th">Uncertainty</th>
                <th class="n-th">Source</th>
                <th class="n-th pr-4 text-right">Tree of Life</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="node in sortedNodes"
                :key="node.id"
                class="cursor-pointer transition-colors hover:bg-theme-hover"
                :class="selectedNodeId === node.id ? 'bg-theme-selection/40' : ''"
                @click="handleTableRowClick(node)"
              >
                <td class="n-td pl-4">
                  <div class="flex items-center gap-2">
                    <span
                      class="inline-block size-2 shrink-0 rounded-full"
                      :style="{ backgroundColor: node.color }"
                      aria-hidden="true"
                    />
                    <span
                      :class="node.icon"
                      class="shrink-0 text-base text-theme-textmuted"
                      aria-hidden="true"
                    />
                    <span class="font-medium text-theme-text">{{ node.label }}</span>
                  </div>
                </td>
                <td class="n-td">
                  <span
                    class="n-chip border border-theme-border bg-theme-surface text-theme-textmuted"
                  >
                    {{ node.domain }}
                  </span>
                </td>
                <td class="n-td text-right font-medium tabular-nums text-theme-text">
                  <span>{{ formatGtC(node.gtC) }}</span>
                  <span
                    v-if="node.gtC < 0.01"
                    class="ml-1 text-xs font-normal text-theme-textmuted"
                  >
                    ({{ node.gtC }} Gt C)
                  </span>
                </td>
                <td class="n-td text-right tabular-nums text-theme-textmuted">
                  {{ formatPct(node.sharePct) }}
                </td>
                <td class="n-td text-right tabular-nums text-theme-textmuted">
                  {{ node.parentId ? formatPct(node.parentSharePct) : '—' }}
                </td>
                <td class="n-td">
                  <span class="text-xs text-theme-textmuted" :title="node.uncertaintyNote">
                    {{ node.uncertaintyFold }}
                  </span>
                </td>
                <td class="n-td" @click.stop>
                  <div class="flex flex-wrap items-center gap-1">
                    <a
                      v-for="citation in getNodeRefs(node)"
                      :key="citation.id"
                      :href="citation.url"
                      target="_blank"
                      rel="noopener noreferrer"
                      class="n-chip border border-theme-border bg-theme-surface text-theme-textmuted transition-colors hover:border-theme-accent/60 hover:text-theme-text"
                      :title="citation.title"
                    >
                      <span>{{ citation.shortLabel.split(' (')[0] }}</span>
                      <span class="i-mdi-open-in-new text-[10px]" aria-hidden="true" />
                    </a>
                  </div>
                </td>
                <td class="n-td pr-4 text-right" @click.stop>
                  <NuxtLink
                    v-if="buildTreeOfLifeRoute(node)"
                    :to="buildTreeOfLifeRoute(node)!"
                    class="inline-flex items-center gap-1 rounded border border-theme-border bg-theme-surface px-2 py-0.5 text-xs font-medium text-theme-text transition-colors hover:border-theme-accent/60 hover:bg-theme-hover"
                  >
                    <span>Explore</span>
                    <span
                      class="i-mdi-arrow-top-right text-xs text-theme-textmuted"
                      aria-hidden="true"
                    />
                  </NuxtLink>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <!-- Methodology & References -->
      <section class="n-card p-5" aria-label="Methodology and references">
        <div class="flex items-center gap-2">
          <span
            class="i-mdi-book-open-variant-outline text-lg text-theme-textmuted"
            aria-hidden="true"
          />
          <h2 class="text-base font-semibold text-theme-text">Methodology &amp; References</h2>
        </div>

        <div
          class="mt-3 rounded-md border border-theme-border bg-theme-surface/70 p-3.5 text-sm leading-relaxed text-theme-textmuted"
        >
          <span class="font-semibold text-theme-text">Accounting Note:</span>
          Bar-On et al. (2018) report total Earth biomass as
          <span class="font-medium text-theme-text">~550 Gt C</span> (sum of Table 1 medians = 545.2
          Gt C: Eukaryota 468 + Bacteria 70 + Archaea 7 + Viruses 0.2). Within Animals (~2 Gt C
          headline), individual phylum and group medians sum to ~2.59 Gt C due to independent
          log-normal uncertainty distributions. Percentages of Earth total are computed against 550
          Gt C, while ribbon widths normalize child shares smoothly against their parent's visual
          height across Balanced (Sqrt), Linear, and Log₁₀ scales.
        </div>

        <ol class="mt-4 space-y-3">
          <li
            v-for="(refItem, idx) in BIOMASS_REFERENCES"
            :key="refItem.id"
            class="flex gap-3 border-b border-theme-border/60 pb-3 text-sm last:border-b-0 last:pb-0"
          >
            <span class="mt-0.5 w-5 shrink-0 font-mono text-xs text-theme-textmuted">
              [{{ idx + 1 }}]
            </span>
            <div class="min-w-0 flex-1 space-y-1">
              <div class="leading-snug text-theme-text">
                <span>{{ refItem.authors }} ({{ refItem.year }}). </span>
                <span class="font-medium">{{ refItem.title }}. </span>
                <span class="italic text-theme-textmuted">{{ refItem.journal }}.</span>
              </div>
              <p class="text-xs leading-relaxed text-theme-textmuted">
                {{ refItem.note }}
              </p>
              <div>
                <a
                  :href="refItem.url"
                  target="_blank"
                  rel="noopener noreferrer"
                  class="n-link inline-flex items-center gap-1 font-mono text-xs"
                >
                  <span>doi:{{ refItem.doi }}</span>
                  <span class="i-mdi-open-in-new text-[11px]" aria-hidden="true" />
                </a>
              </div>
            </div>
          </li>
        </ol>
      </section>
    </main>
  </div>
</template>
