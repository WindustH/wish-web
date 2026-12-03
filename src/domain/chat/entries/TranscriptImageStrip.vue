<script setup lang="ts" generic="T extends TranscriptImage | { type: string }">
import {
  STRIP_ASSISTANT_PADDING,
  STRIP_CAPTION_HEIGHT,
  STRIP_GAP,
  transcriptImageSize,
  type TranscriptImage,
} from '../transcriptImages.ts';
const props = defineProps<{
  images: readonly T[];
  user?: boolean;
  imageKey?: (image: T, index: number) => string | number;
}>();
function style(image: T) {
  const { width, ratio } = transcriptImageSize(image as TranscriptImage, props.images.length);
  return { width: `${width}px`, '--strip-ratio': ratio };
}
const spacing = {
  gap: `${STRIP_GAP}px`,
  '--strip-pad': `${STRIP_ASSISTANT_PADDING / 2}px`,
  '--strip-caption': `${STRIP_CAPTION_HEIGHT}px`,
};
</script>

<template>
  <div class="transcript-image-strip" :class="{ 'user-strip': user }" :style="spacing">
    <div
      v-for="(image, index) in images"
      :key="imageKey?.(image, index) ?? index"
      class="transcript-image-cell"
      :style="style(image)"
    >
      <slot :image="image" :index="index" />
    </div>
  </div>
</template>

<style scoped>
.transcript-image-strip {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  padding-block: var(--strip-pad);
}
.user-strip {
  width: 92%;
  margin-inline-start: auto;
  padding: 0;
  justify-content: flex-end;
}
@media (max-width: 599px) {
  .user-strip {
    width: 100%;
  }
}
.transcript-image-cell {
  flex: 0 0 auto;
  max-width: 100%;
  min-width: 0;
}
.transcript-image-cell :deep(.entry.user),
.transcript-image-cell :deep(.entry.assistant) {
  padding: 0;
}
.transcript-image-cell :deep(.entry.user .bubble.image-bubble) {
  width: 100%;
  max-width: 100%;
}
.transcript-image-cell :deep(.image-frame) {
  width: 100%;
  max-width: 100%;
  margin: 0;
  aspect-ratio: var(--strip-ratio);
}
.transcript-image-cell :deep(figcaption) {
  height: var(--strip-caption);
  line-height: var(--strip-caption);
  margin: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
</style>
