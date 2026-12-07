<script setup lang="ts">
import { computed } from 'vue';
import { splitAttachmentText } from '../../core/attachmentPlaceholders.ts';
import { i18n } from '../../core/i18n/index.ts';
import Icon from '../../ui/components/Icon.vue';

const props = defineProps<{ text: string; attachments: { kind: string; placeholder?: string }[] }>();
const images = computed(() => props.attachments.filter((a) => a.kind === 'image'));
// The editor needs the original tokens on refill; remove only known image tokens from the display copy.
const caption = computed(() =>
  images.value.length
    ? splitAttachmentText(props.text, images.value)
        .flatMap((part) => (part.type === 'text' ? [part.text] : []))
        .join(' ')
        .trim()
    : props.text,
);
</script>

<template>
  <span v-if="images.length" class="queue-images" role="img" :aria-label="i18n.t('chat.hasImages')">
    <Icon name="image" />
  </span>
  <span class="queue-text" :data-hint="caption || undefined">{{
    caption || (images.length ? '' : i18n.t('chat.queueUntitled'))
  }}</span>
</template>
