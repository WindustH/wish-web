<script setup lang="ts">
import { computed, defineAsyncComponent, onBeforeUnmount, ref, watch } from 'vue';
import type { AttachmentContent } from '../../../core/api/userContent.ts';
import type { LibraryBlob, BlobMetadata } from '../../../core/api/types.ts';
import { blobMetadata, blobUrl } from '../../../core/api/endpoints.ts';
import { grantUrl } from '../../../core/api/client.ts';
import { describeError } from '../../../core/i18n/errorMessages.ts';
import { fmtBytes } from '../../../core/util/fmt.ts';
import { tr } from '../../../core/i18n/tr.ts';
import { i18n } from '../../../core/i18n/index.ts';
import { attachmentPreview, previewAttachment } from '../../../ui/attachmentPreview.ts';
import { downloadApiFile } from '../../../ui/download.ts';
import { toast } from '../../../ui/toast.ts';
import Hint from '../../../ui/components/Hint.vue';
import Icon from '../../../ui/components/Icon.vue';
import { useFileMention } from '../../references/useFileMention.ts';
import { blobKind, blobIcon, linkedFileKind } from '../../media/fileKind.ts';
import { mediaPlayback } from '../../media/requests.ts';
import AudioClip from '../../media/AudioClip.vue';
import { usePageActivity } from '../../../ui/composables/usePageActivity.ts';
const LibraryThumbnail = defineAsyncComponent(() => import('../../media/LibraryThumbnail.vue'));
const VideoPlayer = defineAsyncComponent(() => import('../../media/VideoPlayer.vue'));
const props = defineProps<{ file: AttachmentContent }>();
const active = usePageActivity();
const open = useFileMention();
const metadata = ref<BlobMetadata>();
const name = computed(() => props.file.filename || metadata.value?.name || i18n.t('chat.attachment'));
const bytes = computed(() => props.file.byte_count ?? metadata.value?.byte_count);
const parts = computed(() => props.file.blob_id?.split('/') ?? []);
const url = computed(() => (props.file.blob_id ? blobUrl(props.file.blob_id) : undefined));
const fallback = computed(() => linkedFileKind(name.value));
watch(
  () => props.file.blob_id,
  async (reference, _, cleanup) => {
    metadata.value = undefined;
    if (!reference || (props.file.byte_count != null && (props.file.mime_type || fallback.value !== 'file'))) return;
    const controller = new AbortController();
    cleanup(() => controller.abort());
    try {
      const info = await blobMetadata(reference, { signal: controller.signal });
      if (!controller.signal.aborted) metadata.value = info;
    } catch {
      /* Keep the original download and filename. */
    }
  },
  { immediate: true },
);
const blob = computed<LibraryBlob>(() => {
  const mime = metadata.value?.mime_type || props.file.mime_type;
  const inferred = {
    pdf: 'application/pdf',
    audio: 'audio/mpeg',
    video: 'video/mp4',
    text: 'text/plain',
    image: 'image/*',
    elicit: 'application/vnd.wish.elicit+json',
    'side-chat': 'application/vnd.wish.side-chat+json',
    website: 'application/vnd.wish.website',
    file: 'application/octet-stream',
  };
  return {
    id: parts.value[1],
    name: name.value,
    byte_count: bytes.value ?? 0,
    modified_at: 0,
    mime_type: mime && mime !== 'application/octet-stream' ? mime : inferred[fallback.value],
  };
});
const kind = computed(() => blobKind(blob.value));
const typeLabel = computed(
  () =>
    ({
      audio: tr('音频', 'Audio'),
      video: tr('视频', 'Video'),
      pdf: 'PDF',
      image: tr('图片', 'Image'),
      text: name.value.includes('.') ? name.value.split('.').at(-1)?.toUpperCase() : tr('文本', 'Text'),
      website: tr('网页', 'Website'),
      elicit: tr('意图探索', 'Elicit'),
      'side-chat': tr('临时对话', 'Side chat'),
      file: '',
    })[kind.value],
);
async function preview(event: MouseEvent) {
  if (!url.value) return;
  if (open && kind.value !== 'file' && parts.value.length === 2) {
    try {
      await open({ kind: 'blob', owner: parts.value[0], id: parts.value[1], name: name.value });
    } catch (error) {
      toast(describeError(error).message, { tone: 'error' });
    }
  } else previewAttachment({ kind: 'file', name: name.value, url: url.value }, event);
}
const video = ref(''),
  loading = ref(false);
