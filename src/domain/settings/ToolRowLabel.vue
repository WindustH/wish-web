<script setup lang="ts">
import Icon from '../../ui/components/Icon.vue';
import { tr } from '../../core/i18n/tr.ts';
import SettingHint from './SettingHint.vue';
defineProps<{ title: string; icon?: string; hint?: string; hintId?: string }>();
</script>

<template>
  <span class="set-label" :class="{ 'tool-row-label': icon }">
    <Icon v-if="icon" :name="icon" :size="18" />
    <span v-if="hint && hintId" class="set-field-heading">
      {{ title }}
      <SettingHint icon-only :id="hintId" :text="hint" :label="tr(`${title}说明`, `About ${title}`)" />
    </span>
    <span v-else>{{ title }}</span>
    <small v-if="hint && !hintId">{{ hint }}</small>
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
