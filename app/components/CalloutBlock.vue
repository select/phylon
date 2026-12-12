<script setup lang="ts">
withDefaults(
  defineProps<{
    icon?: string
    tone?: 'default' | 'blue' | 'yellow'
  }>(),
  { icon: 'i-mdi-lightbulb-outline', tone: 'default' }
)

const TONES = {
  default: 'bg-theme-surface',
  blue: 'bg-[#e7f3f8] dark:bg-[#1f282d]',
  yellow: 'bg-[#fbf3db] dark:bg-[#2c2817]',
} as const
</script>

<template>
  <div class="flex gap-3 rounded-md px-4 py-4" :class="TONES[tone]">
    <span class="mt-0.5 inline-block size-5 shrink-0" :class="icon" aria-hidden="true" />
    <div class="min-w-0 flex-1 leading-6">
      <slot />
    </div>
  </div>
</template>
