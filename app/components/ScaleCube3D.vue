<script setup lang="ts">
import {
  computed,
  onBeforeUnmount,
  onMounted,
  ref,
  shallowRef,
  useRuntimeConfig,
  watch,
} from '#imports'
import {
  closestReferenceIndex,
  formatScaleLength,
  formatScaleRatio,
  licenceUrl,
  referenceCredit,
  type ScaleReference,
} from '~/utils/scaleReferences'
import type { ScaleSceneHandle } from '~/utils/scaleScene'
import type { TaxaModelEntry } from '~/utils/taxaModels'

const props = withDefaults(
  defineProps<{
    /**
     * Subject box in meters: [length (x), height (y), width (z)]. Equal values render a cube.
     * The length drives the closest-reference pick and the ratio text.
     */
    boxM: readonly [number, number, number]
    /** Short label for the cube, e.g. "Volume cube". */
    cubeName: string
    /** One-line explanation of what the cube represents. */
    cubeNote?: string | null
    references: readonly ScaleReference[]
    /** Optional 3D GLB model from `public/models/taxa/` rendered instead of the plain cube. */
    subjectModel?: TaxaModelEntry | null
    subjectModelMatch?: 'exact' | 'clade' | null
    /** Accent hue for the cube; desaturated in the scene. */
    accent?: string
    ariaLabel?: string
  }>(),
  {
    cubeNote: null,
    subjectModel: null,
    subjectModelMatch: null,
    accent: '#2383e2',
    ariaLabel: '3D scale comparison',
  }
)

const hostEl = ref<HTMLDivElement | null>(null)
const cubeLabelEl = ref<HTMLSpanElement | null>(null)
const refLabelEl = ref<HTMLSpanElement | null>(null)

const handle = shallowRef<ScaleSceneHandle | null>(null)
const status = ref<'loading' | 'ready' | 'unsupported'>('loading')
const modelLoading = ref(false)
const runtimeConfig = useRuntimeConfig()
const modelBaseUrl = `${runtimeConfig.app.baseURL.replace(/\/?$/, '/')}models/scale/`
const taxaBaseUrl = `${runtimeConfig.app.baseURL.replace(/\/?$/, '/')}models/taxa/`
const subjectModelUrl = computed(() =>
  props.subjectModel ? `${taxaBaseUrl}${props.subjectModel.taxid}.glb` : null
)

const lengthM = computed(() => (props.subjectModel ? Math.max(...props.boxM) : props.boxM[0]))
const isCube = computed(() => {
  if (props.subjectModel) return false
  const [x, y, z] = props.boxM
  return Math.abs(x - y) / x < 0.01 && Math.abs(x - z) / x < 0.01
})
const shapeWord = computed(() =>
  props.subjectModel ? 'organism length' : isCube.value ? 'cube edge' : 'cuboid length'
)

const autoIndex = computed(() => closestReferenceIndex(props.references, lengthM.value))
const selectedIndex = ref(autoIndex.value)
watch(autoIndex, i => (selectedIndex.value = i))

const reference = computed<ScaleReference | null>(
  () => props.references[selectedIndex.value] ?? props.references[0] ?? null
)
const isAuto = computed(() => selectedIndex.value === autoIndex.value)
const canSmaller = computed(() => selectedIndex.value > 0)
const canLarger = computed(() => selectedIndex.value < props.references.length - 1)

function step(delta: number) {
  const next = selectedIndex.value + delta
  if (next >= 0 && next < props.references.length) selectedIndex.value = next
}

const credit = computed(() => (reference.value ? referenceCredit(reference.value) : null))

const cubeText = computed(() => formatScaleLength(lengthM.value))
const dimsText = computed(() => {
  if (isCube.value) return `${formatScaleLength(lengthM.value)} edge`
  const [x, y, z] = props.boxM
  return `${formatScaleLength(x)} × ${formatScaleLength(z)} × ${formatScaleLength(y)}`
})
const refText = computed(() => (reference.value ? formatScaleLength(reference.value.sizeM) : '—'))

const ratioText = computed(() => {
  const r = reference.value
  if (!r || !(lengthM.value > 0)) return ''
  const axis = r.axis === 'height' ? 'height' : 'length'
  const ratio = r.sizeM / lengthM.value
  const shape = shapeWord.value
  if (ratio >= 0.95 && ratio <= 1.05) return `${r.name} ${axis} roughly equals the ${shape}`
  return ratio > 1
    ? `${r.name} ${axis} is ${formatScaleRatio(ratio)} the ${shape}`
    : `${shape.charAt(0).toUpperCase()}${shape.slice(1)} is ${formatScaleRatio(1 / ratio)} the ${r.name.toLowerCase()} ${axis}`
})

