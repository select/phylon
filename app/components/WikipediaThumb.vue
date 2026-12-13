<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from '#imports'
import {
  fetchWikipediaSummary,
  getCachedWikipediaSummary,
  type WikiSummary,
} from '~/composables/useWikipediaSummary'

const props = withDefaults(
  defineProps<{
    wikipediaId: string | null | undefined
    fallbackIcon?: string
    alt?: string
  }>(),
  {
    fallbackIcon: 'i-mdi-dna',
    alt: '',
  }
)

const summary = ref<WikiSummary | null>(null)
let timer: ReturnType<typeof setTimeout> | null = null
let seq = 0

watch(
  () => props.wikipediaId ?? null,
  wikiId => {
    const mySeq = ++seq
    if (timer) {
      clearTimeout(timer)
      timer = null
    }
    if (!wikiId || typeof window === 'undefined') {
      summary.value = null
      return
    }
    const cached = getCachedWikipediaSummary(wikiId)
    if (cached !== undefined) {
      summary.value = cached
      return
    }
    summary.value = null
    timer = setTimeout(async () => {
      const res = await fetchWikipediaSummary(wikiId)
      if (mySeq === seq) {
        summary.value = res
      }
    }, 90)
  },
  { immediate: true }
)

onBeforeUnmount(() => {
  seq++
  if (timer) {
    clearTimeout(timer)
    timer = null
  }
})
</script>

<template>
  <span
    class="inline-flex size-5 shrink-0 items-center justify-center overflow-hidden rounded border border-theme-border/60 bg-theme-surface/60"
  >
    <img
      v-if="summary?.thumbnail"
      :src="summary.thumbnail.source"
      :alt="alt || summary.title"
      class="size-full object-cover"
      loading="lazy"
    />
    <span v-else class="size-3 text-theme-textmuted/70" :class="fallbackIcon" aria-hidden="true" />
  </span>
</template>
