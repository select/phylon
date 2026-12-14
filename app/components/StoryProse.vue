<script setup lang="ts">
import type { GeoSpanSelection } from '#shared/types/genomes'
import type { GlossaryTermId } from '~/utils/glossary'
import type { StoryToken } from '~/utils/speciesStory'

withDefaults(
  defineProps<{
    tokens: StoryToken[]
    size?: 'lead' | 'body'
  }>(),
  { size: 'body' }
)

const emit = defineEmits<{
  'select-glossary': [termId: GlossaryTermId]
  'select-geo': [span: GeoSpanSelection]
  'select-place': [lonLat: [number, number]]
}>()
</script>

<template>
  <p
    class="text-pretty text-theme-text"
    :class="size === 'lead' ? 'text-[15px] leading-[1.6]' : 'text-[13.5px] leading-[1.65]'"
  >
    <template v-for="(tok, i) in tokens" :key="i">
      <template v-if="typeof tok === 'string'">{{ tok }}</template>
      <strong
        v-else-if="tok.kind === 'num'"
        class="whitespace-nowrap font-semibold tabular-nums text-theme-text"
        >{{ tok.text }}</strong
      >
      <button
        v-else-if="tok.kind === 'term'"
        type="button"
        class="cursor-pointer underline decoration-theme-textmuted/40 decoration-dotted underline-offset-3 transition-colors hover:decoration-theme-text"
        :title="`About ${tok.text}`"
        @click="emit('select-glossary', tok.glossary)"
      >
        {{ tok.text }}
      </button>
      <button
        v-else-if="tok.kind === 'geo'"
        type="button"
        class="cursor-pointer rounded-sm px-0.5 font-medium transition-[background-color] hover:brightness-95"
        :style="{
          backgroundColor: `${tok.span.color}33`,
          boxShadow: `inset 0 -2px 0 ${tok.span.color}`,
        }"
        :title="`${tok.span.kind}: ${tok.text}`"
        @click="emit('select-geo', tok.span)"
      >
        {{ tok.text }}
      </button>
      <button
        v-else-if="tok.kind === 'place'"
        type="button"
        class="cursor-pointer underline decoration-[var(--habitat-stroke)] decoration-dotted underline-offset-3 transition-colors hover:text-theme-text"
        :title="`Focus ${tok.text}`"
        @click="emit('select-place', tok.lonLat)"
      >
        {{ tok.text }}
      </button>
    </template>
  </p>
</template>
