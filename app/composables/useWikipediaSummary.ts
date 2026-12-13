import { onBeforeUnmount, ref, watch } from '#imports'

export interface WikiSummary {
  title: string
  description?: string
  extract?: string
  thumbnail?: { source: string; width: number; height: number }
  url?: string
}

const MAX_CONCURRENT = 4
const summaryCache = new Map<string, WikiSummary | null>()
const inflight = new Map<string, Promise<WikiSummary | null>>()

interface QueueItem {
  wikiId: string
  resolve: (value: WikiSummary | null) => void
}

const queue: QueueItem[] = []
let activeCount = 0

function pumpQueue() {
  while (activeCount < MAX_CONCURRENT && queue.length > 0) {
    const item = queue.shift()
    if (!item) break
    activeCount++
    void runFetch(item.wikiId).then(res => {
      activeCount--
      item.resolve(res)
      pumpQueue()
    })
  }
}

async function runFetch(wikiId: string): Promise<WikiSummary | null> {
  try {
    const res = await fetch(
      `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(wikiId)}`
    )
    if (!res.ok) {
      // Only a missing article is permanent; rate limits (429) and 5xx may succeed on retry.
      if (res.status === 404) summaryCache.set(wikiId, null)
      return null
    }
    const data = (await res.json()) as {
      title?: string
      description?: string
      extract?: string
      thumbnail?: { source: string; width: number; height: number }
      content_urls?: { desktop?: { page?: string } }
    }
    const summary: WikiSummary = {
      title: data.title ?? wikiId.replace(/_/g, ' '),
      description: data.description,
      extract: data.extract,
      thumbnail: data.thumbnail,
      url: data.content_urls?.desktop?.page,
    }
    summaryCache.set(wikiId, summary)
    return summary
  } catch {
    return null
  } finally {
    inflight.delete(wikiId)
  }
}

export function getCachedWikipediaSummary(
  wikiId: string | null | undefined
): WikiSummary | null | undefined {
  if (!wikiId) return undefined
  return summaryCache.get(wikiId)
}

export function fetchWikipediaSummary(wikiId: string): Promise<WikiSummary | null> {
  if (typeof window === 'undefined' || !wikiId) return Promise.resolve(null)
  if (summaryCache.has(wikiId)) {
    return Promise.resolve(summaryCache.get(wikiId) ?? null)
  }
  const existing = inflight.get(wikiId)
  if (existing) return existing

  const promise = new Promise<WikiSummary | null>(resolve => {
    queue.push({ wikiId, resolve })
    pumpQueue()
  })
  inflight.set(wikiId, promise)
  return promise
}

export function useWikipediaSummary(
  getWikiId: () => string | null | undefined,
  options?: { delayMs?: number }
) {
  const summary = ref<WikiSummary | null>(null)
  const loading = ref(false)
  const delayMs = options?.delayMs ?? 0
  let seq = 0
  let delayTimer: ReturnType<typeof setTimeout> | null = null

  function clearDelayTimer() {
    if (delayTimer) {
      clearTimeout(delayTimer)
      delayTimer = null
    }
  }

  async function load(wikiId: string, mySeq: number) {
    loading.value = true
    const res = await fetchWikipediaSummary(wikiId)
    if (mySeq !== seq) return
    summary.value = res
    loading.value = false
  }

  watch(
    getWikiId,
    wikiId => {
      const mySeq = ++seq
      clearDelayTimer()
      if (!wikiId || typeof window === 'undefined') {
        summary.value = null
        loading.value = false
        return
      }
      if (summaryCache.has(wikiId)) {
        summary.value = summaryCache.get(wikiId) ?? null
        loading.value = false
        return
      }
      summary.value = null
      if (delayMs > 0) {
        loading.value = false
        delayTimer = setTimeout(() => {
          delayTimer = null
          if (mySeq === seq) {
            void load(wikiId, mySeq)
          }
        }, delayMs)
      } else {
        void load(wikiId, mySeq)
      }
    },
    { immediate: true }
  )

  onBeforeUnmount(() => {
    seq++
    clearDelayTimer()
  })

  return { summary, loading }
}