// 2D fallback when WebGL is unavailable: proportional bars, clamped so neither vanishes.
const fallbackBars = computed(() => {
  const r = reference.value
  if (!r) return null
  const max = Math.max(lengthM.value, r.sizeM)
  const pct = (v: number) => Math.max(3, (v / max) * 100)
  return { cube: pct(lengthM.value), ref: pct(r.sizeM) }
})

function isDarkNow() {
  return document.documentElement.classList.contains('dark')
}

let disposed = false
let themeObserver: MutationObserver | null = null

function pushComparison() {
  if (handle.value && reference.value) {
    handle.value.setComparison(props.boxM, reference.value, subjectModelUrl.value)
  }
}

onMounted(async () => {
  const host = hostEl.value
  if (!host) return
  try {
    const { createScaleScene } = await import('~/utils/scaleScene')
    if (disposed) return
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
    const h = createScaleScene({
      host,
      cubeLabel: cubeLabelEl.value,
      refLabel: refLabelEl.value,
      dark: isDarkNow(),
      accent: props.accent,
      reducedMotion,
      modelBaseUrl,
      onLoading: loading => (modelLoading.value = loading),
    })
    if (!h) {
      status.value = 'unsupported'
      return
    }
    handle.value = h
    status.value = 'ready'
    pushComparison()
    themeObserver = new MutationObserver(() => handle.value?.setDark(isDarkNow()))
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class'],
    })
  } catch {
    status.value = 'unsupported'
  }
})

watch([() => props.boxM.join(), reference, subjectModelUrl], pushComparison)
watch(
  () => props.accent,
  a => handle.value?.setAccent(a)
)

onBeforeUnmount(() => {
  disposed = true
  themeObserver?.disconnect()
  themeObserver = null
  handle.value?.dispose()
  handle.value = null
})
</script>

