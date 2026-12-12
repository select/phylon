<script setup lang="ts">
import EvolutionaryTimelineCard from '~/components/EvolutionaryTimelineCard.vue'
import RightDetailDrawer from '~/components/RightDetailDrawer.vue'
import WikipediaCard from '~/components/WikipediaCard.vue'
import { useGlossary } from '~/composables/useGlossary'
import { formatHumanYears, formatHumanYearsAgo } from '~/utils/format'
import type { GeoSpanSelection } from '#shared/types/genomes'

const { openGlossary } = useGlossary()

const props = defineProps<{
  span: GeoSpanSelection
}>()

const emit = defineEmits<{
  close: []
  'select-geo': [span: GeoSpanSelection]
}>()
</script>

<template>
  <RightDetailDrawer
    :label="`${span.label} geological ${span.kind.toLowerCase()} details`"
    @close="emit('close')"
  >
    <!-- Header -->
    <div class="flex items-start justify-between gap-3">
      <div class="min-w-0">
        <div class="flex flex-wrap items-center gap-2">
          <span
            class="inline-block size-3 shrink-0 rounded-xs"
            :style="{ backgroundColor: span.color }"
            aria-hidden="true"
          />
          <span class="n-chip bg-theme-hover text-theme-textmuted">
            Geological {{ span.kind }}
          </span>
        </div>
        <h2 class="mt-2 text-xl font-bold leading-tight text-theme-text">
          {{ span.label }}
        </h2>
      </div>

      <button
        type="button"
        class="n-btn shrink-0 px-1.5 text-theme-textmuted"
        aria-label="Close geological panel"
        @click="emit('close')"
      >
        <span class="i-mdi-close text-base" />
      </button>
    </div>

    <!-- Wikipedia Preview Card -->
    <WikipediaCard :wikipedia-id="span.wikipediaTitle" :empty-label="span.label" />

    <!-- Evolutionary Timeline (large progress widget) -->
    <EvolutionaryTimelineCard
      hide-post-segment
      title="Geological Timeline"
      tooltip="About Evolutionary & Geological Timeline"
      :active-geo-label="span.label"
      :age-mya="span.endMya"
      :branch-length-mya="span.startMya - span.endMya"
      @select-geo="emit('select-geo', $event)"
      @select-glossary="openGlossary($event)"
    >
      <template #footer>
        <dl
          class="mt-3 grid grid-cols-3 gap-2 border-t border-theme-border/60 pt-2.5 text-xs tabular-nums"
        >
          <div>
            <dt class="text-[11px] text-theme-textmuted">Start</dt>
            <dd class="font-medium text-theme-text">{{ formatHumanYearsAgo(span.startMya) }}</dd>
          </div>
          <div>
            <dt class="text-[11px] text-theme-textmuted">End</dt>
            <dd class="font-medium text-theme-text">{{ formatHumanYearsAgo(span.endMya) }}</dd>
          </div>
          <div>
            <dt class="text-[11px] text-theme-textmuted">Duration</dt>
            <dd class="font-medium text-theme-text">
              {{ formatHumanYears(span.startMya - span.endMya) }}
            </dd>
          </div>
        </dl>
      </template>
    </EvolutionaryTimelineCard>
  </RightDetailDrawer>
</template>
