<script setup lang="ts">
import Icon from '../../ui/components/Icon.vue';
defineProps<{ title: string; icon?: string; hint?: string }>();
</script>

<template>
  <span class="set-label" :class="{ 'tool-row-label': icon }">
    <Icon v-if="icon" :name="icon" :size="18" />
    <span>{{ title }}</span>
    <small v-if="hint">{{ hint }}</small>
  </span>
</template>

<style scoped>
.tool-row-label {
  display: grid;
  grid-template-columns: 18px minmax(0, 1fr);
  column-gap: 10px;
  align-items: center;
}
.tool-row-label .icon {
  color: var(--fg-muted);
}
.tool-row-label small {
  grid-column: 2;
}
</style>
