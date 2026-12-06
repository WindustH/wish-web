<script setup lang="ts">
import { computed } from 'vue';
import { blobUrl } from '../../../core/api/endpoints.ts';
import BlobImage from '../../../domain/media/BlobImage.vue';

const props = defineProps<{
  block: {
    blob_id?: string;
    sha256?: string;
    data_base64?: string;
    mime_type?: string;
    dimensions?: readonly number[];
    immutable_image?: true;
  };
  session?: string;
  alt: string;
}>();
const src = computed(() => {
  const block = props.block;
  const reference = block.blob_id || (!block.data_base64 && block.sha256);
  if (reference && (reference.includes('/') || props.session))
    return blobUrl(reference.includes('/') ? reference : `${props.session}/${reference}`);
  return block.data_base64 ? `data:${block.mime_type || 'image/png'};base64,${block.data_base64}` : null;
});
</script>

<template>
  <BlobImage
    v-if="src"
    :src="src"
    :alt="alt"
    :dimensions="block.dimensions"
    :immutable="block.immutable_image"
    loading="lazy"
    decoding="async"
  />
</template>
