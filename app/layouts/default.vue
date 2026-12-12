<script setup lang="ts">
import { computed, ref, useRoute, useRouter, watch } from '#imports'
import { NuxtLink } from '#components'
import { useMediaQuery } from '@vueuse/core'
import GeoSpanDetailPanel from '~/components/GeoSpanDetailPanel.vue'
import GlossaryDetailPanel from '~/components/GlossaryDetailPanel.vue'
import SpeciesDetailPanel from '~/components/SpeciesDetailPanel.vue'
import TaxonDetailPanel from '~/components/TaxonDetailPanel.vue'
import TaxonomyTreePanel from '~/components/TaxonomyTreePanel.vue'
import { useDarkMode } from '~/composables/useDarkMode'
import { useGlossary } from '~/composables/useGlossary'
import { useSelectedSpecies } from '~/composables/useSelectedSpecies'
import {
  usePendingTreeSpeciesSelect,
  useSelectedTaxon,
  useSpeciesClade,
  useTreeNavTick,
} from '~/composables/useSpeciesTree'
import { findGeoSpanSelection } from '~/utils/geology'
import { GLOSSARY_TERMS, type GlossaryTermId } from '~/utils/glossary'
import type { GeoSpanSelection } from '#shared/types/genomes'

const route = useRoute()
const router = useRouter()
const { isDark, toggle: toggleDark } = useDarkMode()
const selectedSpecies = useSelectedSpecies()
const selectedTaxon = useSelectedTaxon()
const speciesClade = useSpeciesClade()
const pendingTreeSpeciesSelect = usePendingTreeSpeciesSelect()
const treeNavTick = useTreeNavTick()
const selectedGeoSpan = ref<GeoSpanSelection | null>(null)
const { glossaryOpen, selectedGlossaryTerm, openGlossary } = useGlossary()

const isMobile = useMediaQuery('(max-width: 767px)')
const isSpeciesPage = computed(() => route.path === '/' || route.path.startsWith('/species'))
const mobileLeftOpen = ref(false)
const mobileRightOpen = ref(false)
const hasRightPanel = computed(() =>
  Boolean(
    glossaryOpen.value || selectedSpecies.value || selectedTaxon.value || selectedGeoSpan.value
  )
)

// Auto-open the right slide-over drawer on mobile when a panel is activated
watch(
  [
    glossaryOpen,
    () => selectedSpecies.value?.species_taxid ?? null,
    () => selectedTaxon.value ?? null,
    () => selectedGeoSpan.value?.label ?? null,
  ],
  ([g, s, t, geo], [prevG, prevS, prevT, prevGeo]) => {
    if (!isMobile.value) return
    const active = Boolean(g || s || t || geo)
    const changed = g !== prevG || s !== prevS || t !== prevT || geo !== prevGeo
    if (active && changed) {
      mobileRightOpen.value = true
      mobileLeftOpen.value = false
    } else if (!active) {
      mobileRightOpen.value = false
    }
  }
)

function firstQueryStr(value: unknown): string {
  const v = Array.isArray(value) ? value[0] : value
  return typeof v === 'string' ? v : ''
}

function isGlossaryTermId(raw: string): raw is GlossaryTermId {
  return GLOSSARY_TERMS.some(t => t.id === raw)
}

function pushPanelQuery(panelParams: {
  species?: number
  taxon?: number
  geo?: string
  glossary?: string
}) {
  const nextQuery: Record<string, string> = {}
  for (const [k, v] of Object.entries(route.query)) {
    if (k === 'species' || k === 'taxon' || k === 'geo' || k === 'glossary') continue
    const str = firstQueryStr(v)
    if (str) nextQuery[k] = str
  }
  if (panelParams.species != null) nextQuery.species = String(panelParams.species)
  if (panelParams.taxon != null) nextQuery.taxon = String(panelParams.taxon)
  if (panelParams.geo) nextQuery.geo = panelParams.geo
  if (panelParams.glossary) nextQuery.glossary = panelParams.glossary

  void router.push({ path: route.path === '/species' ? '/' : route.path, query: nextQuery })
}

