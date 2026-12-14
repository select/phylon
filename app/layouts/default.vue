<script setup lang="ts">
import { computed, ref, useRoute, useRouter, watch } from '#imports'
import { onClickOutside, onKeyStroke } from '@vueuse/core'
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
const { isDark, toggle: toggleDark, setDark } = useDarkMode()
const selectedSpecies = useSelectedSpecies()
const selectedTaxon = useSelectedTaxon()
const speciesClade = useSpeciesClade()
const pendingTreeSpeciesSelect = usePendingTreeSpeciesSelect()
const treeNavTick = useTreeNavTick()
const selectedGeoSpan = ref<GeoSpanSelection | null>(null)
const { glossaryOpen, selectedGlossaryTerm, openGlossary } = useGlossary()

const isMobile = useMediaQuery('(max-width: 767px)')
const isSpeciesPage = computed(() => route.path === '/' || route.path.startsWith('/species'))
type MobilePanel = 'tree' | 'main' | 'details'
const MOBILE_PANEL_ORDER: readonly MobilePanel[] = ['tree', 'main', 'details']
/** Full-screen panel shown on mobile; switched via the bottom navigation bar. */
const mobilePanel = ref<MobilePanel>('main')
/** Mount the (heavy) tree panel lazily on first visit, then keep it alive. */
const treeMounted = ref(false)
const mobileMenuOpen = ref(false)
const mobileMenuEl = ref<HTMLElement | null>(null)
const mobileMenuButtonEl = ref<HTMLElement | null>(null)

onClickOutside(mobileMenuEl, () => (mobileMenuOpen.value = false), {
  ignore: [mobileMenuButtonEl],
})
onKeyStroke('Escape', () => (mobileMenuOpen.value = false))

const hasRightPanel = computed(() =>
  Boolean(
    glossaryOpen.value || selectedSpecies.value || selectedTaxon.value || selectedGeoSpan.value
  )
)

const showMobileNav = computed(() => isMobile.value && isSpeciesPage.value)

const detailsNavLabel = computed(() => {
  if (glossaryOpen.value) return 'Glossary'
  if (selectedSpecies.value) return 'Species'
  if (selectedTaxon.value) return 'Taxon'
  if (selectedGeoSpan.value) return 'Era'
  return 'Details'
})

const detailsNavIcon = computed(() => {
  if (glossaryOpen.value) return 'i-mdi-book-open-variant-outline'
  if (selectedSpecies.value) return 'i-mdi-paw'
  if (selectedTaxon.value) return 'i-carbon-tree-view-alt'
  if (selectedGeoSpan.value) return 'i-mdi-layers-triple-outline'
  return 'i-mdi-dock-right'
})

const mobileNavItems = computed(() => [
  { id: 'tree' as const, label: 'Tree', icon: 'i-carbon-tree-view', disabled: false },
  { id: 'main' as const, label: 'Table', icon: 'i-carbon-data-table', disabled: false },
  {
    id: 'details' as const,
    label: detailsNavLabel.value,
    icon: detailsNavIcon.value,
    disabled: !hasRightPanel.value,
  },
])

function showMobilePanel(panel: MobilePanel) {
  if (panel === 'details' && !hasRightPanel.value) return
  if (panel === 'tree') treeMounted.value = true
  mobilePanel.value = panel
  mobileMenuOpen.value = false
}

/** Horizontal offset class so panels slide left/right relative to the active one. */
function mobilePanelOffsetClass(panel: MobilePanel): string {
  const delta = MOBILE_PANEL_ORDER.indexOf(panel) - MOBILE_PANEL_ORDER.indexOf(mobilePanel.value)
  if (delta === 0) return 'translate-x-0'
  return delta < 0
    ? 'pointer-events-none invisible -translate-x-full'
    : 'pointer-events-none invisible translate-x-full'
}

function toggleGlossaryFromMenu() {
  mobileMenuOpen.value = false
  if (glossaryOpen.value) backFromGlossary()
  else openGlossaryPanel(null)
}

