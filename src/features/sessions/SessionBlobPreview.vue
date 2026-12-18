<script setup lang="ts">
import { useWorkspaceState } from '../../ui/composables/useWorkspaceState.ts';
import { mediaPlayback } from '../../domain/media/requests.ts';
import { imageDimensions, type ImageSizeIdentity } from '../../ui/imageFrame.ts';
import LoadingState from '../../ui/components/LoadingState.vue';
import { computed, defineAsyncComponent, onBeforeUnmount, ref, shallowRef, watch } from 'vue';
import type { BlobMetadata, LibraryBlob } from '../../core/api/types.ts';
import { elicitMime, elicitPathId } from '../../domain/media/fileKind.ts';
import { blobMetadata, blobUrl, sessionBlobs } from '../../core/api/endpoints.ts';
import WebsitePreview from '../../domain/media/WebsitePreview.vue';
import { previewSubdomainBase } from '../../domain/media/previewOrigin.ts';
import AskContext from '../../domain/chat/AskContext.vue';
import { readSideChat, sideChatLimit, sideChatMime, type Exchange } from '../../domain/chat/sideChatDocument.ts';
import { apiFetch, grantUrl } from '../../core/api/client.ts';
import { i18n } from '../../core/i18n/index.ts';
import { tr } from '../../core/i18n/tr.ts';
import { describeError } from '../../core/i18n/errorMessages.ts';
import Icon from '../../ui/components/Icon.vue';
import { usePageActivity } from '../../ui/composables/usePageActivity.ts';
import { useDocumentVisible } from '../../ui/composables/useDocumentVisible.ts';
import VideoPlayer from '../../domain/media/VideoPlayer.vue';
import ImagePreview from '../../domain/media/ImagePreview.vue';
import { SourcePages, sourcePageBytes } from '../../domain/media/sourcePages.ts';
import SourcePreview from '../../domain/media/SourcePreview.vue';
import { sourcePreviewKind } from '../../ui/codeLanguage.ts';
import { blobKind } from './libraryFiles.ts';
import type { BlobLocation } from '../../core/blobMentions.ts';

