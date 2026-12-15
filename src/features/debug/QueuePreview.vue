<script setup lang="ts">
import { ref, shallowRef } from 'vue';
import type { QueuedDelivery } from '../../core/api/types.ts';
import { tr } from '../../core/i18n/tr.ts';
import { createEmptyStream } from '../../core/state/chatStream.ts';
import { toast } from '../../ui/toast.ts';
import BadgedIcon from '../../ui/components/BadgedIcon.vue';
import QueueDock from '../sessions/QueueDock.vue';

defineProps<{ label: string }>();
function examples(): QueuedDelivery[] {
  const sampleImage = (id: string) => ({ kind: 'image', blob_id: `sample/${id}`, placeholder: `<image-${id}>` });
  const image = sampleImage('a'.repeat(64));
  const second = sampleImage('b'.repeat(64));
  return [
    {
      id: 'a',
      state: 'queued',
      mode: 'steer',
      text: tr(
        `对比这张${image.placeholder}和这张${second.placeholder}。`,
        `Compare this ${image.placeholder} with this ${second.placeholder}.`,
      ),
      attachments: [image, second],
    },
    {
      id: 'b',
      state: 'queued',
      mode: 'steer',
      text: image.placeholder,
      attachments: [image],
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
  <QueueDock
    :queue="queue"
    :items="items"
    :refill="() => toast(tr('已从示例队列取出消息', 'Message removed from the sample queue'))"
  >
    <template #trigger>
      <button type="button" class="btn" data-preview-open="message-queue" @click="items = examples()">
        <BadgedIcon name="queue" :count="items.length" />{{ label }}
      </button>
    </template>
  </QueueDock>
</template>
