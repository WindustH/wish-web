<script setup lang="ts">
import { computed } from 'vue';
import type { QueuedDelivery } from '../../core/api/types.ts';
import type { ContentBlock } from '../../core/api/userContent.ts';
import { splitAttachmentText } from '../../core/attachmentPlaceholders.ts';
import { i18n } from '../../core/i18n/index.ts';
import Icon from '../../ui/components/Icon.vue';
import '../../styles/inlineAttachmentToken.css';

const props = defineProps<{ item?: QueuedDelivery; content?: ContentBlock[] }>();
// A null part is one image occurrence. Keep text boundaries intact, including repeated uses of one attachment.
const parts = computed<(string | null)[]>(() => {
  if (props.item) {
    const images = props.item.attachments.filter((a) => a.kind === 'image');
    return [
      ...splitAttachmentText(props.item.text, images).map((part) => (part.type === 'text' ? part.text : null)),
      ...images.filter((a) => !a.placeholder).map(() => null),
    ];
  }
  return (props.content ?? []).flatMap<string | null>((block) =>
    block.type === 'text'
      ? [block.text]
      : block.type === 'image' || (block.type === 'reply' && block.reference.imageId)
        ? [null]
        : [],
  );
});
const hint = computed(() => parts.value.map((part) => part ?? `[${i18n.t('chat.image')}]`).join(''));
</script>

<template>
  <span class="queue-text" :data-hint="hint || undefined"
    ><template v-for="(part, index) in parts" :key="index"
      ><span
        v-if="part === null"
        class="inline-attachment-token queue-image-token"
        role="img"
        :aria-label="i18n.t('chat.image')"
        ><Icon name="image" /></span
      ><template v-else>{{ part }}</template></template
    ><template v-if="!hint">{{ i18n.t('chat.queueUntitled') }}</template></span
  >
</template>
