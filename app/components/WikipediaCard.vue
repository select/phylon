<script setup lang="ts">
import { computed, ref, watch } from '#imports'
import { useWikipediaSummary } from '~/composables/useWikipediaSummary'

const props = withDefaults(
  defineProps<{
    wikipediaId: string | null | undefined
    source?: string | null
    emptyLabel?: string | null
    /** `card` = boxed preview; `hero` = borderless editorial portrait + lead paragraph. */
    variant?: 'card' | 'hero'
  }>(),
  { source: null, emptyLabel: null, variant: 'card' }
)

const { summary: wikiSummary, loading: wikiLoading } = useWikipediaSummary(
  () => props.wikipediaId ?? null
)

const expanded = ref(false)
watch(
  () => props.wikipediaId,
  () => {
    expanded.value = false
  }
)

/** Wikimedia thumbnails are ~330px; request a sharper standard step (960px) for the full-width hero. */
const heroSrc = computed(() => {
  const src = wikiSummary.value?.thumbnail?.source
  if (!src) return null
  return /\/\d+px-/.test(src) ? src.replace(/\/\d+px-/, '/960px-') : src
})

const heroPortrait = computed(() => {
  const t = wikiSummary.value?.thumbnail
  return t ? t.height > t.width * 1.15 : false
})

const articleUrl = computed(
  () =>
    wikiSummary.value?.url ??
    (props.wikipediaId
      ? `https://en.wikipedia.org/wiki/${encodeURIComponent(props.wikipediaId)}`
      : '#')
)
</script>

<template>
  <section
    v-if="variant === 'hero' && wikipediaId && (wikiLoading || wikiSummary)"
    class="mt-4"
    aria-label="Wikipedia summary"
  >
    <template v-if="wikiLoading">
      <div class="aspect-[16/9] w-full rounded-md skeleton" />
      <div class="mt-1.5 flex items-center justify-between gap-2">
        <div class="skeleton h-3 w-36" />
        <div class="skeleton h-3 w-16" />
      </div>
      <div class="mt-3.5 space-y-2">
        <div class="skeleton h-4 w-2/3" />
        <div class="skeleton mt-2 h-3.5 w-full" />
        <div class="skeleton h-3.5 w-full" />
        <div class="skeleton h-3.5 w-11/12" />
        <div class="skeleton h-3.5 w-10/12" />
        <div class="skeleton h-3.5 w-3/4" />
        <div class="skeleton mt-1.5 h-3 w-32" />
      </div>
    </template>

    <template v-else-if="wikiSummary">
      <figure v-if="heroSrc" class="m-0">
        <button
          type="button"
          class="group relative block w-full cursor-pointer overflow-hidden rounded-md bg-theme-surface text-left"
          :class="!expanded && 'aspect-[16/9]'"
          :title="expanded ? 'Collapse image' : 'Click to show full image'"
          :aria-expanded="expanded"
          @click="expanded = !expanded"
        >
          <img
            :src="heroSrc"
            :alt="wikiSummary.title"
            class="w-full"
            :class="
              expanded
                ? 'h-auto max-h-[75vh] object-contain'
                : heroPortrait
                  ? 'size-full object-cover object-[center_25%]'
                  : 'size-full object-cover object-center'
            "
            loading="lazy"
            @error="($event.target as HTMLImageElement).src = wikiSummary.thumbnail!.source"
          />
          <span
            class="pointer-events-none absolute right-2 bottom-2 inline-flex size-6 items-center justify-center rounded bg-black/55 text-white opacity-0 transition-opacity group-hover:opacity-100"
            aria-hidden="true"
          >
            <span :class="expanded ? 'i-carbon-minimize' : 'i-carbon-maximize'" class="size-3.5" />
          </span>
          <div
            class="pointer-events-none absolute inset-0 rounded-md ring-1 ring-inset ring-black/5 dark:ring-white/8"
            aria-hidden="true"
          />
        </button>
        <figcaption
          class="mt-1.5 flex items-center justify-between gap-2 text-[10.5px] text-theme-textmuted"
        >
          <span class="truncate">
            {{ wikiSummary.title }}<template v-if="source"> &middot; ancestor article</template>
          </span>
          <span class="inline-flex shrink-0 items-center gap-1">
            <span class="i-mdi-wikipedia" aria-hidden="true" />
            Wikimedia
          </span>
        </figcaption>
      </figure>

      <p
        v-if="wikiSummary.description"
        class="mt-3.5 font-serif text-[15px] italic leading-snug text-theme-textmuted first-letter:uppercase"
      >
        {{ wikiSummary.description }}
      </p>
      <p
        v-if="wikiSummary.extract"
        class="mt-2 line-clamp-5 text-pretty text-[13.5px] leading-[1.65] text-theme-text"
      >
        {{ wikiSummary.extract }}
      </p>
      <a
        :href="articleUrl"
        target="_blank"
        rel="noopener noreferrer"
        class="mt-1.5 inline-flex items-center gap-1 text-[11.5px] text-theme-textmuted transition-colors hover:text-theme-text"
      >
        Continue on Wikipedia<template v-if="source"> ({{ source }})</template>
        <span class="i-mdi-arrow-right text-xs" aria-hidden="true" />
      </a>
    </template>
  </section>

  <div
    v-else-if="variant === 'card' && wikipediaId && (wikiLoading || wikiSummary || emptyLabel)"
    class="mt-4 rounded-lg border border-theme-border bg-theme-surface/40 p-3.5"
  >
    <div v-if="wikiLoading" class="flex gap-3">
      <div class="flex-1 space-y-2">
        <div class="skeleton h-3.5 w-32" />
        <div class="skeleton h-3 w-48" />
        <div class="skeleton h-12 w-full" />
      </div>
      <div class="skeleton size-18 shrink-0 rounded-md" />
    </div>

    <div v-else-if="wikiSummary" class="flex items-start gap-3">
      <div class="min-w-0 flex-1">
        <div class="flex items-center gap-1.5">
          <span
            class="i-mdi-wikipedia shrink-0 text-base text-theme-textmuted"
            aria-hidden="true"
          />
          <a
            :href="
              wikiSummary.url ?? `https://en.wikipedia.org/wiki/${encodeURIComponent(wikipediaId)}`
            "
            target="_blank"
            rel="noopener noreferrer"
            class="inline-flex min-w-0 items-center gap-1 text-sm font-semibold text-theme-text hover:underline"
          >
            <span class="truncate">{{ wikiSummary.title }}</span>
            <span
              class="i-mdi-open-in-new shrink-0 text-xs text-theme-textmuted"
              aria-hidden="true"
            />
          </a>
          <span
            v-if="source"
            class="shrink-0 rounded bg-theme-hover px-1.5 py-0.5 text-[10px] text-theme-textmuted"
          >
            {{ source }}
          </span>
        </div>
        <p v-if="wikiSummary.description" class="mt-0.5 text-xs text-theme-textmuted">
          {{ wikiSummary.description }}
        </p>
        <p
          v-if="wikiSummary.extract"
          class="mt-1.5 line-clamp-4 text-[13px] leading-relaxed text-theme-text"
        >
          {{ wikiSummary.extract }}
        </p>
      </div>

      <img
        v-if="wikiSummary.thumbnail"
        :src="wikiSummary.thumbnail.source"
        :alt="wikiSummary.title"
        class="size-20 shrink-0 rounded-md border border-theme-border object-cover"
        loading="lazy"
      />
    </div>

    <p v-else-if="emptyLabel" class="text-sm text-theme-textmuted">
      No Wikipedia summary available for {{ emptyLabel }}.
    </p>
  </div>
</template>
