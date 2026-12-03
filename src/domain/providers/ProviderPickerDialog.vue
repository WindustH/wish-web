<script setup lang="ts">
import PickerDialog from './PickerDialog.vue';
import type { PickerItem } from './types.ts';
import { tr } from '../../core/i18n/tr.ts';

defineProps<{ items: PickerItem[]; title?: string }>();
const emit = defineEmits<{ close: []; choose: [key: string] }>();
</script>

<template>
  <PickerDialog
    force-dialog
    :title="title || tr('添加提供商', 'Add provider')"
    :items="items"
    :placeholder="tr('搜索提供商、地区或套餐…', 'Search providers, regions or plans…')"
    @close="emit('close')"
    @choose="emit('choose', $event)"
  >
    <slot />
    <template v-if="$slots['footer-start']" #footer-start><slot name="footer-start" /></template>
  </PickerDialog>
</template>
