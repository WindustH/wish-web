<script setup lang="ts">
// The adjacent percentage carries the text; the arc shows what is left, starting at noon.
defineProps<{ remaining: number }>();
</script>

<template>
  <svg class="quota-ring" aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke-width="3">
    <circle cx="10" cy="10" r="8" stroke="var(--line-strong)" />
    <circle
      cx="10"
      cy="10"
      r="8"
      pathLength="100"
      :stroke-dasharray="`${remaining} 100`"
      transform="rotate(-90 10 10)"
      stroke="var(--level, var(--ok))"
    />
  </svg>
</template>

<style scoped>
.quota-ring {
  flex: none;
  width: 1.16em;
  height: 1.16em;
}
</style>
