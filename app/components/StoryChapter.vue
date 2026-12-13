<script setup lang="ts">
defineProps<{
  numeral: string
  title: string
  meta?: string | null
}>()
</script>

<template>
  <header class="mt-8 mb-3 flex items-center gap-2.5">
    <span class="font-serif text-[13px] italic text-theme-textmuted">{{ numeral }}</span>
    <h3 class="shrink-0 text-[11px] font-semibold uppercase tracking-[0.14em] text-theme-text">
      {{ title }}
    </h3>
    <span class="h-px flex-1 bg-theme-border" aria-hidden="true" />
    <span v-if="meta || $slots.meta" class="min-w-0 truncate text-[11px] text-theme-textmuted">
      <slot name="meta">{{ meta }}</slot>
    </span>
  </header>
</template>
