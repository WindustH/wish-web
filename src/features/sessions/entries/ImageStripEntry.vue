<script setup lang="ts">
import { computed } from 'vue';
import type { AttachmentContent } from '../../../core/api/userContent.ts';
import type { EntryView } from '../../../core/api/projections.ts';
import type { ImageStripItem } from '../../../domain/chat/imageAlbums.ts';
import MessageContext from '../../../domain/chat/entries/MessageContext.vue';
import UserBubble from '../../../domain/chat/entries/UserBubble.vue';
import TranscriptImageStrip from '../../../domain/chat/entries/TranscriptImageStrip.vue';
import AssistantImage from './AssistantImage.vue';
const props = defineProps<{ item: ImageStripItem<EntryView>; session?: string }>();
const user = computed(() => props.item.items[0]?.entry.kind === 'user_message');
const images = computed(() =>
  props.item.items.flatMap((row) =>
    row.blocks.flatMap((block, index) => {
      if (block.type !== 'image') return [];
      const attachment = block as AttachmentContent;
      return [
        {
          block: attachment,
          seq: row.entry.seq,
          key: `${row.key}:${index}`,
          dimensions: attachment.dimensions,
          filename: attachment.filename,
        },
      ];
    }),
  ),
);
</script>

<template>
  <div class="image-strip-entry" :class="{ 'user-strip-entry': user }">
    <TranscriptImageStrip v-slot="{ image }" :user="user" :images="images" :image-key="(image) => image.key">
      <div class="entry-anchor" :data-seq="image.seq">
        <UserBubble v-if="user" :block="image.block" :seq="image.seq" />
        <MessageContext v-else kind="assistant" text="" :seq="image.seq">
          <div class="entry assistant">
            <div class="body">
              <AssistantImage :block="image.block" :session="session" :alt="image.filename ?? ''" />
            </div>
          </div>
        </MessageContext>
      </div>
    </TranscriptImageStrip>
  </div>
</template>

<style scoped>
.image-strip-entry {
  padding-bottom: 20px;
}
.user-strip-entry {
  padding-top: 4px;
}
</style>
