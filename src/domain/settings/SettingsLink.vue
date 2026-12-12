<script setup lang="ts">
import ToolRowLabel from './ToolRowLabel.vue';
import Icon from '../../ui/components/Icon.vue';
defineProps<{ title: string; icon: string; disabled?: boolean; summary?: string; hint?: string }>();
</script>
<template>
  <button type="button" class="set-row inline settings-link" :disabled="disabled">
    <ToolRowLabel :title="title" :icon="icon" :hint="hint" />
    <span class="link-end"
      ><span v-if="summary">{{ summary }}</span
      ><Icon name="chevron-right" :size="16"
    /></span>
  </button>
</template>
<style scoped>
.set-row.settings-link {
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 10px;
  width: 100%;
  border: none;
  background-color: transparent;
  color: var(--fg);
  font: inherit;
  text-align: start;
  cursor: pointer;
}
.set-card .set-row + .settings-link {
  border-top: 1px solid var(--line);
}
.settings-link:disabled {
  opacity: 0.55;
  cursor: default;
}
.link-end {
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--fg-subtle);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}
@media (hover: hover) {
  .settings-link:not(:disabled):hover {
    background-color: var(--bg-hover);
  }
}
</style>
