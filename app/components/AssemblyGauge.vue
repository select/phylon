<script setup lang="ts">
import { computed } from '#imports'

const props = defineProps<{
  level: string | null
}>()

interface LevelMeta {
  pct: number
  color: string
  label: string
}

const LEVEL_MAP: Record<string, LevelMeta> = {
  Contig: { pct: 25, color: '#e16259', label: 'Contig' },
  Scaffold: { pct: 50, color: '#d9730d', label: 'Scaffold' },
  Chromosome: { pct: 75, color: '#65a30d', label: 'Chromosome' },
  'Complete Genome': { pct: 100, color: '#2b9a66', label: 'Complete Genome' },
}

const meta = computed<LevelMeta>(() => {
  if (!props.level) return { pct: 0, color: '#9b9b9b', label: 'Unknown' }
  return LEVEL_MAP[props.level] ?? { pct: 0, color: '#9b9b9b', label: props.level }
})

const R = 6.5
const CIRCUMFERENCE = 2 * Math.PI * R

const dashOffset = computed(() => {
  return CIRCUMFERENCE * (1 - meta.value.pct / 100)
})
</script>

<template>
  <span
    v-if="level"
    class="inline-flex items-center justify-center"
    :title="`${meta.label} (${meta.pct}%)`"
    :aria-label="`${meta.label} (${meta.pct}%)`"
  >
    <svg viewBox="0 0 18 18" class="size-4.5 -rotate-90" aria-hidden="true">
      <circle
        cx="9"
        cy="9"
        :r="R"
        fill="none"
        stroke="currentColor"
        class="text-theme-border"
        stroke-width="2.5"
      />
      <circle
        v-if="meta.pct > 0"
        cx="9"
        cy="9"
        :r="R"
        fill="none"
        :stroke="meta.color"
        stroke-width="2.5"
        stroke-linecap="round"
        :stroke-dasharray="CIRCUMFERENCE"
        :stroke-dashoffset="dashOffset"
      />
    </svg>
  </span>
  <span v-else class="text-xs text-theme-textmuted">—</span>
</template>
