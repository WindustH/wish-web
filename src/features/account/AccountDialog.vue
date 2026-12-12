<script setup lang="ts">
// Account status as a window over the app, opened from the desktop navigation bar.
import { watch } from 'vue';
import Modal from '../../ui/components/Modal.vue';
import { useIsMobile } from '../../ui/composables/useMedia.ts';
import { tr } from '../../core/i18n/tr.ts';
import RefreshStamp from '../../ui/components/RefreshStamp.vue';
import AccountStatus from './AccountStatus.vue';
import { useAccountStates } from './useAccountStates.ts';

const isMobile = useIsMobile();
const props = defineProps<{ open: boolean }>();
defineEmits<{ close: [] }>();
const { rows, loading, error, checkedAt, refresh, retry, cancel } = useAccountStates();
// Each opening reads again; the last readings stay on screen meanwhile.
watch(
  () => props.open,
  (open) => {
    if (open) void refresh();
    else cancel();
  },
  { immediate: true },
);
</script>

<template>
  <Modal
    :open="open"
    :sheet="isMobile"
    :content-class="rows.length >= 3 ? 'account-window account-many' : 'account-window'"
    :title="tr('账户状态', 'Account status')"
    @close="$emit('close')"
  >
    <template #actions><RefreshStamp :at="checkedAt" :loading="loading" @refresh="refresh" /></template>
    <AccountStatus :rows="rows" :loading="loading" :error="error" @retry="retry" @settings="$emit('close')" />
  </Modal>
</template>

<style>
.modal-card.account-window:not(.modal-page):not(.modal-sheet) {
  width: min(92vw, 34rem);
}
.modal-card.account-window.account-many:not(.modal-page):not(.modal-sheet) {
  width: min(92vw, 44rem);
}
</style>
