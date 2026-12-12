<script setup lang="ts">
import { inject } from 'vue';
import type { ContentBlock } from '../../../core/api/userContent.ts';
import { replyContextKey } from '../../references/context.ts';
import ReplyText from '../ReplyText.vue';
import MessageContext from './MessageContext.vue';
import MessageFile from './MessageFile.vue';
import Icon from '../../../ui/components/Icon.vue';
import BlobImage from '../../../domain/media/BlobImage.vue';
import { blobUrl } from '../../../core/api/endpoints.ts';
import { onScopeDispose, ref, watch } from 'vue';
const props = defineProps<{ block: ContentBlock; seq?: number; blockIndex?: number }>();
const replies = inject(replyContextKey, undefined);
const localImage = ref('');
const localDimensions = ref<readonly number[]>();
function releaseLocalImage() {
  if (localImage.value) URL.revokeObjectURL(localImage.value);
  localImage.value = '';
}
watch(
  () => (props.block.type === 'image' ? props.block.localPreview : undefined),
  (blob) => {
    if (!blob) return;
    releaseLocalImage();
    localDimensions.value = undefined;
    localImage.value = URL.createObjectURL(blob);
  },
  { immediate: true },
);
onScopeDispose(releaseLocalImage);
function imageLoaded(event: Event) {
  if (props.block.type === 'image' && props.block.localPreview) {
    const image = event.target as HTMLImageElement;
    localDimensions.value = [image.naturalWidth, image.naturalHeight];
  } else releaseLocalImage();
}
const copyText = () =>
  props.block.type === 'text'
    ? props.block.text
    : props.block.type === 'image'
      ? `[Image sha256:${props.block.image_id || props.block.blob_id?.split('/').at(-1) || ''}]`
      : props.block.type === 'file'
        ? props.block.filename || ''
        : props.block.type === 'reply'
          ? props.block.reference.text
          : '';
const imageSrc = () =>
  props.block.type !== 'image'
    ? ''
    : props.block.localPreview
      ? localImage.value
      : props.block.blob_id
        ? blobUrl(props.block.blob_id)
        : `data:${props.block.mime_type};base64,${props.block.data_base64}`;
</script>
<template>
  <MessageContext
    :text="copyText()"
    :seq="seq"
    :image="block.type === 'image' ? { src: imageSrc(), filename: block.filename ?? undefined } : undefined"
    kind="user"
  >
    <div class="entry user">
      <div
        data-selectable-text
        class="bubble"
        :class="{ 'image-bubble': block.type === 'image', 'attachment-bubble': block.type !== 'text' }"
      >
        <ReplyText v-if="block.type === 'text'" :seq="seq" :block="blockIndex ?? 0" :text="block.text" plain
          ><div data-reply-plain>{{ block.text }}</div></ReplyText
        >
        <button
          v-else-if="block.type === 'reply'"
          class="btn ghost reply-message-chip"
          @click="replies?.locate(block.reference)"
        >
          <Icon name="quote" /><span>{{ block.reference.label }}</span>
        </button>
        <figure v-else-if="block.type === 'image'" class="message-image">
          <BlobImage
            :src="imageSrc()"
            :placeholder="block.localPreview ? undefined : localImage"
            :dimensions="localDimensions ?? block.dimensions"
            :immutable="block.immutable_image"
            :alt="block.filename || block.placeholder || ''"
            loading="lazy"
            @load="imageLoaded"
          />
          <figcaption v-if="block.filename" :title="block.filename">{{ block.filename }}</figcaption>
        </figure>
        <MessageFile v-else-if="block.type === 'file'" :key="block.blob_id" :file="block" />
      </div>
    </div>
  </MessageContext>
</template>
<style scoped>
.image-bubble .message-image {
  margin: 0;
}
.reply-message-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: 100%;
  padding: 5px 10px;
  border: 1px solid color-mix(in srgb, var(--accent) 40%, var(--line));
  border-left: 3px solid var(--accent);
  border-radius: 8px;
  background: color-mix(in srgb, var(--accent) 8%, var(--bg-raised));
  color: var(--fg);
  font-size: 12.5px;
  line-height: 1.45;
  text-align: left;
}
.reply-message-chip > .icon {
  flex: none;
  color: var(--accent);
}
.reply-message-chip > span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
@media (hover: hover) {
  .reply-message-chip:hover {
    background: color-mix(in srgb, var(--accent) 14%, var(--bg-raised));
    border-color: color-mix(in srgb, var(--accent) 55%, var(--line));
  }
}
.image-bubble img {
  max-height: 420px;
  object-fit: contain;
}
</style>