const focusReference = ref<import('../../core/replyReferences.ts').ReplyReference>();
const fileLocation = ref<BlobLocation>();
const lineAnchor = computed(() => {
  const line = fileLocation.value?.line;
  return line === undefined ? undefined : { line };
});
let pendingTime: number | undefined;
function seekMention() {
  const media = player.value;
  if (pendingTime === undefined || !media || media.readyState < 1 || !Number.isFinite(media.duration)) return;
  media.currentTime = Math.max(0, Math.min(pendingTime, media.duration));
  pendingTime = undefined;
}
const ElicitPane = defineAsyncComponent(() => import('./elicit/ElicitPane.vue'));
const elicitId = ref<string>();
const elicitPane = ref<InstanceType<typeof ElicitPane>>();
const PdfPreview = defineAsyncComponent(() => import('../../domain/media/PdfPreview.vue'));
const props = defineProps<{
  session: string;
  blob: LibraryBlob & { version?: string };
  name: string;
  toolbar?: HTMLElement;
  elicitEnabled?: boolean;
}>();
const emit = defineEmits<{ metadata: [metadata: BlobMetadata]; documentTitle: [title: string] }>();
const saved = useWorkspaceState(
  'file',
  () => `${props.session}/${props.blob.id}`,
  { time: 0, scroll: 0, previewScroll: 0 },
  { throttleMs: () => (['video', 'audio'].includes(blobKind(props.blob)) ? 5000 : undefined) },
);
function restorePlayback() {
  if (kind.value === 'video') checkVideo();
  if (player.value && Number.isFinite(player.value.duration))
    player.value.currentTime = Math.max(0, Math.min(saved.value.time, player.value.duration));
  seekMention();
}
function rememberPlayback() {
  if (player.value && !player.value.seeking && player.value.readyState > 0) saved.value.time = player.value.currentTime;
}
function savePlayback() {
  rememberPlayback();
  saved.flush();
}
window.addEventListener('pagehide', savePlayback);
const metadata = shallowRef<BlobMetadata>();
const sourceMode = ref<string>();
let modeBeforeLine: string | undefined;
const sourcePreview = ref<InstanceType<typeof SourcePreview>>();
const recorded = shallowRef<Exchange[]>();
const kind = computed(() => {
  if (elicitId.value) return 'elicit';
  const mime = metadata.value?.mime_type ?? props.blob.mime_type;
  if (mime === sideChatMime) return 'side-chat';
  if (mime === 'application/vnd.wish.website') return 'website';
  if (sourcePreviewKind(props.blob.name || props.name, mime)) return 'text';
  const fallback = blobKind({ ...props.blob, ...metadata.value });
  return fallback === 'elicit' ? 'text' : fallback;
});
const imageIdentity = computed(() => blobUrl(`${props.session}/${props.blob.id}`));
const imageSizeIdentity = computed<ImageSizeIdentity | undefined>(() => {
  if (props.blob.linked === false) return { immutable: true };
  const version = metadata.value?.version ?? (revision.value === 0 ? props.blob.version : undefined);
  return version ? { version } : undefined;
});
// Only a confirmed version may restore a linked file's previously measured geometry.
// A native img cannot read its own ETag, so linked reads never write back a size
// under the metadata probe's version: the source can change between the two.
const imageSize = computed(() => (props.blob.linked === true ? undefined : imageDimensions(imageIdentity.value)));
const player = ref<HTMLMediaElement | null>(null);
onBeforeUnmount(() => {
  player.value?.pause();
  savePlayback();
  window.removeEventListener('pagehide', savePlayback);
});
const active = usePageActivity();
const visible = useDocumentVisible();
watch(active, (value) => {
  if (!value) player.value?.pause();
});
const source = ref(''),
  text = ref(''),
  error = ref('');
const loading = ref(false),
  pages = shallowRef<SourcePages>(),
  revision = ref(0);
