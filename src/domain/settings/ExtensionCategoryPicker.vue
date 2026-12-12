<script setup lang="ts">
import { i18n } from '../../core/i18n/index.ts';
import SettingsLink from './SettingsLink.vue';
import { tr } from '../../core/i18n/tr.ts';

defineProps<{
  categories: readonly { id: string; label: string; icon: string; status?: string }[];
}>();
const emit = defineEmits<{ selected: [value: string] }>();
</script>
<template>
  <nav class="extension-categories set-card" :aria-label="i18n.t('extension.categories')">
    <SettingsLink
      v-for="item in categories"
      :key="item.id"
      :title="item.label"
      :icon="item.icon"
      :hint="item.status"
      :aria-label="tr('配置', 'Configure') + ' ' + item.label"
      @click="emit('selected', item.id)"
    />
  </nav>
</template>
