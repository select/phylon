<script setup lang="ts">
import { computed } from '#imports'
import EvolutionaryTimelineCard from '~/components/EvolutionaryTimelineCard.vue'
import RightDetailDrawer from '~/components/RightDetailDrawer.vue'
import StoryChapter from '~/components/StoryChapter.vue'
import StoryProse from '~/components/StoryProse.vue'
import WikipediaCard from '~/components/WikipediaCard.vue'
import { useGlossary } from '~/composables/useGlossary'
import { formatEvolutionaryTime, formatHumanYears } from '~/utils/format'
import { GEO_EONS, GEO_ERAS, GEO_PERIODS, type GeoSpan } from '~/utils/geology'
import { buildGeoSpanStory } from '~/utils/speciesStory'
import type { GeoSpanSelection } from '#shared/types/genomes'

const { openGlossary } = useGlossary()

const props = defineProps<{
  span: GeoSpanSelection
}>()

const emit = defineEmits<{
  close: []
  'select-geo': [span: GeoSpanSelection]
}>()

type Kind = GeoSpanSelection['kind']

function toSelection(kind: Kind, s: GeoSpan): GeoSpanSelection {
  return {
    label: s.label,
    kind,
    startMya: s.startMya,
    endMya: s.endMya,
    color: s.color,
    wikipediaTitle: s.label,
  }
}

function contains(outer: GeoSpan, inner: { startMya: number; endMya: number }) {
  return outer.startMya >= inner.startMya && outer.endMya <= inner.endMya
}

const duration = computed(() => props.span.startMya - props.span.endMya)
const story = computed(() => buildGeoSpanStory(props.span))

/** Enclosing eon / era, outermost first, skipping same-named levels (e.g. Hadean). */
const ancestry = computed<GeoSpanSelection[]>(() => {
  const s = props.span
  const out: GeoSpanSelection[] = []
  if (s.kind !== 'Eon') {
    const eon = GEO_EONS.find(e => contains(e, s) && e.label !== s.label)
    if (eon) out.push(toSelection('Eon', eon))
  }
  if (s.kind === 'Period') {
    const era = GEO_ERAS.find(e => contains(e, s) && e.label !== s.label)
    if (era && !out.some(o => o.label === era.label)) out.push(toSelection('Era', era))
  }
  return out
})

/** Next level down: eras of an eon, periods of an era. */
const subdivisions = computed<GeoSpanSelection[]>(() => {
  const s = props.span
  const kind: Kind | null = s.kind === 'Eon' ? 'Era' : s.kind === 'Era' ? 'Period' : null
  if (!kind) return []
  const list = kind === 'Era' ? GEO_ERAS : GEO_PERIODS
  return list
    .filter(c => c.label !== s.label && c.startMya <= s.startMya && c.endMya >= s.endMya)
    .map(c => toSelection(kind, c))
})

const subKindLabel = computed(() => (props.span.kind === 'Eon' ? 'Eras' : 'Periods'))

const maxSubDuration = computed(() =>
  Math.max(1, ...subdivisions.value.map(c => c.startMya - c.endMya))
)

const stats = computed(() => [
  { label: 'Began', value: formatEvolutionaryTime(props.span.startMya) },
  {
    label: 'Ended',
    value: props.span.endMya <= 0 ? 'Present' : formatEvolutionaryTime(props.span.endMya),
  },
  { label: 'Duration', value: formatHumanYears(duration.value) },
])
</script>