let syncingFromRoute = false

// Sync URL query <-> right sidepanel state so browser Back/Forward & deep links work
watch(
  () => route.query,
  query => {
    if (!isSpeciesPage.value) {
      selectedSpecies.value = null
      selectedTaxon.value = null
      selectedGeoSpan.value = null
      glossaryOpen.value = false
      selectedGlossaryTerm.value = null
      return
    }

    syncingFromRoute = true
    try {
      const glossaryRaw = firstQueryStr(query.glossary)
      const speciesRaw = Number(firstQueryStr(query.species))
      const taxonRaw = Number(firstQueryStr(query.taxon))
      const geoRaw = firstQueryStr(query.geo)

      if (glossaryRaw) {
        glossaryOpen.value = true
        selectedGlossaryTerm.value = isGlossaryTermId(glossaryRaw) ? glossaryRaw : null
      } else {
        glossaryOpen.value = false
        selectedGlossaryTerm.value = null
      }

      if (Number.isSafeInteger(speciesRaw) && speciesRaw > 0) {
        selectedTaxon.value = null
        selectedGeoSpan.value = null
        if (selectedSpecies.value?.species_taxid !== speciesRaw) {
          pendingTreeSpeciesSelect.value = speciesRaw
        }
      } else if (Number.isSafeInteger(taxonRaw) && taxonRaw !== 0) {
        selectedSpecies.value = null
        selectedGeoSpan.value = null
        selectedTaxon.value = taxonRaw
      } else if (geoRaw.includes(':')) {
        const [kindRaw, ...labelParts] = geoRaw.split(':')
        const kind = kindRaw === 'Eon' ? 'Eon' : kindRaw === 'Period' ? 'Period' : 'Era'
        const span = findGeoSpanSelection(kind, labelParts.join(':'))
        selectedSpecies.value = null
        selectedTaxon.value = null
        selectedGeoSpan.value = span
      } else {
        selectedSpecies.value = null
        selectedTaxon.value = null
        selectedGeoSpan.value = null
      }
    } finally {
      syncingFromRoute = false
    }
  },
  { immediate: true }
)

// Push ?species=<taxid> when a species row is clicked in the table
watch(
  () => selectedSpecies.value?.species_taxid ?? null,
  taxid => {
    if (syncingFromRoute || !isSpeciesPage.value || taxid == null) return
    if (Number(firstQueryStr(route.query.species)) !== taxid) {
      pushPanelQuery({ species: taxid })
    }
  }
)

// Push ?glossary=... when openGlossary() is called from HistogramChart or anywhere else
watch([glossaryOpen, selectedGlossaryTerm], ([open, term]) => {
  if (syncingFromRoute || !isSpeciesPage.value) return
  const expected = open ? (term ?? 'overview') : ''
  const currentQ = firstQueryStr(route.query.glossary)
  if (expected !== currentQ) {
    const base: { species?: number; taxon?: number; geo?: string; glossary?: string } = {}
    if (selectedSpecies.value) base.species = selectedSpecies.value.species_taxid
    else if (selectedTaxon.value) base.taxon = selectedTaxon.value
    else if (selectedGeoSpan.value) {
      base.geo = `${selectedGeoSpan.value.kind}:${selectedGeoSpan.value.label}`
    }
    if (expected) base.glossary = expected
    pushPanelQuery(base)
  }
})

function openSpeciesPanel(taxid: number) {
  pushPanelQuery({ species: taxid })
}

function openTaxonPanel(taxid: number) {
  glossaryOpen.value = false
  selectedGlossaryTerm.value = null
  selectedSpecies.value = null
  selectedGeoSpan.value = null
  selectedTaxon.value = taxid
  pushPanelQuery({ taxon: taxid })
}

function openGeoPanel(span: GeoSpanSelection) {
  pushPanelQuery({ geo: `${span.kind}:${span.label}` })
}

function openGlossaryPanel(termId: GlossaryTermId | null) {
  openGlossary(termId)
}

