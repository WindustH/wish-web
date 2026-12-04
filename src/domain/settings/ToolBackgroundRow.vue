<script setup lang="ts">
import SwitchRow from './SwitchRow.vue';
import { tr } from '../../core/i18n/tr.ts';
defineProps<{ disabled?: boolean }>();
const enabled = defineModel<boolean>({ required: true });
</script>
<template>
  <SwitchRow
    v-model="enabled"
    :disabled="disabled"
    :name="tr('有新消息时将工具转入后台', 'Background tools for new messages')"
  />
</template>