// Leaving the mobile layout: reset to the default panel so desktop is unaffected on return.
watch(isMobile, mobile => {
  if (!mobile) {
    mobilePanel.value = 'main'
    mobileMenuOpen.value = false
  }
})

// Auto-switch to the details panel on mobile when a panel is activated (except from the tree)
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
    // Tree selections (taxon/species/era) stay on the tree; the Details tab becomes available.
    // Explicitly opening the glossary still switches over.
    const glossaryOpened = Boolean(g) && !prevG
    if (active && changed && (mobilePanel.value !== 'tree' || glossaryOpened)) {
      mobilePanel.value = 'details'
    } else if (!active && mobilePanel.value === 'details') {
      mobilePanel.value = 'main'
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
  if (mobilePanel.value === 'details') mobilePanel.value = 'main'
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
  <div class="relative flex h-dvh overflow-hidden bg-theme-background text-theme-text">
    <!-- Desktop inline TaxonomyTreePanel -->
    <TaxonomyTreePanel
      v-if="isSpeciesPage && !isMobile"
      :active-clade-taxid="speciesClade?.taxid ?? null"
      @filter-clade="speciesClade = $event"
      @select-species="openSpeciesPanel"
      @select-taxon="openTaxonPanel"
      @select-geo="openGeoPanel"
    />

    <div class="flex min-w-0 flex-1 flex-col overflow-hidden">
      <!-- Top bar -->
      <header
        class="relative z-30 flex h-11 shrink-0 items-center justify-between bg-theme-background/90 px-2 backdrop-blur sm:px-3"
      >
        <div class="relative z-10 flex items-center gap-1">
          <template v-if="isMobile">
            <button
              ref="mobileMenuButtonEl"
              type="button"
              class="n-btn px-1.5"
              :class="mobileMenuOpen ? 'bg-theme-hover text-theme-text' : ''"
              aria-label="Open menu"
              aria-haspopup="menu"
              :aria-expanded="mobileMenuOpen"
              @click="mobileMenuOpen = !mobileMenuOpen"
            >
              <span
                :class="mobileMenuOpen ? 'i-mdi-close' : 'i-mdi-menu'"
                class="text-lg"
                aria-hidden="true"
              />
            </button>

            <Transition
              enter-active-class="transition duration-150 ease-out"
              leave-active-class="transition duration-100 ease-in"
              enter-from-class="opacity-0 -translate-y-1"
              leave-to-class="opacity-0 -translate-y-1"
            >
              <div
                v-if="mobileMenuOpen"
                ref="mobileMenuEl"
                role="menu"
                class="absolute left-0 top-full z-50 mt-1 w-64 rounded-xl border border-theme-border bg-theme-background p-2 text-sm shadow-2xl"
              >
                <div
                  class="px-2 pb-1 pt-0.5 text-[10px] font-medium uppercase text-theme-textmuted"
                >
                  Appearance
                </div>
                <div
                  class="mx-1 mb-2 grid grid-cols-2 rounded-lg border border-theme-border bg-theme-surface p-0.5 text-xs"
                  role="group"
                  aria-label="Color theme"
                >
                  <button
                    type="button"
                    role="menuitemradio"
                    :aria-checked="!isDark"
                    class="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-md px-2 py-1.5 transition-colors"
                    :class="
                      !isDark
                        ? 'bg-theme-background font-medium text-theme-text shadow-xs'
                        : 'text-theme-textmuted hover:text-theme-text'
                    "
                    @click="setDark(false)"
                  >
                    <span class="i-carbon-sun text-sm" aria-hidden="true" />Light
                  </button>
                  <button
                    type="button"
                    role="menuitemradio"
                    :aria-checked="isDark"
                    class="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-md px-2 py-1.5 transition-colors"
                    :class="
                      isDark
                        ? 'bg-theme-background font-medium text-theme-text shadow-xs'
                        : 'text-theme-textmuted hover:text-theme-text'
                    "
                    @click="setDark(true)"
                  >
                    <span class="i-carbon-moon text-sm" aria-hidden="true" />Dark
                  </button>
                </div>

                <template v-if="isSpeciesPage">
                  <div class="my-1 border-t border-theme-border" />
                  <button
                    type="button"
                    role="menuitemcheckbox"
                    :aria-checked="glossaryOpen"
                    class="flex w-full cursor-pointer items-center gap-2.5 rounded-md px-2 py-2 text-left transition-colors hover:bg-theme-hover"
                    :class="glossaryOpen ? 'font-medium text-theme-text' : ''"
                    @click="toggleGlossaryFromMenu"
                  >
                    <span
                      class="i-mdi-book-open-variant-outline text-base text-theme-textmuted"
                      aria-hidden="true"
                    />
                    <span class="flex-1">Glossary</span>
                    <span
                      v-if="glossaryOpen"
                      class="i-mdi-check text-base text-theme-accent"
                      aria-hidden="true"
                    />
                  </button>

                  <div class="my-1 border-t border-theme-border" />
                  <div
                    class="px-2 pb-1 pt-0.5 text-[10px] font-medium uppercase text-theme-textmuted"
                  >
                    Panels
                  </div>
                  <button
                    v-for="item in mobileNavItems"
                    :key="item.id"
                    type="button"
                    role="menuitemradio"
                    :aria-checked="mobilePanel === item.id"
                    :disabled="item.disabled"
                    class="flex w-full items-center gap-2.5 rounded-md px-2 py-2 text-left transition-colors"
                    :class="
                      item.disabled
                        ? 'cursor-default text-theme-textmuted/50'
                        : 'cursor-pointer hover:bg-theme-hover'
                    "
                    @click="showMobilePanel(item.id)"
                  >
                    <span
                      :class="item.icon"
                      class="text-base text-theme-textmuted"
                      aria-hidden="true"
                    />
                    <span class="flex-1">{{ item.label }}</span>
                    <span
                      v-if="mobilePanel === item.id"
                      class="i-mdi-check text-base text-theme-accent"
                      aria-hidden="true"
                    />
                  </button>
                </template>

                <div class="my-1 border-t border-theme-border" />
                <a
                  href="https://github.com/select/tree-of-life"
                  target="_blank"
                  rel="noopener noreferrer"
                  role="menuitem"
                  class="flex w-full items-center gap-2.5 rounded-md px-2 py-2 text-left transition-colors hover:bg-theme-hover"
                  @click="mobileMenuOpen = false"
                >
                  <span class="i-mdi-github text-base text-theme-textmuted" aria-hidden="true" />
                  <span class="flex-1">Source on GitHub</span>
                  <span
                    class="i-mdi-open-in-new text-sm text-theme-textmuted/70"
                    aria-hidden="true"
                  />
                </a>
              </div>
            </Transition>
          </template>
        </div>

        <div class="pointer-events-none absolute inset-0 flex items-center justify-center">
          <button
            type="button"
            class="pointer-events-auto flex cursor-pointer items-center gap-2 rounded px-2.5 py-1 text-base font-semibold tracking-tight text-theme-text transition-colors hover:bg-theme-hover"
            title="Show Tree of Life overview"
            @click="onTitleClick"
          >
            <span class="i-mdi-dna text-lg text-theme-textmuted" aria-hidden="true" />
            <span>Tree of Life</span>
          </button>
        </div>

        <div v-if="!isMobile" class="relative z-10 flex items-center gap-1">
          <a
            href="https://github.com/select/tree-of-life"
            target="_blank"
            rel="noopener noreferrer"
            class="n-btn px-1.5"
            title="Source on GitHub"
            aria-label="Source on GitHub"
          >
            <span class="i-mdi-github text-base" aria-hidden="true" />
          </a>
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
        </div>
      </header>

      <main
        class="relative min-h-0 flex-1"
        :class="isSpeciesPage ? 'overflow-hidden' : 'overflow-y-auto pb-24 scrollbar-thin'"
      >
        <!-- Mobile: full-screen panels that slide left/right; switched via the bottom nav -->
        <div
          v-if="showMobileNav && treeMounted"
          class="absolute inset-0 flex transition-[transform,visibility] duration-300 ease-out motion-reduce:transition-none"
          :class="mobilePanelOffsetClass('tree')"
          :aria-hidden="mobilePanel !== 'tree'"
        >
          <TaxonomyTreePanel
            class="!w-full !min-w-0 !max-w-none"
            :active-clade-taxid="speciesClade?.taxid ?? null"
            @filter-clade="speciesClade = $event"
            @select-species="openSpeciesPanel"
            @select-taxon="openTaxonPanel"
            @select-geo="openGeoPanel"
          />
        </div>

        <div
          :class="
            showMobileNav
              ? [
                  'absolute inset-0 transition-[transform,visibility] duration-300 ease-out motion-reduce:transition-none',
                  mobilePanelOffsetClass('main'),
                ]
              : isSpeciesPage
                ? 'h-full'
                : ''
          "
          :aria-hidden="showMobileNav && mobilePanel !== 'main' ? true : undefined"
        >
          <slot />
        </div>

        <div
          v-if="showMobileNav && hasRightPanel"
          class="absolute inset-0 flex transition-[transform,visibility] duration-300 ease-out motion-reduce:transition-none"
          :class="mobilePanelOffsetClass('details')"
          :aria-hidden="mobilePanel !== 'details'"
        >
          <GlossaryDetailPanel
            v-if="glossaryOpen"
            class="!w-full !min-w-0 !max-w-none"
            :term-id="selectedGlossaryTerm"
            :can-go-back="Boolean(selectedSpecies || selectedTaxon || selectedGeoSpan)"
            @back="backFromGlossary"
            @close="closeRightPanel"
            @select-term="openGlossaryPanel($event)"
          />
          <SpeciesDetailPanel
            v-else-if="selectedSpecies"
            class="!w-full !min-w-0 !max-w-none"
            :species="selectedSpecies"
            @close="closeRightPanel"
            @select-taxon="navigateFromRightPanel"
            @select-geo="openGeoPanel"
            @select-glossary="openGlossaryPanel"
          />
          <TaxonDetailPanel
            v-else-if="selectedTaxon"
            class="!w-full !min-w-0 !max-w-none"
            :taxid="selectedTaxon"
            @close="closeRightPanel"
            @select-taxon="navigateFromRightPanel"
            @select-geo="openGeoPanel"
            @select-glossary="openGlossaryPanel"
          />
          <GeoSpanDetailPanel
            v-else-if="selectedGeoSpan"
            class="!w-full !min-w-0 !max-w-none"
            :span="selectedGeoSpan"
            @close="closeRightPanel"
            @select-geo="openGeoPanel"
          />
        </div>
      </main>

      <!-- Mobile bottom navigation: switch between tree, table and details panels -->
      <nav
        v-if="showMobileNav"
        class="relative z-30 grid shrink-0 grid-cols-3 border-t border-theme-border bg-theme-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur"
        aria-label="Panels"
      >
        <button
          v-for="item in mobileNavItems"
          :key="item.id"
          type="button"
          class="relative flex h-14 flex-col items-center justify-center gap-1 text-[10px] transition-colors"
          :class="
            item.disabled
              ? 'cursor-default text-theme-textmuted/40'
              : mobilePanel === item.id
                ? 'cursor-pointer font-semibold text-theme-accent'
                : 'cursor-pointer text-theme-textmuted hover:text-theme-text'
          "
          :disabled="item.disabled"
          :aria-current="mobilePanel === item.id ? 'page' : undefined"
          @click="showMobilePanel(item.id)"
        >
          <span
            v-if="mobilePanel === item.id"
            class="absolute inset-x-6 top-0 h-0.5 rounded-full bg-theme-accent"
            aria-hidden="true"
          />
          <span :class="item.icon" class="text-xl" aria-hidden="true" />
          <span class="max-w-full truncate px-1 leading-none">{{ item.label }}</span>
        </button>
      </nav>
    </div>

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
  </div>
</template>
