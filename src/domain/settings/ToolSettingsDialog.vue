<script setup lang="ts">
import { ref } from 'vue';
import { tr } from '../../core/i18n/tr.ts';
import SettingsPage from '../../ui/components/SettingsPage.vue';
import { useIsMobile } from '../../ui/composables/useMedia.ts';
const mobile = useIsMobile();

defineProps<{ open: boolean; title: string; disabled?: boolean }>();
const emit = defineEmits<{ close: [] }>();
const modal = ref<InstanceType<typeof SettingsPage>>();
</script>

<template>
  <SettingsPage
    ref="modal"
    :page="mobile"
    :open="open"
    :title="title"
    content-class="tool-settings-dialog"
    @close="emit('close')"
  >
    <fieldset class="settings-form" :disabled="disabled">
      <div class="set-card"><slot /></div>
    </fieldset>
    <template #footer>
      <span class="tool-settings-note">{{
        tr('更改随上一级设置一起保存。', 'Save changes in the parent settings.')
      }}</span>
      <button type="button" class="btn" @click="modal?.close()">{{ tr('完成', 'Done') }}</button>
    </template>
  </SettingsPage>
</template>

<style>
@media (min-width: 900px) {
  .modal-card.tool-settings-dialog {
    width: min(calc(100% - 24px), 34rem);
    max-height: min(calc(var(--viewport-height, 100dvh) - 32px), 43rem);
  }
}
.tool-settings-dialog .set-row {
  grid-template-columns: minmax(0, 1fr) minmax(0, 8rem);
  column-gap: 12px;
}
.tool-settings-note {
  flex: 1 1 10rem;
  min-width: 0;
  margin-inline-end: auto;
  color: var(--fg-subtle);
  font-size: 12px;
}
</style>
