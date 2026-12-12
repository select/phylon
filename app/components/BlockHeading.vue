<script setup lang="ts">
defineProps<{ title: string }>()
</script>

<template>
  <div class="mt-10 mb-2 flex items-end justify-between gap-4">
    <h2 class="text-2xl font-semibold tracking-tight">{{ title }}</h2>
    <slot />
  </div>
</template>
