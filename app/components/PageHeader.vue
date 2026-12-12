<script setup lang="ts">
withDefaults(
  defineProps<{
    icon?: string
    title: string
    description?: string
    /** Background classes for the cover image area. Omit for no cover. */
    cover?: string
    /** Align with full-width database pages. */
    wide?: boolean
    /** Use full available width with compact horizontal padding. */
    fluid?: boolean
    compact?: boolean
  }>(),
  {
    icon: undefined,
    description: undefined,
    cover: undefined,
    wide: false,
    fluid: false,
    compact: false,
  }
)
</script>

<template>
  <header>
    <div v-if="cover" class="h-[28vh] max-h-60 min-h-32 w-full" :class="cover" />
    <div
      :class="[
        fluid
          ? 'mx-auto w-full max-w-[1280px] px-2 sm:px-3 md:px-4'
          : wide
            ? 'page-column-wide'
            : 'page-column',
        cover ? '-mt-10' : compact ? 'pt-3' : 'pt-12',
      ]"
    >
      <div
        v-if="icon"
        class="inline-flex size-16 items-center justify-center rounded-xl bg-theme-surface text-4xl text-theme-text shadow-xs"
        aria-hidden="true"
      >
        <span :class="icon" />
      </div>
      <h1
        class="font-bold leading-tight tracking-tight"
        :class="[icon ? 'mt-4' : '', compact ? 'text-2xl' : 'text-[2.5rem]']"
      >
        {{ title }}
      </h1>
      <p v-if="description" class="mt-1 text-base text-theme-textmuted">{{ description }}</p>
      <div v-if="$slots.default" class="mt-3">
        <slot />
      </div>
    </div>
  </header>
</template>