<template>
  <figure v-if="reference && lengthM > 0" class="m-0" :aria-label="ariaLabel">
    <div class="relative h-[210px] select-none overflow-hidden bg-transparent">
      <div ref="hostEl" class="absolute inset-0" />

      <!-- In-scene labels, positioned every frame by the scene -->
      <span
        ref="cubeLabelEl"
        class="pointer-events-none absolute left-0 top-0 whitespace-nowrap rounded bg-theme-background/80 px-1 py-px text-[9.5px] font-medium tabular-nums text-theme-text opacity-0 shadow-2xs backdrop-blur-sm"
        :class="status !== 'ready' && 'hidden'"
      >
        {{ cubeText }}
      </span>
      <span
        ref="refLabelEl"
        class="pointer-events-none absolute left-0 top-0 whitespace-nowrap rounded bg-theme-background/80 px-1 py-px text-[9.5px] tabular-nums text-theme-textmuted opacity-0 shadow-2xs backdrop-blur-sm"
        :class="(status !== 'ready' || modelLoading) && 'hidden'"
      >
        {{ reference.name }} · {{ refText }}
      </span>

      <div
        v-if="status === 'loading'"
        class="absolute inset-0 flex items-center justify-center text-[11px] text-theme-textmuted"
      >
        <span class="i-carbon-cube mr-1.5 size-4 animate-pulse" aria-hidden="true" />
        Preparing 3D view
      </div>

      <div
        v-else-if="status === 'unsupported' && fallbackBars"
        class="absolute inset-0 flex flex-col px-6 pb-3 pt-4"
      >
        <div class="flex flex-1 items-end justify-center gap-10">
          <div class="flex h-full flex-col items-center justify-end">
            <div
              class="aspect-square max-h-full rounded-sm border border-theme-textmuted/50 bg-theme-textmuted/25"
              :style="{ height: `${fallbackBars.cube}%` }"
            />
          </div>
          <div class="flex h-full flex-col items-center justify-end">
            <div
              class="w-6 rounded-sm bg-theme-textmuted/40"
              :style="{ height: `${fallbackBars.ref}%` }"
            />
          </div>
        </div>
        <p class="mt-2 text-center text-[10px] text-theme-textmuted">
          3D view unavailable (WebGL disabled). Showing a flat comparison.
        </p>
      </div>

      <button
        v-if="status === 'ready'"
        type="button"
        class="absolute right-1.5 top-1.5 inline-flex size-6 cursor-pointer items-center justify-center rounded text-theme-textmuted transition-colors hover:bg-theme-hover hover:text-theme-text"
        title="Reset view (or double-click the scene)"
        aria-label="Reset 3D view"
        @click="handle?.resetView()"
      >
        <span class="i-carbon-reset size-3.5" aria-hidden="true" />
      </button>
      <span
        v-if="status === 'ready'"
        class="pointer-events-none absolute bottom-1.5 left-2 flex items-center gap-1 text-[9px] text-theme-textmuted/70"
      >
        <template v-if="modelLoading">
          <span class="i-carbon-circle-dash size-3 animate-spin" aria-hidden="true" />
          Loading {{ reference.name.toLowerCase() }}
        </template>
        <template v-else>Drag to orbit</template>
      </span>
    </div>

    <figcaption class="mt-2">
      <div class="flex items-center justify-between gap-3">
        <div class="min-w-0">
          <div class="text-[9.5px] font-medium uppercase tracking-[0.08em] text-theme-textmuted">
            {{ cubeName }}
          </div>
          <div class="truncate text-[13px] font-semibold tabular-nums text-theme-text">
            {{ dimsText }}
          </div>
        </div>
        <div class="flex shrink-0 items-center gap-1">
          <button
            type="button"
            class="inline-flex size-6 cursor-pointer items-center justify-center rounded border border-theme-border text-theme-textmuted transition-colors hover:bg-theme-hover hover:text-theme-text disabled:cursor-default disabled:opacity-35 disabled:hover:bg-transparent"
            :disabled="!canSmaller"
            title="Compare with a smaller reference"
            aria-label="Smaller reference"
            @click="step(-1)"
          >
            <span class="i-carbon-chevron-left size-3.5" aria-hidden="true" />
          </button>
          <div class="min-w-[92px] text-right">
            <div class="text-[9.5px] font-medium uppercase tracking-[0.08em] text-theme-textmuted">
              {{ isAuto ? 'Closest reference' : 'Reference' }}
            </div>
            <div class="truncate text-[13px] font-semibold tabular-nums text-theme-text">
              {{ reference.name }} · {{ refText }}
            </div>
          </div>
          <button
            type="button"
            class="inline-flex size-6 cursor-pointer items-center justify-center rounded border border-theme-border text-theme-textmuted transition-colors hover:bg-theme-hover hover:text-theme-text disabled:cursor-default disabled:opacity-35 disabled:hover:bg-transparent"
            :disabled="!canLarger"
            title="Compare with a larger reference"
            aria-label="Larger reference"
            @click="step(1)"
          >
            <span class="i-carbon-chevron-right size-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      <!-- Reference ladder: one tick per landmark, smallest to largest -->
      <div class="mt-2 flex items-center gap-1" role="group" aria-label="Reference objects">
        <button
          v-for="(r, i) in references"
          :key="r.id"
          type="button"
          class="h-1.5 flex-1 cursor-pointer rounded-full transition-colors"
          :class="
            i === selectedIndex
              ? 'bg-theme-text/70'
              : i === autoIndex
                ? 'bg-theme-textmuted/45 hover:bg-theme-textmuted/70'
                : 'bg-theme-textmuted/20 hover:bg-theme-textmuted/45'
          "
          :title="`${r.name} · ${formatScaleLength(r.sizeM)}`"
          :aria-label="`${r.name}, ${formatScaleLength(r.sizeM)}`"
          :aria-pressed="i === selectedIndex"
          @click="selectedIndex = i"
        />
      </div>

      <p
        class="mt-1.5 flex items-baseline justify-between gap-2 text-[10.5px] text-theme-textmuted"
      >
        <span class="tabular-nums">{{ ratioText }}</span>
        <button
          v-if="!isAuto"
          type="button"
          class="shrink-0 cursor-pointer underline decoration-theme-textmuted/30 underline-offset-2 hover:text-theme-text"
          @click="selectedIndex = autoIndex"
        >
          Closest
        </button>
      </p>
      <p v-if="cubeNote" class="mt-1 text-[10.5px] leading-relaxed text-theme-textmuted/80">
        {{ cubeNote }}
      </p>
      <p v-if="subjectModel" class="mt-1 text-[9.5px] leading-relaxed text-theme-textmuted/60">
        Subject 3D model:
        <a
          :href="subjectModel.sourceUrl"
          target="_blank"
          rel="noopener noreferrer"
          class="underline decoration-theme-textmuted/30 underline-offset-2 hover:text-theme-text"
          >{{ subjectModel.title }}</a
        >
        <template v-if="subjectModelMatch === 'clade'">
          ({{ subjectModel.scientificName }})
        </template>
        by {{ subjectModel.author }},
        <a
          :href="subjectModel.licenceUrl"
          target="_blank"
          rel="noopener noreferrer"
          class="underline decoration-theme-textmuted/30 underline-offset-2 hover:text-theme-text"
          >{{ subjectModel.licence }}</a
        >
      </p>
      <p v-if="credit" class="mt-1 text-[9.5px] leading-relaxed text-theme-textmuted/60">
        {{ subjectModel ? 'Reference 3D model:' : '3D model:' }}
        <a
          :href="credit.url"
          target="_blank"
          rel="noopener noreferrer"
          class="underline decoration-theme-textmuted/30 underline-offset-2 hover:text-theme-text"
          >{{ credit.title }}</a
        >
        by {{ credit.author }},
        <a
          :href="licenceUrl(credit.licence)"
          target="_blank"
          rel="noopener noreferrer"
          class="underline decoration-theme-textmuted/30 underline-offset-2 hover:text-theme-text"
          >{{ credit.licence }}</a
        >
      </p>
    </figcaption>
  </figure>
</template>