function closeRightPanel() {
  mobileRightOpen.value = false
  pushPanelQuery({})
}

function backFromGlossary() {
  const base: { species?: number; taxon?: number; geo?: string } = {}
  if (selectedSpecies.value) base.species = selectedSpecies.value.species_taxid
  else if (selectedTaxon.value) base.taxon = selectedTaxon.value
  else if (selectedGeoSpan.value) {
    base.geo = `${selectedGeoSpan.value.kind}:${selectedGeoSpan.value.label}`
  }
  pushPanelQuery(base)
}

function onTitleClick() {
  if (route.path !== '/' && !isSpeciesPage.value) {
    void router.push('/')
    return
  }
  navigateFromRightPanel({ taxid: 1, name: 'Life', speciesCount: 0 })
}

function navigateFromRightPanel(payload: { taxid: number; name: string; speciesCount: number }) {
  if (payload.taxid === 1) {
    speciesClade.value = null
  } else if (payload.speciesCount > 0) {
    speciesClade.value = { taxid: payload.taxid, name: payload.name }
  }
  treeNavTick.value++
  pushPanelQuery({ taxon: payload.taxid })
}
</script>

<template>
  <div class="relative flex h-screen overflow-hidden bg-theme-background text-theme-text">
    <!-- Desktop inline TaxonomyTreePanel -->
    <TaxonomyTreePanel
      v-if="isSpeciesPage && !isMobile"
      :active-clade-taxid="speciesClade?.taxid ?? null"
      @filter-clade="speciesClade = $event"
      @select-species="openSpeciesPanel"
      @select-taxon="openTaxonPanel"
      @select-geo="openGeoPanel"
    />

    <!-- Mobile Left Slide-Over Drawer for PhyloTree -->
    <Transition
      enter-active-class="transition-opacity duration-200 ease-out"
      leave-active-class="transition-opacity duration-150 ease-in"
      enter-from-class="opacity-0"
      leave-to-class="opacity-0"
    >
      <div
        v-if="isSpeciesPage && isMobile && mobileLeftOpen"
        class="fixed inset-0 z-40 bg-black/35 backdrop-blur-[1px]"
        aria-hidden="true"
        @click="mobileLeftOpen = false"
      />
    </Transition>
    <Transition
      enter-active-class="transition-transform duration-250 ease-out"
      leave-active-class="transition-transform duration-200 ease-in"
      enter-from-class="-translate-x-full"
      leave-to-class="-translate-x-full"
    >
      <div
        v-if="isSpeciesPage && isMobile && mobileLeftOpen"
        class="fixed inset-y-0 left-0 z-50 flex w-[88vw] max-w-[380px] bg-theme-background shadow-2xl"
      >
        <TaxonomyTreePanel
          class="!w-full"
          :active-clade-taxid="speciesClade?.taxid ?? null"
          @filter-clade="speciesClade = $event"
          @select-species="openSpeciesPanel"
          @select-taxon="openTaxonPanel"
          @select-geo="openGeoPanel"
        />
        <button
          type="button"
          class="n-btn absolute right-2 top-2 z-20 bg-theme-background/90 px-1.5 text-theme-textmuted shadow-xs"
          aria-label="Close taxonomy tree"
          @click="mobileLeftOpen = false"
        >
          <span class="i-mdi-close text-base" />
        </button>
      </div>
    </Transition>

    <div class="flex min-w-0 flex-1 flex-col overflow-hidden">
      <!-- Top bar -->
      <header
        class="relative z-20 flex h-11 shrink-0 items-center justify-between bg-theme-background/90 px-2 backdrop-blur sm:px-3"
      >
        <div class="relative z-10 flex items-center gap-1">
          <button
            v-if="isSpeciesPage && isMobile"
            type="button"
            class="n-btn px-2 text-xs"
            :class="mobileLeftOpen ? 'bg-theme-hover text-theme-text' : ''"
            title="Show taxonomy tree"
            aria-label="Show taxonomy tree"
            @click="((mobileLeftOpen = !mobileLeftOpen), (mobileRightOpen = false))"
          >
            <span class="i-carbon-tree-view text-sm" aria-hidden="true" />
            <span class="hidden sm:inline">Tree</span>
          </button>
        </div>

        <div class="pointer-events-none absolute inset-0 flex items-center justify-center">
          <button
            type="button"
            class="pointer-events-auto flex cursor-pointer items-center gap-1.5 rounded px-2 py-1 text-sm font-medium text-theme-text transition-colors hover:bg-theme-hover"
            title="Show Tree of Life overview"
            @click="onTitleClick"
          >
            <span class="i-mdi-dna text-base text-theme-textmuted" aria-hidden="true" />
            <span>Tree of Life</span>
          </button>
        </div>

        <div class="relative z-10 flex items-center gap-1">
          <NuxtLink
            to="/biomass"
            class="n-btn px-2 text-xs"
            :class="route.path === '/biomass' ? 'bg-theme-hover text-theme-text' : ''"
            title="Explore Earth Biomass Flow (~550 Gt C)"
            aria-label="Biomass"
          >
            <span class="i-mdi-chart-sankey text-sm" aria-hidden="true" />
            <span class="hidden sm:inline">Biomass</span>
          </NuxtLink>
          <button
            v-if="isSpeciesPage"
            type="button"
            class="n-btn px-2 text-xs"
            :class="glossaryOpen ? 'bg-theme-hover text-theme-text' : ''"
            title="Open metrics & terminology glossary"
            aria-label="Glossary"
            @click="glossaryOpen ? backFromGlossary() : openGlossaryPanel(null)"
          >
            <span class="i-mdi-book-open-variant-outline text-sm" aria-hidden="true" />
            <span class="hidden sm:inline">Glossary</span>
          </button>
          <button
            type="button"
            class="n-btn px-1.5"
            :title="isDark ? 'Switch to light mode' : 'Switch to dark mode'"
            :aria-label="isDark ? 'Switch to light mode' : 'Switch to dark mode'"
            @click="toggleDark"
          >
            <span :class="isDark ? 'i-carbon-sun' : 'i-carbon-moon'" class="text-base" />
          </button>
          <button
            v-if="isMobile && hasRightPanel"
            type="button"
            class="n-btn px-1.5 text-xs"
            :class="mobileRightOpen ? 'bg-theme-hover text-theme-text' : ''"
            title="Show details panel"
            aria-label="Show details panel"
            @click="((mobileRightOpen = !mobileRightOpen), (mobileLeftOpen = false))"
          >
            <span class="i-mdi-dock-right text-base" aria-hidden="true" />
          </button>
        </div>
      </header>

      <main
        class="min-h-0 flex-1"
        :class="isSpeciesPage ? 'overflow-hidden' : 'overflow-y-auto pb-24 scrollbar-thin'"
      >
        <slot />
      </main>
    </div>

    <!-- Mobile mid-edge slide tabs (left for PhyloTree, right for active Detail panel) -->
    <button
      v-if="isSpeciesPage && isMobile && !mobileLeftOpen"
      type="button"
      class="fixed left-0 top-1/2 z-30 flex -translate-y-1/2 cursor-pointer flex-col items-center gap-0.5 rounded-r-lg border border-l-0 border-theme-border bg-theme-background/95 px-1 py-2 text-theme-textmuted shadow-md backdrop-blur-sm transition-colors hover:text-theme-text"
      title="Open taxonomy tree"
      aria-label="Open taxonomy tree"
      @click="((mobileLeftOpen = true), (mobileRightOpen = false))"
    >
      <span class="i-carbon-tree-view text-sm" aria-hidden="true" />
      <span class="i-mdi-chevron-right text-xs" aria-hidden="true" />
    </button>

    <button
      v-if="isMobile && hasRightPanel && !mobileRightOpen"
      type="button"
      class="fixed right-0 top-1/2 z-30 flex -translate-y-1/2 cursor-pointer flex-col items-center gap-0.5 rounded-l-lg border border-r-0 border-theme-border bg-theme-background/95 px-1 py-2 text-theme-textmuted shadow-md backdrop-blur-sm transition-colors hover:text-theme-text"
      title="Open details panel"
      aria-label="Open details panel"
      @click="((mobileRightOpen = true), (mobileLeftOpen = false))"
    >
      <span class="i-mdi-chevron-left text-xs" aria-hidden="true" />
      <span class="i-mdi-dock-right text-sm" aria-hidden="true" />
    </button>

    <!-- Desktop inline Right Detail Panel -->
    <template v-if="!isMobile">
      <GlossaryDetailPanel
        v-if="glossaryOpen"
        :term-id="selectedGlossaryTerm"
        :can-go-back="Boolean(selectedSpecies || selectedTaxon || selectedGeoSpan)"
        @back="backFromGlossary"
        @close="closeRightPanel"
        @select-term="openGlossaryPanel($event)"
      />
      <SpeciesDetailPanel
        v-else-if="selectedSpecies"
        :species="selectedSpecies"
        @close="closeRightPanel"
        @select-taxon="navigateFromRightPanel"
        @select-geo="openGeoPanel"
        @select-glossary="openGlossaryPanel"
      />
      <TaxonDetailPanel
        v-else-if="selectedTaxon"
        :taxid="selectedTaxon"
        @close="closeRightPanel"
        @select-taxon="navigateFromRightPanel"
        @select-geo="openGeoPanel"
        @select-glossary="openGlossaryPanel"
      />
      <GeoSpanDetailPanel
        v-else-if="selectedGeoSpan"
        :span="selectedGeoSpan"
        @close="closeRightPanel"
        @select-geo="openGeoPanel"
      />
    </template>

    <!-- Mobile Right Slide-Over Drawer -->
    <Transition
      enter-active-class="transition-opacity duration-200 ease-out"
      leave-active-class="transition-opacity duration-150 ease-in"
      enter-from-class="opacity-0"
      leave-to-class="opacity-0"
    >
      <div
        v-if="isMobile && hasRightPanel && mobileRightOpen"
        class="fixed inset-0 z-40 bg-black/35 backdrop-blur-[1px]"
        aria-hidden="true"
        @click="mobileRightOpen = false"
      />
    </Transition>
    <Transition
      enter-active-class="transition-transform duration-250 ease-out"
      leave-active-class="transition-transform duration-200 ease-in"
      enter-from-class="translate-x-full"
      leave-to-class="translate-x-full"
    >
      <div
        v-if="isMobile && hasRightPanel && mobileRightOpen"
        class="fixed inset-y-0 right-0 z-50 flex w-[92vw] max-w-[420px] bg-theme-background shadow-2xl"
      >
        <GlossaryDetailPanel
          v-if="glossaryOpen"
          class="!w-full"
          :term-id="selectedGlossaryTerm"
          :can-go-back="Boolean(selectedSpecies || selectedTaxon || selectedGeoSpan)"
          @back="backFromGlossary"
          @close="closeRightPanel"
          @select-term="openGlossaryPanel($event)"
        />
        <SpeciesDetailPanel
          v-else-if="selectedSpecies"
          class="!w-full"
          :species="selectedSpecies"
          @close="closeRightPanel"
          @select-taxon="navigateFromRightPanel"
          @select-geo="openGeoPanel"
          @select-glossary="openGlossaryPanel"
        />
        <TaxonDetailPanel
          v-else-if="selectedTaxon"
          class="!w-full"
          :taxid="selectedTaxon"
          @close="closeRightPanel"
          @select-taxon="navigateFromRightPanel"
          @select-geo="openGeoPanel"
          @select-glossary="openGlossaryPanel"
        />
        <GeoSpanDetailPanel
          v-else-if="selectedGeoSpan"
          class="!w-full"
          :span="selectedGeoSpan"
          @close="closeRightPanel"
          @select-geo="openGeoPanel"
        />
      </div>
    </Transition>
  </div>
</template>
