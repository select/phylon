<script setup lang="ts">
import { computed, useId } from '#imports'
import { useRightPanelChapters } from '~/composables/useRightPanelChapters'

const props = defineProps<{
  title: string
  meta?: string | null
  foldKey?: string
}>()

const { isFolded, toggleFolded } = useRightPanelChapters()
const contentId = `chapter-${useId()}`

const resolvedKey = computed(
  () =>
    props.foldKey ??
    props.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
)

const folded = computed(() => isFolded(resolvedKey.value))
</script>

<template>
  <header class="mt-8" :class="folded ? 'mb-0' : 'mb-3'">
    <button
      type="button"
      class="group/chapter flex w-full cursor-pointer items-center gap-2 text-left"
      :aria-expanded="!folded"
      :aria-controls="contentId"
      @click="toggleFolded(resolvedKey)"
    >
      <span
        class="i-mdi-chevron-right shrink-0 text-sm text-theme-textmuted transition-transform duration-150 group-hover/chapter:text-theme-text"
        :class="folded ? '' : 'rotate-90'"
        aria-hidden="true"
      />
      <h3 class="shrink-0 text-sm font-semibold uppercase tracking-[0.12em] text-theme-text">
        {{ title }}
      </h3>
      <span
        class="h-px flex-1 bg-theme-border transition-colors group-hover/chapter:bg-theme-textmuted/40"
        aria-hidden="true"
      />
      <span v-if="meta || $slots.meta" class="min-w-0 truncate text-[11px] text-theme-textmuted">
        <slot name="meta">{{ meta }}</slot>
      </span>
    </button>
  </header>
  <div v-if="!folded" :id="contentId">
    <slot />
  </div>
</template>