let request: AbortController | undefined;
function resetVideo() {
  request?.abort();
  video.value = '';
  loading.value = false;
}
watch(active, (visible) => {
  if (!visible) resetVideo();
});
onBeforeUnmount(resetVideo);
async function playVideo() {
  if (loading.value) return;
  const controller = (request = new AbortController());
  loading.value = true;
  try {
    const grant = await mediaPlayback(parts.value[0], parts.value[1], { signal: controller.signal });
    if (!controller.signal.aborted) video.value = grantUrl(grant.path);
  } catch (error) {
    if (!controller.signal.aborted) toast(describeError(error).message, { tone: 'error' });
  } finally {
    if (!controller.signal.aborted) loading.value = false;
  }
}
function start(el: HTMLMediaElement | null) {
  if (el && active.value) void el.play().catch(() => {});
}
function videoError() {
  resetVideo();
  toast(i18n.t('library.videoUnsupported'), { tone: 'warning' });
}
</script>
<template>
  <div
    class="attachment-file message-file"
    :class="{ 'media-file': kind === 'audio' || kind === 'video' }"
    :data-kind="kind"
  >
    <template v-if="file.blob_id && kind === 'video'">
      <VideoPlayer v-if="video" class="message-video" :src="video" :label="name" @ready="start" @error="videoError" />
      <button
        v-else
        class="message-video cover"
        :disabled="loading"
        :aria-label="`${tr('播放', 'Play')} ${name}`"
        @click="playVideo"
      >
        <LibraryThumbnail :session="parts[0]" :blob="blob" /><Icon v-if="loading" class="spin" name="loader-circle" />
      </button>
    </template>
    <div class="file-meta">
      <button
        class="message-file-preview"
        type="button"
        :aria-label="`${tr('预览', 'Preview')} ${name}`"
        :aria-expanded="!!file.blob_id && attachmentPreview?.anchor?.dataset.blobId === file.blob_id"
        :data-blob-id="file.blob_id"
        :disabled="!file.blob_id"
        @click="preview"
      >
        <span v-if="file.blob_id && ['pdf', 'text', 'image', 'website'].includes(kind)" class="file-thumb"
          ><LibraryThumbnail :session="parts[0]" :blob="blob"
        /></span>
        <Icon v-else :name="kind === 'audio' ? 'audio' : blobIcon(kind)" />
        <span class="attachment-file-label"
          ><span :title="name">{{ name }}</span
          ><small>{{ [typeLabel, bytes != null ? fmtBytes(bytes) : ''].filter(Boolean).join(' · ') }}</small></span
        >
      </button>
      <Hint :text="tr('下载文件', 'Download file')"
        ><a
          class="message-file-download"
          :href="url"
          :download="name"
          :aria-label="tr('下载文件', 'Download file')"
          @click.stop="url && downloadApiFile($event, url, name, bytes)"
          ><Icon name="download" /></a
      ></Hint>
    </div>
    <AudioClip v-if="file.blob_id && kind === 'audio'" :name="name" :reference="file.blob_id" />
  </div>
</template>
<style scoped>
.message-file {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  width: 100%;
  padding: 10px 12px;
  gap: 9px;
  border-radius: 13px;
  border-color: var(--line);
  white-space: normal;
}
.media-file {
  width: 320px;
  max-width: 100%;
}
.file-meta,
.message-file-preview {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}
.message-file-preview,
.cover {
  padding: 0;
  border: 0;
  background: none;
  color: inherit;
  cursor: pointer;
}
.message-file-preview {
  flex: 1;
  text-align: left;
}
.message-file-preview:disabled {
  cursor: default;
}
.message-file-preview > .icon {
  color: var(--accent);
}
.file-thumb {
  flex: none;
  width: 44px;
  height: 52px;
  overflow: hidden;
  border-radius: 6px;
}
.file-thumb :deep(.library-thumbnail) {
  height: 100%;
  border-radius: 6px;
}
.file-thumb :deep(.library-pdf-icon) {
  width: 16px;
  height: 16px;
  bottom: 3px;
  right: 3px;
}
.message-file :deep(img) {
  margin: 0;
  border-radius: 0;
}
.attachment-file-label {
  gap: 3px;
}
.message-file-download {
  display: grid;
  place-items: center;
  width: 30px;
  height: 32px;
  color: var(--fg-subtle);
}
.message-file-download:hover {
  color: var(--fg);
}
.message-video {
  width: 100%;
  aspect-ratio: 16/9;
  position: relative;
  overflow: hidden;
  border-radius: 8px;
  background: #151515;
}
.message-video.wish-player:not(:fullscreen) {
  aspect-ratio: 4/3;
}
.message-video :deep(.library-thumbnail) {
  height: 100%;
  border: none;
  border-radius: 0;
}
.cover .spin {
  position: absolute;
  top: 10px;
  right: 10px;
  color: white;
}
</style>