let loadController: AbortController | undefined;
let checking = false;
function refresh() {
  if (loading.value) return;
  sourcePreview.value?.rememberScroll();
  savePlayback();
  focusReference.value = undefined;
  if (!lineAnchor.value) fileLocation.value = undefined;
  pendingTime = undefined;
  // Lock immediately, including repeated clicks before the watcher runs.
  loading.value = true;
  revision.value++;
}
defineExpose({
  refresh,
  showJson: () => elicitPane.value?.showJson(),
  jsonAction: computed(() =>
    elicitId.value
      ? {
          key: 'raw-json',
          label: tr('查看原始 JSON', 'View raw JSON'),
          icon: 'json',
          disabled: !elicitPane.value?.canShowJson,
        }
      : undefined,
  ),
  isElicit: computed(() => !!elicitId.value),
  loading,
  canCopy: computed(() => kind.value === 'text'),
  copy: async () => (await sourcePreview.value?.copyAll()) ?? false,
  canWrap: computed(() => kind.value === 'text' && !!sourcePreview.value?.showingSource),
  locate: (reference: import('../../core/replyReferences.ts').ReplyReference) => {
    fileLocation.value = undefined;
    focusReference.value = { ...reference };
  },
  locateFile: (location: BlobLocation, view?: 'image') => {
    if (location.line !== undefined) {
      if (!lineAnchor.value) modeBeforeLine = sourceMode.value;
      sourceMode.value = 'source';
    } else if (lineAnchor.value) sourceMode.value = modeBeforeLine;
    if (
      location.line === undefined &&
      view === 'image' &&
      sourcePreviewKind(props.blob.name || props.name, props.blob.mime_type) === 'svg'
    )
      sourceMode.value = 'preview';
    focusReference.value = undefined;
    fileLocation.value = { ...location };
    pendingTime = location.time;
    seekMention();
  },
});
watch(
  [() => props.session, () => props.blob.id, revision, () => props.elicitEnabled],
  async ([owner, id], previous, onCleanup) => {
    if (owner !== previous?.[0] || id !== previous?.[1]) sourceMode.value = undefined;
    const controller = new AbortController();
    loadController = controller;
    checking = false;
    metadata.value = undefined;
    recorded.value = undefined;
    elicitId.value = undefined;
    onCleanup(() => controller.abort());
    source.value = '';
    text.value = '';
    error.value = '';
    pages.value = undefined;
    loading.value = true;
    try {
      const info = await blobMetadata(`${props.session}/${props.blob.id}`, { signal: controller.signal });
      if (controller.signal.aborted) return;
      // A chat mention initially has only a blob hash. Never trust a UUID from
      // arbitrary JSON to select an editable document. Older servers lack the
      // metadata field, so match the exact owned link in their file catalogue.
      let documentId = info.elicit_id;
      if (
        !documentId &&
        props.elicitEnabled &&
        (info.name?.endsWith('.elicit.json') || info.mime_type === elicitMime || blobKind(props.blob) === 'elicit')
      ) {
        const ownedId = (path?: string | null) => {
          const parts = path?.split(/[\\/]/);
          return parts?.at(-2) === owner && parts.at(-3) === 'blobs' ? elicitPathId(path) : undefined;
        };
        documentId = ownedId(props.blob.local_path);
        let start: number | null = 0;
        while (!documentId && start !== null) {
          const page: import('../../core/api/types.ts').BlobPage = await sessionBlobs(owner, start, {
            signal: controller.signal,
            query: { include_hidden: true, limit: 200 },
          });
          if (controller.signal.aborted) return;
          const file = page.items.find((f) => f.id === id);
          if (file) {
            if (file.linked) documentId = ownedId(file.local_path);
            break;
          }
          if (page.next === null || page.next <= start) break;
          start = page.next;
        }
      }
      if (documentId && props.elicitEnabled) {
        elicitId.value = documentId;
        metadata.value = { ...info, mime_type: elicitMime, elicit_id: documentId };
        emit('metadata', metadata.value);
        return;
      }
      metadata.value = info;
      emit('metadata', info);
      if (kind.value === 'side-chat') {
        if (!info.byte_count || info.byte_count > sideChatLimit)
          throw new Error(tr('临时对话大小无效', 'Invalid side chat size'));
        const response = await apiFetch(blobUrl(`${owner}/${id}`), {
          signal: controller.signal,
          headers: { Range: `bytes=0-${info.byte_count - 1}` },
        });
        if (!response.ok || Number(response.headers.get('Content-Length')) > sideChatLimit)
          throw new Error(tr('无法打开临时对话', 'Could not open side chat'));
        const content = await response.text();
        if (!controller.signal.aborted) recorded.value = readSideChat(content);
      } else if (kind.value === 'text') {
        if (metadata.value.byte_count === 0) return;
        const url = blobUrl(`${props.session}/${props.blob.id}`);
        const document = new SourcePages(url, info.byte_count, info.version, controller.signal);
        const isHtml = sourcePreviewKind(props.blob.name || props.name, info.mime_type) === 'html';
        if (
          isHtml &&
          ((previewSubdomainBase() !== null && sourceMode.value !== 'source') || info.byte_count > sourcePageBytes)
        ) {
          pages.value = document;
          return;
        }
        await document.next();
        if (controller.signal.aborted) return;
        if (info.byte_count <= sourcePageBytes && document.blocks.length <= 6) text.value = document.cache.get(0) ?? '';
        else pages.value = document;
      } else if (kind.value !== 'website' && kind.value !== 'file' && kind.value !== 'pdf') {
        const grant = await mediaPlayback(props.session, props.blob.id, { signal: controller.signal }, info.version);
        if (!controller.signal.aborted) source.value = grantUrl(grant.path);
      }
    } catch (cause) {
      if (!controller.signal.aborted) void handleLoadFailure(cause);
    } finally {
      if (!controller.signal.aborted) loading.value = false;
    }
  },
  { immediate: true },
);
// Only the open, visible preview checks for changes. Unchanged files never
// download again; serialized probes and the load identity reject stale results.
watch(
  [() => props.session, () => props.blob.id, active, visible, () => props.blob.linked],
  ([owner, id, open, shown, linked], _, cleanup) => {
    if (!open || !shown || !linked) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    cleanup(() => {
      clearTimeout(timer);
      controller.abort();
    });
    async function check() {
      try {
        if (loading.value || checking || elicitId.value) return;
        const load = loadController;
        const latest = await blobMetadata(`${owner}/${id}`, { signal: controller.signal });
        if (controller.signal.aborted || load !== loadController || loading.value) return;
        if (!metadata.value || latest.version !== metadata.value.version) refresh();
      } catch {
        // A temporary disconnect or a file being replaced must not remove the
        // preview the reader already has. The next probe can detect recovery.
      } finally {
        if (!controller.signal.aborted && !elicitId.value) timer = setTimeout(check, 5000);
      }
    }
    void check();
  },
  { immediate: true },
);
function checkVideo() {
  const video = player.value;
  if (video instanceof HTMLVideoElement && video.readyState >= 1 && (!video.videoWidth || !video.videoHeight)) {
    video.pause();
    void handleLoadFailure(i18n.t('library.videoUnsupported'));
  }
}
async function handleLoadFailure(cause?: unknown) {
  const controller = loadController;
  if (!controller || controller.signal.aborted || checking) return;
  checking = true;
  const code = player.value?.error?.code;
  let message = cause
    ? describeError(cause).message
    : i18n.t(
        kind.value === 'video' && (code === 3 || code === 4) ? 'library.videoUnsupported' : 'library.previewFailed',
      );
  if (!metadata.value) {
    checking = false;
    error.value = message;
    return;
  }
  try {
    const latest = await blobMetadata(`${props.session}/${props.blob.id}`, { signal: controller.signal });
    if (controller.signal.aborted) return;
    // Recover immediately after a load error if the version changed; an
    // unchanged corrupt or unsupported file must not cause a retry loop.
    if (metadata.value?.version && latest.version !== metadata.value.version) {
      refresh();
      return;
    }
  } catch (error) {
    message = describeError(error).message;
  } finally {
    if (loadController === controller) checking = false;
  }
  if (!controller.signal.aborted) error.value = message;
}
</script>

