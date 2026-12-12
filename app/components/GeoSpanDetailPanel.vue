<script setup lang="ts">
import { ref, watch } from '#imports'
import EvolutionaryTimeline from '~/components/EvolutionaryTimeline.vue'
import { useGlossary } from '~/composables/useGlossary'
import { useRightPanelResize } from '~/composables/useRightPanelResize'
import { formatHumanYears, formatHumanYearsAgo } from '~/utils/format'
import type { GeoSpanSelection } from '#shared/types/genomes'

const { openGlossary } = useGlossary()

const { panelWidth, isResizing, startResize, resetWidth } = useRightPanelResize()

const props = defineProps<{
  span: GeoSpanSelection
}>()

const emit = defineEmits<{
  close: []
  'select-geo': [span: GeoSpanSelection]
}>()

interface WikiSummary {
  title: string
  description?: string
  extract?: string
  thumbnail?: { source: string; width: number; height: number }
  url?: string
}

const wikiSummary = ref<WikiSummary | null>(null)
const wikiLoading = ref(false)
let wikiAbort: AbortController | null = null

watch(
  () => props.span.wikipediaTitle,
  async title => {
    if (wikiAbort) {
      wikiAbort.abort()
      wikiAbort = null
    }
    wikiSummary.value = null
    if (!title || typeof window === 'undefined') {
      wikiLoading.value = false
      return
    }

    const controller = new AbortController()
    wikiAbort = controller
    wikiLoading.value = true
    try {
      const res = await fetch(
        `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}`,
        { signal: controller.signal }
      )
      if (res.ok && !controller.signal.aborted) {
        const data = (await res.json()) as {
          title?: string
          description?: string
          extract?: string
          thumbnail?: { source: string; width: number; height: number }
          content_urls?: { desktop?: { page?: string } }
        }
        wikiSummary.value = {
          title: data.title ?? title.replace(/_/g, ' '),
          description: data.description,
          extract: data.extract,
          thumbnail: data.thumbnail,
          url: data.content_urls?.desktop?.page,
        }
      }
    } catch {
      // Ignore abort / network errors
    } finally {
      if (!controller.signal.aborted) wikiLoading.value = false
    }
  },
  { immediate: true }
)
</script>

<template>
  <aside
    class="relative flex h-full w-full shrink-0 flex-col overflow-y-auto border-l border-theme-border bg-theme-background p-5 scrollbar-thin"
    :class="[panelWidth != null ? '' : 'md:w-[400px] lg:w-[440px]']"
    :style="panelWidth != null ? { width: `${panelWidth}px` } : undefined"
    :aria-label="`${span.label} geological ${span.kind.toLowerCase()} details`"
  >
    <!-- Draggable left-edge resize handle -->
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize right panel"
      title="Drag to resize panel (double-click to reset)"
      class="absolute inset-y-0 left-0 z-30 w-1.5 -translate-x-1/2 cursor-col-resize select-none transition-colors hover:bg-[#2383e2]/40"
      :class="isResizing ? 'bg-[#2383e2]/55' : ''"
      @pointerdown.prevent="startResize"
      @dblclick.prevent="resetWidth"
    />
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
    <div class="mt-4 rounded-lg border border-theme-border bg-theme-surface/40 p-3.5">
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
                wikiSummary.url ??
                `https://en.wikipedia.org/wiki/${encodeURIComponent(span.wikipediaTitle)}`
              "
              target="_blank"
              rel="noopener noreferrer"
              class="inline-flex min-w-0 items-center gap-1 text-base font-semibold text-theme-text hover:underline"
            >
              <span class="truncate">{{ wikiSummary.title }}</span>
              <span
                class="i-mdi-open-in-new shrink-0 text-sm text-theme-textmuted"
                aria-hidden="true"
              />
            </a>
          </div>
          <p v-if="wikiSummary.description" class="mt-0.5 text-sm text-theme-textmuted">
            {{ wikiSummary.description }}
          </p>
          <p
            v-if="wikiSummary.extract"
            class="mt-2 line-clamp-5 text-base leading-relaxed text-theme-text"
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

      <p v-else class="text-sm text-theme-textmuted">
        No Wikipedia summary available for {{ span.label }}.
      </p>
    </div>

    <!-- Evolutionary Timeline (large progress widget) -->
    <div class="mt-4 n-card p-3">
      <div class="mb-2 flex items-center gap-1.5 text-xs font-medium text-theme-textmuted">
        <span class="i-mdi-timeline-clock-outline text-sm" aria-hidden="true" />
        <button
          type="button"
          class="cursor-pointer transition-colors hover:text-theme-text hover:underline"
          title="About Evolutionary & Geological Timeline"
          @click="openGlossary('evolutionary-timeline')"
        >
          Geological Timeline
        </button>
      </div>
      <EvolutionaryTimeline
        hide-post-segment
        interactive-geo
        :active-geo-label="span.label"
        :age-mya="span.endMya"
        :branch-length-mya="span.startMya - span.endMya"
        @select-geo="emit('select-geo', $event)"
      />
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
    </div>
  </aside>
</template>
