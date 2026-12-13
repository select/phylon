<script setup lang="ts">
import EvolutionaryTimeline from '~/components/EvolutionaryTimeline.vue'
import type { GeoSpanSelection } from '#shared/types/genomes'
import type { GlossaryTermId } from '~/utils/glossary'

withDefaults(
  defineProps<{
    ageMya?: number | null
    branchLengthMya?: number | null
    title?: string
    tooltip?: string
    hidePostSegment?: boolean
    activeGeoLabel?: string
    /** `bare` drops the box and title so the timeline can sit inside editorial flow. */
    variant?: 'card' | 'bare'
  }>(),
  {
    ageMya: null,
    branchLengthMya: null,
    title: 'Evolutionary Timeline',
    tooltip: 'About Evolutionary Timeline',
    hidePostSegment: false,
    activeGeoLabel: undefined,
    variant: 'card',
  }
)

const emit = defineEmits<{
  'select-geo': [span: GeoSpanSelection]
  'select-glossary': [termId: GlossaryTermId]
}>()
</script>

<template>
  <div
    v-if="ageMya != null || branchLengthMya != null"
    :class="
      variant === 'card'
        ? 'mt-4 rounded-lg border border-theme-border bg-theme-surface/40 p-3.5'
        : ''
    "
  >
    <button
      v-if="variant === 'card'"
      type="button"
      class="mb-2 cursor-pointer text-xs font-medium text-theme-textmuted transition-colors hover:text-theme-text hover:underline"
      :title="tooltip"
      @click="emit('select-glossary', 'evolutionary-timeline')"
    >
      {{ title }}
    </button>
    <EvolutionaryTimeline
      interactive-geo
      :hide-post-segment="hidePostSegment"
      :active-geo-label="activeGeoLabel"
      :age-mya="ageMya"
      :branch-length-mya="branchLengthMya"
      @select-geo="emit('select-geo', $event)"
    />
    <slot name="footer" />
  </div>
</template>