<template>
  <div class="blob-preview" :class="`blob-preview-${kind}`" :aria-label="name" :aria-busy="loading">
    <ImagePreview
      v-if="kind === 'image' && !error && (loading || !lineAnchor)"
      :src="source"
      :source-key="blob.linked === true && !imageSizeIdentity ? '' : imageIdentity"
      :size-identity="imageSizeIdentity"
      :remember-size="blob.linked === false"
      :dimensions="imageSize"
      :alt="name"
      :state-key="`${session}/${blob.id}`"
      :reference="{ session, blob: blob.id }"
      :focus="focusReference"
      :toolbar="toolbar"
      @error="handleLoadFailure"
    />
    <LoadingState v-else-if="loading" :label="i18n.t('common.loading')" />
    <div v-else-if="error" class="library-state" role="alert">
      <p>{{ error }}</p>
      <button class="btn sm" @click="refresh">{{ i18n.t('common.retry') }}</button>
    </div>
    <template v-else>
      <ElicitPane
        v-if="elicitId"
        :key="elicitId"
        :session="session"
        ref="elicitPane"
        :blob-id="blob.id"
        :file-id="elicitId"
        @document-title="emit('documentTitle', $event)"
        :active="active"
        :enabled="elicitEnabled"
      />
      <div v-else-if="lineAnchor && kind !== 'text'" class="library-state" role="status">
        <p>{{ tr('只有文本文件支持行定位。', 'Line links are only supported for text files.') }}</p>
      </div>
      <AskContext
        v-else-if="kind === 'side-chat' && recorded"
        :key="blob.id"
        :session-id="session"
        :recorded="recorded"
      />
      <WebsitePreview
        v-else-if="kind === 'website'"
        :key="revision"
        :session="session"
        :blob="blob.id"
        :name="name"
        :toolbar="toolbar"
      />
      <VideoPlayer
        v-else-if="kind === 'video' && source"
        @ready="player = $event"
        :label="name"
        :key="source"
        :src="source"
        :reference="{ session, blob: blob.id }"
        :focus="focusReference"
        @loadedmetadata="restorePlayback"
        @loadeddata="checkVideo"
        @playing="checkVideo"
        @timeupdate="rememberPlayback"
        @pause="savePlayback"
        @seeked="savePlayback"
        @error="handleLoadFailure"
      />
      <div v-else-if="kind === 'audio' && source" class="audio-preview">
        <VideoPlayer
          audio
          :key="source"
          :src="source"
          :label="name"
          @ready="player = $event"
          @loadedmetadata="restorePlayback"
          @timeupdate="rememberPlayback"
          @pause="savePlayback"
          @seeked="savePlayback"
          @error="handleLoadFailure"
        />
      </div>
      <PdfPreview
        v-else-if="kind === 'pdf'"
        :session="session"
        :blob="blob.id"
        :name="name"
        :focus="focusReference"
        :location="fileLocation"
        :toolbar="toolbar"
        @error="handleLoadFailure"
      />
      <SourcePreview
        v-else-if="kind === 'text'"
        ref="sourcePreview"
        v-model:mode="sourceMode"
        :text="text"
        :name="blob.name || name"
        :mime="metadata?.mime_type ?? blob.mime_type"
        :session="session"
        :blob="blob.id"
        :version="metadata?.version"
        :scroll="saved.scroll"
        :preview-scroll="saved.previewScroll"
        :pages="pages"
        :line-anchor="lineAnchor"
        @error="handleLoadFailure"
        :focus="focusReference"
        :toolbar="toolbar"
        hosted-html
        :revision="revision"
        @scroll="saved.scroll = $event"
        @preview-scroll="saved.previewScroll = $event"
      />
      <div v-else class="library-state">
        <Icon name="paperclip" :size="40" />
        <p>{{ i18n.t('library.noPreview') }}</p>
      </div>
    </template>
  </div>
