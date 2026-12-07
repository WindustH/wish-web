<script setup lang="ts">
import ToolImage from '../../../domain/media/ToolImage.vue';
import { blobUrl } from '../../../core/api/endpoints.ts';
defineProps<{
  session: string;
  images: { id: string; mime_type: string; path: string }[];
  heading?: string;
  model?: string;
}>();
</script>
<template>
  <section class="generated-images" :class="{ labelled: heading }">
    <header v-if="heading">
      {{ heading }}<span v-if="model"> · {{ model }}</span>
    </header>
    <ToolImage
      v-for="image in images"
      :key="image.id"
      :src="blobUrl(`${session}/${image.id}`)"
      :mime="image.mime_type"
      :path="image.path"
    />
  </section>
</template>
<style scoped>
.generated-images {
  /* Headingless results keep the host's layout for each image, including in old history. */
  display: contents;
}
.generated-images.labelled {
  display: grid;
  gap: 12px;
  min-width: 0;
}
header {
  color: var(--fg-muted);
  font-size: 12px;
  overflow-wrap: anywhere;
}
</style>
