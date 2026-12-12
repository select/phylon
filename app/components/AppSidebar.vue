<script setup lang="ts">
import { useRoute } from '#imports'
import { NuxtLink } from '#components'
import { NAV_ITEMS, findNavItem } from '~/utils/navigation'

defineProps<{
  open: boolean
  overlay: boolean
  isDark: boolean
}>()

const emit = defineEmits<{
  close: []
  toggleDark: []
}>()

const route = useRoute()

function isActive(to: string): boolean {
  return findNavItem(route.path)?.to === to
}
</script>

<template>
  <aside
    class="group/sidebar z-40 shrink-0 overflow-hidden bg-theme-sidebar transition-[width,transform] duration-200 ease-out"
    :class="[
      overlay ? 'fixed inset-y-0 left-0 shadow-xl' : 'sticky top-0 h-screen',
      open ? 'w-60 border-r border-theme-border' : overlay ? 'w-60 -translate-x-full' : 'w-0',
    ]"
    :aria-hidden="!open"
  >
    <div class="flex h-full w-60 flex-col text-sm">
      <!-- Workspace header -->
      <div class="flex h-11 items-center gap-2 px-2">
        <NuxtLink
          to="/species"
          class="flex min-w-0 flex-1 items-center gap-2 rounded-md px-1.5 py-1 n-hover"
        >
          <span
            class="flex size-5 items-center justify-center rounded bg-theme-background text-sm shadow-sm"
          >
            <span class="i-mdi-dna text-sm text-theme-accent" aria-hidden="true" />
          </span>
          <span class="truncate font-medium">Tree of Life</span>
        </NuxtLink>
        <button
          type="button"
          class="n-btn px-1.5 opacity-100 md:opacity-0 group-hover/sidebar:opacity-100 focus-visible:opacity-100"
          title="Close sidebar"
          aria-label="Close sidebar"
          @click="emit('close')"
        >
          <span class="i-carbon-side-panel-close text-base" />
        </button>
      </div>

      <!-- Quick actions -->
      <div class="flex flex-col gap-px px-2 pb-2">
        <NuxtLink to="/species" class="n-btn w-full justify-start px-2">
          <span class="i-carbon-search text-sm" />
          <span>Search species</span>
        </NuxtLink>
      </div>

      <!-- Pages -->
      <nav class="flex flex-col gap-px px-2 pt-2" aria-label="Pages">
        <p class="px-2 pb-1 text-xs font-medium text-theme-textmuted">Workspace</p>
        <NuxtLink
          v-for="item in NAV_ITEMS"
          :key="item.to"
          :to="item.to"
          class="flex items-center gap-2 rounded-md px-2 py-1 n-hover"
          :class="
            isActive(item.to)
              ? 'bg-theme-hover font-medium text-theme-text'
              : 'text-theme-textmuted'
          "
          :aria-current="isActive(item.to) ? 'page' : undefined"
        >
          <span class="inline-block size-4 shrink-0" :class="item.emoji" aria-hidden="true" />
          <span class="truncate">{{ item.label }}</span>
        </NuxtLink>
      </nav>

      <!-- Footer -->
      <div class="mt-auto flex flex-col gap-px border-t border-theme-border p-2">
        <button type="button" class="n-btn w-full justify-start px-2" @click="emit('toggleDark')">
          <span :class="isDark ? 'i-carbon-sun' : 'i-carbon-moon'" class="text-sm" />
          <span>{{ isDark ? 'Light mode' : 'Dark mode' }}</span>
        </button>
        <a
          href="https://www.ncbi.nlm.nih.gov/refseq/"
          target="_blank"
          rel="noopener"
          class="n-btn w-full justify-start px-2"
        >
          <span class="i-carbon-data-base text-sm" />
          <span>Data: NCBI RefSeq</span>
        </a>
      </div>
    </div>
  </aside>
</template>
