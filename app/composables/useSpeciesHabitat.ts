import { onMounted, reactive, shallowRef, toValue, useRuntimeConfig, watch } from '#imports'
import { computeHabitatSummary, prepareHabitat, type HabitatRender } from '~/utils/habitat'
import type { MaybeRefOrGetter, Reactive } from 'vue'
import type { HabitatManifest, HabitatSummary, SpeciesHabitatAsset } from '#shared/types/habitats'

export type HabitatStatus = 'idle' | 'loading' | 'ready' | 'empty' | 'error'

export interface SpeciesHabitatState {
  status: HabitatStatus
  data: SpeciesHabitatAsset | null
  render: HabitatRender | null
  summary: HabitatSummary | null
  error: string | null
  retry: () => void
}

interface CachedHabitat {
  data: SpeciesHabitatAsset
  render: HabitatRender
  summary: HabitatSummary
}

const LRU_CAPACITY = 12
const habitatCache = new Map<number, CachedHabitat>()
let manifestPromise: Promise<HabitatManifest> | null = null

function normalizePrefix(baseUrl: string): string {
  return baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`
}

function getCachedHabitat(taxid: number): CachedHabitat | null {
  const entry = habitatCache.get(taxid)
  if (!entry) return null
  habitatCache.delete(taxid)
  habitatCache.set(taxid, entry)
  return entry
}

function setCachedHabitat(taxid: number, entry: CachedHabitat) {
  if (habitatCache.has(taxid)) {
    habitatCache.delete(taxid)
  } else if (habitatCache.size >= LRU_CAPACITY) {
    const oldestKey = habitatCache.keys().next().value
    if (oldestKey !== undefined) habitatCache.delete(oldestKey)
  }
  habitatCache.set(taxid, entry)
}

function loadManifest(prefix: string): Promise<HabitatManifest> {
  if (manifestPromise) return manifestPromise
  manifestPromise = globalThis
    .$fetch<HabitatManifest>(`${prefix}habitats/manifest.json`)
    .catch(err => {
      manifestPromise = null
      throw err
    })
  return manifestPromise
}

export function useSpeciesHabitat(
  taxid: MaybeRefOrGetter<number | null>
): Reactive<SpeciesHabitatState> {
  const runtimeConfig = useRuntimeConfig()
  const prefix = normalizePrefix(runtimeConfig.app.baseURL)

  let seq = 0

  const state = reactive<SpeciesHabitatState>({
    status: 'idle',
    data: null,
    render: null,
    summary: null,
    error: null,
    retry: () => {
      void load(toValue(taxid))
    },
  })

  async function load(id: number | null) {
    const currentSeq = ++seq

    if (id == null) {
      state.status = 'idle'
      state.data = null
      state.render = null
      state.summary = null
      state.error = null
      return
    }

    const cached = getCachedHabitat(id)
    if (cached) {
      state.data = cached.data
      state.render = cached.render
      state.summary = cached.summary
      state.error = null
      state.status = 'ready'
      return
    }

    state.status = 'loading'
    state.data = null
    state.render = null
    state.summary = null
    state.error = null

    try {
      const manifest = await loadManifest(prefix)
      if (currentSeq !== seq) return

      if (!manifest.entries[String(id)]) {
        state.status = 'empty'
        return
      }

      const asset = await globalThis.$fetch<SpeciesHabitatAsset>(
        `${prefix}habitats/taxa/${id}.json`
      )
      if (currentSeq !== seq) return

      const render = prepareHabitat(asset)
      const summary = asset.summary ?? computeHabitatSummary(render)
      setCachedHabitat(id, { data: asset, render, summary })

      state.data = asset
      state.render = render
      state.summary = summary
      state.status = 'ready'
    } catch (err) {
      if (currentSeq !== seq) return
      state.status = 'error'
      state.error = err instanceof Error ? err.message : 'Failed to load habitat data'
    }
  }

  watch(
    () => toValue(taxid),
    id => {
      void load(id)
    },
    { immediate: true }
  )

  return state
}

export function useHabitatManifest() {
  const manifest = shallowRef<HabitatManifest | null>(null)
  const config = useRuntimeConfig()
  const prefix = normalizePrefix(config.app.baseURL || '/')

  onMounted(() => {
    void loadManifest(prefix)
      .then(m => {
        manifest.value = m
      })
      .catch(() => {})
  })

  return manifest
}