</template>

<style scoped>
.blob-preview {
  flex: 1;
  display: flex;
  min-height: 0;
  min-width: 0;
  overflow: auto;
  padding: 0;
}
.blob-preview-elicit,
.blob-preview-side-chat,
.blob-preview-pdf,
.blob-preview-website,
.blob-preview-text,
.blob-preview-image,
.blob-preview-video {
  overflow: hidden;
  padding: 0;
}
.blob-preview-image,
.blob-preview-video {
  align-items: center;
  justify-content: center;
}
.blob-preview-video :deep(.wish-video) {
  height: 100%;
  border: 0;
  border-radius: 0;
}
.blob-preview > img,
.blob-preview > video {
  display: block;
  max-width: 100%;
  max-height: 100%;
  object-fit: contain;
}
.audio-preview {
  width: 100%;
  margin: auto;
  padding: 16px;
  display: flex;
  justify-content: center;
  min-width: 0;
}
.library-state {
  margin: auto;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  padding: 24px;
  text-align: center;
  color: var(--fg-muted);
}
.library-state p {
  margin: 0;
}

@media (max-width: 899px) {
  .blob-preview-video {
    padding: 0 10px;
  }
  .blob-preview-video :deep(.wish-video) {
    height: auto;
    border: 1px solid var(--line);
    border-radius: 12px;
  }
}
</style>
