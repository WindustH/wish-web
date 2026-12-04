<script setup lang="ts">
import { computed, onScopeDispose, provide, ref, watch } from 'vue';
import { createChat } from '../../core/state/chatSlice.ts';
import { i18n } from '../../core/i18n/index.ts';
import { tr } from '../../core/i18n/tr.ts';
import { replyContextKey } from '../../domain/references/context.ts';
import { fileMentionKey } from '../../domain/references/useFileMention.ts';
import Icon from '../../ui/components/Icon.vue';
import Modal from '../../ui/components/Modal.vue';
import { usePageActivity } from '../../ui/composables/usePageActivity.ts';
import { useDocumentVisible } from '../../ui/composables/useDocumentVisible.ts';
import { useIsMobile } from '../../ui/composables/useMedia.ts';
import ChatLog from './ChatLog.vue';
import { previewChatKey } from './transcriptChat.ts';

const props = defineProps<{ session: string; title: string; openAction?: boolean }>();
defineEmits<{ close: []; open: [] }>();
const preview = createChat({ previewOnly: true });
provide(previewChatKey, preview);
provide(replyContextKey, undefined);
provide(fileMentionKey, undefined);
const modal = ref<InstanceType<typeof Modal>>();
const mobile = useIsMobile();
const page = usePageActivity();
const visible = useDocumentVisible();
watch(
  computed(() => page.value && visible.value),
  (active) => {
    preview.setVisible(active);
    if (active) preview.reconnectNow();
  },
  { immediate: true },
);
watch(
  () => props.session,
  (id) => void preview.open(id),
  { immediate: true },
);
onScopeDispose(() => preview.close(false));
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
          v-if="openAction"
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
    <p v-if="preview.missingSessionId.value" class="hint preview-status" role="status">
      {{ tr('此会话已不存在', 'This conversation is no longer available') }}
    </p>
    <p v-else-if="!preview.loadingInitial.value && !preview.snapshot.value" class="hint preview-status" role="alert">
      {{ tr('无法加载会话', 'Could not load conversation') }}
      <button class="btn sm" @click="preview.reload()">{{ i18n.t('common.retry') }}</button>
    </p>
    <ChatLog v-else class="modal-scroll-region" data-sheet-drag-ignore :session-id="session" />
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
.session-transcript-preview .preview-status {
  padding: 12px 20px;
}
</style>
