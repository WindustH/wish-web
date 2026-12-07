<script setup lang="ts">
import { ref, shallowRef } from 'vue';
import type { QueuedDelivery } from '../../core/api/types.ts';
import { tr } from '../../core/i18n/tr.ts';
import { createEmptyStream } from '../../core/state/chatStream.ts';
import QueueDock from '../sessions/QueueDock.vue';

function examples(): QueuedDelivery[] {
  return [
    {
      id: 'a',
      state: 'queued',
      mode: 'steer',
      text: tr('先看一下这张截图。', 'Start with this screenshot.'),
      attachments: [{ kind: 'image', blob_id: 'sample' }],
    },
    {
      id: 'b',
      state: 'queued',
      mode: 'steer',
      text: tr('也检查一下移动端的布局。', 'Check the mobile layout too.'),
      attachments: [],
    },
    {
      id: 'c',
      state: 'queued',
      mode: 'queue',
      text: tr('完成后整理一份简短的总结。', 'Write a short summary when you finish.'),
      attachments: [],
    },
  ];
}
const items = shallowRef(examples());
const draft = ref('');
// All queue operations belong to this sample, never the active conversation.
const queue = {
  sessionId: ref(null),
  snapshot: shallowRef(null),
  stream: shallowRef(createEmptyStream()),
  retryingRun: ref(false),
  async retryRun() {},
  async cancelQueued(id: string) {
    const next = items.value.filter((row) => row.id !== id);
    if (next.length === items.value.length) return false;
    items.value = next;
    return true;
  },
  async moveQueued(id: string, before: string | null) {
    const item = items.value.find((row) => row.id === id);
    if (!item) return;
    const next = items.value.filter((row) => row !== item);
    next.splice(before ? next.findIndex((row) => row.id === before) : next.length, 0, item);
    items.value = next;
  },
};
</script>
<template>
  <div class="queue-preview">
    <QueueDock v-if="items.length" :queue="queue" :items="items" :refill="(text) => (draft = text)" default-open />
    <button
      class="btn ghost sm"
      @click="
        items = examples();
        draft = '';
      "
    >
      {{ tr('重置示例', 'Reset example') }}
    </button>
    <p>{{ draft || tr('仅供预览，不会更改当前会话。', 'Sample messages only. Your conversation is unchanged.') }}</p>
  </div>
</template>
<style scoped>
.queue-preview {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.queue-preview p {
  width: 100%;
  margin: 0;
  color: var(--fg-muted);
}
</style>
