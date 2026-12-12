<script setup lang="ts">
import { computed, ref } from '#imports'
import TaxonToggle from '~/components/TaxonToggle.vue'
import { useGenomesDb } from '~/composables/useGenomesDb'
import { formatNumber } from '~/utils/format'
import type { TaxonNode } from '#shared/types/genomes'

const { getTaxa } = useGenomesDb()

const props = withDefaults(defineProps<{ node: TaxonNode; depth?: number }>(), { depth: 0 })

const open = ref(false)
const loading = ref(false)
const error = ref<string | null>(null)
const children = ref<TaxonNode[] | null>(null)

const expandable = computed(() => props.node.child_count > 0)

async function toggle() {
  if (!expandable.value) return
  open.value = !open.value
  if (!open.value || children.value) return

  loading.value = true
  error.value = null
  try {
    const res = await getTaxa({ parent_taxid: props.node.taxid })
    children.value = res.children
  } catch {
    error.value = 'Could not load children'
    open.value = false
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <div>
    <button
      type="button"
      class="group flex w-full items-center gap-1 rounded-md py-0.5 pr-2 text-left n-hover"
      :style="{ paddingLeft: `${depth * 1.25 + 0.125}rem` }"
      :aria-expanded="expandable ? open : undefined"
      :disabled="!expandable"
      @click="toggle"
    >
      <span
        class="flex size-5 shrink-0 items-center justify-center rounded text-theme-textmuted"
        :class="{ 'opacity-30': !expandable }"
      >
        <span
          v-if="loading"
          class="i-carbon-circle-dash animate-spin text-xs"
          aria-label="Loading"
        />
        <span
          v-else
          class="i-carbon-caret-right text-xs transition-transform duration-150"
          :class="{ 'rotate-90': open }"
        />
      </span>
      <span class="truncate text-sm">{{ node.name ?? `taxid ${node.taxid}` }}</span>
      <span
        v-if="node.rank && node.rank !== 'no rank'"
        class="n-chip ml-1 bg-theme-hover text-theme-textmuted font-normal"
      >
        {{ node.rank }}
      </span>
      <span class="ml-auto shrink-0 pl-3 text-xs tabular-nums text-theme-textmuted">
        {{ formatNumber(node.species_count) }} species
      </span>
    </button>
    <p
      v-if="error"
      class="text-xs text-[#e16259]"
      :style="{ paddingLeft: `${(depth + 1) * 1.25 + 0.5}rem` }"
    >
      {{ error }}
    </p>
    <div v-if="open && children">
      <TaxonToggle v-for="child in children" :key="child.taxid" :node="child" :depth="depth + 1" />
      <p
        v-if="!children.length"
        class="py-0.5 text-xs text-theme-textmuted"
        :style="{ paddingLeft: `${(depth + 1) * 1.25 + 1.5}rem` }"
      >
        No child taxa
      </p>
    </div>
  </div>
</template>
