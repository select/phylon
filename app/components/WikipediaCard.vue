<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from '#imports'

interface WikiSummary {
  title: string
  description?: string
  extract?: string
  thumbnail?: { source: string; width: number; height: number }
  url?: string
}

const props = defineProps<{
  wikipediaId: string | null | undefined
  source?: string | null
  emptyLabel?: string | null
}>()

const wikiSummary = ref<WikiSummary | null>(null)
const wikiLoading = ref(false)
let wikiAbort: AbortController | null = null

watch(
  () => props.wikipediaId ?? null,
  async wikiId => {
    if (wikiAbort) {
      wikiAbort.abort()
      wikiAbort = null
    }
    wikiSummary.value = null
    if (!wikiId || typeof window === 'undefined') {
      wikiLoading.value = false
      return
    }

    const controller = new AbortController()
    wikiAbort = controller
    wikiLoading.value = true
    try {
      const res = await fetch(
        `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(wikiId)}`,
        { signal: controller.signal }
      )
      if (!res.ok || controller.signal.aborted) return
      const data = (await res.json()) as {
        title?: string
        description?: string
        extract?: string
        thumbnail?: { source: string; width: number; height: number }
        content_urls?: { desktop?: { page?: string } }
      }
      if (controller.signal.aborted) return
      wikiSummary.value = {
        title: data.title ?? wikiId.replace(/_/g, ' '),
        description: data.description,
        extract: data.extract,
        thumbnail: data.thumbnail,
        url: data.content_urls?.desktop?.page,
      }
    } catch {
      // Ignore abort / network errors for optional preview
    } finally {
      if (!controller.signal.aborted) {
        wikiLoading.value = false
      }
    }
  },
  { immediate: true }
)

onBeforeUnmount(() => {
  if (wikiAbort) {
    wikiAbort.abort()
    wikiAbort = null
  }
})
</script>

<template>
  <div
    v-if="wikipediaId && (wikiLoading || wikiSummary || emptyLabel)"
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
            class="inline-flex min-w-0 items-center gap-1 text-base font-semibold text-theme-text hover:underline"
          >
            <span class="truncate">{{ wikiSummary.title }}</span>
            <span
              class="i-mdi-open-in-new shrink-0 text-sm text-theme-textmuted"
              aria-hidden="true"
            />
          </a>
          <span
            v-if="source"
            class="shrink-0 rounded bg-theme-hover px-1.5 py-0.5 text-xs text-theme-textmuted"
          >
            {{ source }}
          </span>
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

    <p v-else-if="emptyLabel" class="text-sm text-theme-textmuted">
      No Wikipedia summary available for {{ emptyLabel }}.
    </p>
  </div>
</template>
