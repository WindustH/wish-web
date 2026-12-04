<script setup lang="ts">
import { ref } from 'vue';
import { i18n } from '../../core/i18n/index.ts';
import { tr } from '../../core/i18n/tr.ts';
import Icon from '../../ui/components/Icon.vue';
import Modal from '../../ui/components/Modal.vue';
import { useIsMobile } from '../../ui/composables/useMedia.ts';
import ReadOnlyTranscript from './ReadOnlyTranscript.vue';
defineProps<{ session: string; title: string }>();
defineEmits<{ close: []; open: [] }>();
const modal = ref<InstanceType<typeof Modal>>();
const mobile = useIsMobile();
</script>
<template>
  <Modal
    ref="modal"
    open
    compact
    :sheet="mobile"
    :title="title"
    content-class="session-transcript-preview"
    body-scroll="content"
    @close="$emit('close')"
  >
    <template #compact-heading>
      <div class="preview-actions">
        <button
          type="button"
          class="btn ghost icon-only"
          :aria-label="tr('进入会话', 'Open conversation')"
          :data-hint="tr('进入会话', 'Open conversation')"
          @click="$emit('open')"
        >
          <Icon name="external-link" />
        </button>
        <button type="button" class="btn ghost icon-only" :aria-label="i18n.t('common.close')" @click="modal?.close()">
          <Icon name="x" />
        </button>
      </div>
    </template>
    <ReadOnlyTranscript class="modal-scroll-region" :session="session" />
  </Modal>
</template>
<style>
.modal-card.session-transcript-preview {
  height: min(calc(var(--viewport-height, 100dvh) * 0.78), 42rem);
}
.modal-card.session-transcript-preview:not(.modal-sheet) {
  width: min(94vw, 48rem);
  border: 0;
}
.modal-card.session-transcript-preview.compact > .modal-body {
  padding: 0;
  line-height: inherit;
}
.session-transcript-preview .preview-actions {
  display: flex;
  justify-content: flex-end;
  gap: 4px;
  padding: 4px 8px 0;
}
</style>
