<script setup lang="ts">
import { tr } from '../../../core/i18n/tr.ts';
import { userBubbles, type ContentBlock } from '../../../core/api/userContent.ts';
import { computed } from 'vue';
import UserBubble from './UserBubble.vue';
import ImageGrid from './ImageGrid.vue';
import TranscriptImageStrip from './TranscriptImageStrip.vue';
import { imageParts } from '../imageAlbums.ts';
// A history item's message, or message blocks shown elsewhere through `content`.
const props = defineProps<{ item?: any; content?: ContentBlock[]; seq?: number; transcript?: boolean }>();
const bubbles = computed(() => userBubbles(props.content ?? props.item?.entry?.payload?.content));
const position = computed(() => props.seq ?? props.item?.entry?.seq);
const groups = computed(() => {
  const result: { files?: any[]; images?: ContentBlock[]; strip?: ContentBlock[]; block?: any }[] = [];
  for (const part of imageParts(bubbles.value, props.transcript)) {
    if (part.type !== 'block') {
      result.push(part.type === 'album' ? { images: part.blocks } : { strip: part.blocks });
      continue;
    }
    const block = part.block;
    if (block.type === 'file') {
      const last = result.at(-1);
      if (last?.files) last.files.push(block);
      else result.push({ files: [block] });
    } else result.push({ block });
  }
  return result;
});
</script>
<template>
  <details v-if="item?.entry?.payload?.metadata?.source === 'event_delivery'" class="event-input">
    <summary>
      {{
        item.entry.payload.metadata.proactive ? tr('事件唤醒', 'Event wake-up') : tr('事件上下文', 'Event context')
      }}
      · {{ item.entry.payload.metadata.event_type }}
    </summary>
    <pre>{{ item.entry.payload.content?.[0]?.text }}</pre>
  </details>
  <div v-else class="user-message-parts">
    <template v-for="(group, index) in groups" :key="index">
      <div v-if="group.images" class="entry user">
        <ImageGrid v-slot="{ start, limit }" class="user-album" :count="group.images.length">
          <UserBubble
            v-for="(image, imageIndex) in group.images.slice(start, limit)"
            :key="start + imageIndex"
            :block="image"
            :seq="position"
          />
        </ImageGrid>
      </div>
      <TranscriptImageStrip v-else-if="group.strip" v-slot="{ image }" :images="group.strip" user>
        <UserBubble :block="image" :seq="position" :block-index="bubbles.indexOf(image)" />
      </TranscriptImageStrip>
      <div v-else-if="group.files" class="file-group">
        <UserBubble v-for="(file, fileIndex) in group.files" :key="fileIndex" :block="file" :seq="position" />
      </div>
      <UserBubble v-else :block="group.block" :seq="position" :block-index="bubbles.indexOf(group.block)" />
    </template>
  </div>
</template>
<style scoped>
.event-input {
  color: var(--fg-subtle);
  font-size: 13px;
}
.event-input summary {
  cursor: pointer;
}
.event-input pre {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.user-message-parts {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.user-album {
  width: 92%;
}
@media (max-width: 599px) {
  .user-album {
    width: 100%;
  }
}

.file-group {
  display: flex;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: 8px;
  min-width: 0;
}
.file-group :deep(.message-context) {
  width: max-content;
  min-width: min(180px, 100%);
  max-width: min(340px, 100%);
}
.file-group :deep(.entry.user .bubble) {
  width: 100%;
  max-width: 100%;
}
</style>