<template>
  <RightDetailDrawer
    :label="`${span.label} geological ${span.kind.toLowerCase()} details`"
    @close="emit('close')"
  >
    <article class="pb-4">
      <!-- Masthead -->
      <header>
        <div class="flex items-center justify-between gap-3">
          <div class="flex min-w-0 flex-wrap items-center gap-2">
            <span
              class="inline-block size-3 shrink-0 rounded-xs ring-1 ring-inset ring-black/10"
              :style="{ backgroundColor: span.color }"
              aria-hidden="true"
            />
            <span class="n-chip bg-theme-hover text-theme-textmuted">
              Geological {{ span.kind }}
            </span>
          </div>
          <button
            type="button"
            class="n-btn -mr-1.5 shrink-0 px-1.5 text-theme-textmuted"
            title="Close (Esc)"
            aria-label="Close geological panel"
            @click="emit('close')"
          >
            <span class="i-carbon-close text-base" />
          </button>
        </div>

        <h2
          class="mt-3 text-balance font-serif text-[28px] font-medium leading-[1.1] tracking-tight text-theme-text"
        >
          {{ span.label }}
        </h2>

        <nav
          v-if="ancestry.length"
          aria-label="Geologic hierarchy"
          class="-ml-1 mt-2 flex flex-wrap items-center gap-0.5 text-xs text-theme-textmuted"
        >
          <template v-for="(anc, idx) in ancestry" :key="anc.label">
            <span
              v-if="idx > 0"
              class="i-mdi-chevron-right text-xs opacity-40"
              aria-hidden="true"
            />
            <button
              type="button"
              class="inline-flex cursor-pointer items-center gap-1.5 rounded px-1 py-0.5 transition-colors hover:bg-theme-hover hover:text-theme-text"
              :title="`${anc.kind}: ${anc.label}`"
              @click="emit('select-geo', anc)"
            >
              <span
                class="inline-block size-2 rounded-full"
                :style="{ backgroundColor: anc.color }"
                aria-hidden="true"
              />
              {{ anc.label }}
            </button>
          </template>
        </nav>
      </header>

      <!-- Portrait + lead paragraph -->
      <WikipediaCard variant="hero" :wikipedia-id="span.wikipediaTitle" />

      <!-- Chapter: Timeline -->
      <section aria-label="Timeline">
        <StoryChapter title="Timeline" :meta="formatEvolutionaryTime(duration)">
          <StoryProse size="lead" :tokens="story" />

          <dl class="mt-4 grid grid-cols-3 gap-x-3 border-y border-theme-border py-3">
            <div v-for="stat in stats" :key="stat.label" class="min-w-0">
              <dt class="text-[10px] font-medium uppercase tracking-[0.08em] text-theme-textmuted">
                {{ stat.label }}
              </dt>
              <dd
                class="mt-0.5 truncate text-[15px] font-semibold tabular-nums leading-tight text-theme-text"
              >
                {{ stat.value }}
              </dd>
            </div>
          </dl>

          <figure class="m-0 mt-5">
            <EvolutionaryTimelineCard
              variant="bare"
              hide-post-segment
              :active-geo-label="span.label"
              :age-mya="span.endMya"
              :branch-length-mya="duration"
              @select-geo="emit('select-geo', $event)"
              @select-glossary="openGlossary($event)"
            />
          </figure>
        </StoryChapter>
      </section>

      <!-- Chapter: Subdivisions -->
      <section v-if="subdivisions.length" :aria-label="subKindLabel">
        <StoryChapter
          :title="subKindLabel"
          :meta="`${subdivisions.length}`"
          fold-key="geo-subdivisions"
        >
          <ul class="divide-y divide-theme-border/70">
            <li v-for="sub in subdivisions" :key="sub.label">
              <button
                type="button"
                class="group/sub flex w-full cursor-pointer items-center gap-3 py-2 text-left"
                @click="emit('select-geo', sub)"
              >
                <span
                  class="inline-block size-2.5 shrink-0 rounded-xs ring-1 ring-inset ring-black/10"
                  :style="{ backgroundColor: sub.color }"
                  aria-hidden="true"
                />
                <span
                  class="min-w-0 flex-1 truncate text-[13px] text-theme-text group-hover/sub:underline"
                >
                  {{ sub.label }}
                </span>
                <span class="h-1 w-16 shrink-0 overflow-hidden rounded-full bg-theme-hover">
                  <span
                    class="block h-full rounded-full"
                    :style="{
                      width: `${((sub.startMya - sub.endMya) / maxSubDuration) * 100}%`,
                      backgroundColor: sub.color,
                    }"
                  />
                </span>
                <span class="w-24 shrink-0 text-right text-xs tabular-nums text-theme-textmuted">
                  {{ formatEvolutionaryTime(sub.startMya) }} –
                  {{ sub.endMya <= 0 ? 'now' : formatEvolutionaryTime(sub.endMya) }}
                </span>
              </button>
            </li>
          </ul>
          <p class="mt-1.5 text-[10.5px] text-theme-textmuted">
            Bar length shows relative duration.
          </p>
        </StoryChapter>
      </section>

      <!-- Further reading -->
      <footer class="mt-8 border-t border-theme-border pt-3">
        <p class="text-[10px] font-semibold uppercase tracking-[0.12em] text-theme-textmuted">
          Further reading
        </p>
        <ul class="mt-2 flex flex-wrap gap-x-4 gap-y-1.5 text-xs">
          <li>
            <a
              :href="`https://en.wikipedia.org/wiki/${encodeURIComponent(span.wikipediaTitle)}`"
              target="_blank"
              rel="noopener noreferrer"
              class="inline-flex items-center gap-1 text-theme-text hover:underline"
            >
              <span class="i-mdi-wikipedia text-theme-textmuted" aria-hidden="true" />
              Wikipedia
            </a>
          </li>
          <li>
            <a
              href="https://stratigraphy.org/chart"
              target="_blank"
              rel="noopener noreferrer"
              class="inline-flex items-center gap-1 text-theme-text hover:underline"
            >
              <span class="i-carbon-launch text-theme-textmuted" aria-hidden="true" />
              ICS Chronostratigraphic Chart
            </a>
          </li>
        </ul>
      </footer>
    </article>
  </RightDetailDrawer>
</template>
