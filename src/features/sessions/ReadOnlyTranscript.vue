<script setup lang="ts">
import { computed, onScopeDispose, provide, watch } from 'vue';
import { createChat } from '../../core/state/chatSlice.ts';
import { i18n } from '../../core/i18n/index.ts';
import { tr } from '../../core/i18n/tr.ts';
import { replyContextKey } from '../../domain/references/context.ts';
import { fileMentionKey } from '../../domain/references/useFileMention.ts';
import { pageActivityKey, usePageActivity } from '../../ui/composables/usePageActivity.ts';
import { useDocumentVisible } from '../../ui/composables/useDocumentVisible.ts';
import ChatLog from './ChatLog.vue';
import { previewChatKey } from './transcriptChat.ts';

const props = withDefaults(defineProps<{ session: string; active?: boolean }>(), { active: true });
const preview = createChat({ previewOnly: true });
provide(previewChatKey, preview);
provide(replyContextKey, undefined);
provide(fileMentionKey, undefined);
const page = usePageActivity();
const paneActive = computed(() => page.value && props.active);
provide(pageActivityKey, paneActive);
const visible = useDocumentVisible();
watch(
  computed(() => paneActive.value && visible.value),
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
  <div class="readonly-transcript" data-keyboard-boundary data-sheet-drag-ignore>
    <p v-if="preview.missingSessionId.value" class="hint preview-status" role="status">
      {{ tr('此会话已不存在', 'This conversation is no longer available') }}
    </p>
    <p v-else-if="!preview.loadingInitial.value && !preview.snapshot.value" class="hint preview-status" role="alert">
      {{ tr('无法加载会话', 'Could not load conversation') }}
      <button class="btn sm" @click="preview.reload()">{{ i18n.t('common.retry') }}</button>
    </p>
    <ChatLog v-else :session-id="session" />
  </div>
</template>
<style scoped>
.readonly-transcript {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  min-width: 0;
  overflow: hidden;
}
.preview-status {
  padding: 12px 20px;
}
</style>
