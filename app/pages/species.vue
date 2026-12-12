<script setup lang="ts">
import { navigateTo, useRoute } from '#imports'

const route = useRoute()

await navigateTo({ path: '/', query: route.query }, { replace: true })
</script>

<template>
  <div />
</template>
