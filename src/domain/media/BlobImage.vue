<script setup lang="ts">
// Blob images use bounded scene-specific WebP previews; opening details fetches
// the original independently so virtualized thumbnails can unmount safely.
import { i18n } from '../../core/i18n/index.ts';
import ImageFrame from '../../ui/components/ImageFrame.vue';
import { originalSize, previewBlob, type PixelSize } from './previewGeometry.ts';
import {
  imageDimensions,
  imagePreviewDimensions,
  rememberImageDimensions,
  rememberPreviewDimensions,
  type ImageSizeIdentity,
} from '../../ui/imageFrame.ts';
import { computed, onBeforeUnmount, onMounted, ref, useAttrs, watch } from 'vue';
import { apiFetch, needsAccessToken } from '../../core/api/client.ts';
import { getConnectionScope } from '../../core/connectionScope.ts';
import { imagePreviewUrl } from '../../core/api/endpoints.ts';
import { prefs } from '../../core/state/prefsSlice.ts';
import { acquireImageLoad } from '../../core/util/imageLoad.ts';
import { previewCache } from '../../core/util/previewCache.ts';
import { useOpenImage } from './useOpenImage.ts';

const props = withDefaults(
  defineProps<{
    src: string;
    dimensions?: readonly number[];
    immutable?: boolean;
    placeholder?: string;
    zoom?: boolean;
    previewWidth?: 384 | 768 | 1536;
  }>(),
  {
    zoom: true,
    previewWidth: 768,
  },
);
const attrs = useAttrs();
const emit = defineEmits<{ load: [event: Event] }>();
const element = ref<InstanceType<typeof ImageFrame>>();
const failed = ref(false);
const visible = ref(attrs.loading !== 'lazy');
const url = ref('');
const preview = computed(() => imagePreviewUrl(props.src, props.previewWidth, prefs.originalImages.value));
const openImage = useOpenImage();
const paintSize = ref<PixelSize>();
const originalPixels = ref<PixelSize>();
const displayedIdentity = ref<ImageSizeIdentity>();
const sizeIdentity = computed<ImageSizeIdentity>(() => ({
  immutable: props.immutable,
  previewWidth: preview.value !== props.src ? props.previewWidth : undefined,
}));
watch(
  () => [props.src, props.dimensions, props.immutable, getConnectionScope()] as const,
  ([src, declared, immutable]) => {
    if (immutable) rememberImageDimensions(src, declared, { immutable });
  },
  { immediate: true },
);
let observer: IntersectionObserver | undefined;
onMounted(() => {
  if (typeof IntersectionObserver === 'undefined') {
    visible.value = true;
    return;
  }
  observer = new IntersectionObserver(
    (entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        visible.value = true;
        observer?.disconnect();
      }
    },
    { rootMargin: '200px' },
  );
  if (element.value) observer.observe(element.value.$el);
});
function onOpen() {
  if (!props.zoom) return;
  const dimensions =
    props.dimensions ?? originalPixels.value ?? imageDimensions(props.src, undefined, sizeIdentity.value);
  if (props.immutable) {
    rememberImageDimensions(props.src, dimensions, sizeIdentity.value);
    // The file-mention route may not have catalog linked/immutable metadata yet.
    rememberImageDimensions(props.src, dimensions);
  }
  void openImage(props.src, String(attrs.alt ?? ''), undefined, dimensions);
}
watch(
  [preview, visible, getConnectionScope],
  async ([src, shown], _, onCleanup) => {
    const controller = new AbortController();
    let objectUrl = '';
    onCleanup(() => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    });
    paintSize.value = originalPixels.value = undefined;
    displayedIdentity.value = undefined;
    url.value = '';
    failed.value = false;
    if (!shown) return;
    if (src === props.src && !needsAccessToken(src)) {
      url.value = src;
      return;
    }
    // Keep only bounded preview images, never original uploads. Paint first, then
    // let HTTP validation detect edits to mutable local links without a blank frame.
    const key = src !== props.src ? `image:${src}` : undefined;
    const cached = key ? previewCache.entry(key) : undefined;
    const identity = sizeIdentity.value;
    if (cached?.value) {
      displayedIdentity.value = { ...identity, version: cached.version };
      url.value = objectUrl = URL.createObjectURL(cached.value);
    }
    let release: (() => void) | undefined;
    try {
      release = await acquireImageLoad(controller.signal);
      const response = await apiFetch(src, { signal: controller.signal });
      controller.signal.throwIfAborted();
      if (!response.ok) {
        if ([403, 404, 410].includes(response.status)) {
          if (key) previewCache.set(key, null);
          url.value = '';
        }
        failed.value = !url.value;
        return;
      }
      const version = response.headers.get('etag') ?? undefined;
      const measured = { ...identity, version };
      const original = originalSize(response.headers) ?? imageDimensions(props.src, undefined, measured);
      paintSize.value = original ?? imagePreviewDimensions(props.src, measured);
      if (original && !controller.signal.aborted) {
        rememberImageDimensions(props.src, original, measured);
        paintSize.value = originalPixels.value = original;
      }
      if (cached?.value && version && cached.version === version) {
        await response.body?.cancel();
        return;
      }
      const bytes =
        key && !original
          ? await previewBlob(response, (size) => {
              if (!controller.signal.aborted) {
                paintSize.value = size;
                rememberPreviewDimensions(props.src, size, measured);
              }
            })
          : await response.blob();
      if (!controller.signal.aborted) {
        if (key) previewCache.set(key, bytes, version);
        if (objectUrl) URL.revokeObjectURL(objectUrl);
        displayedIdentity.value = measured;
        url.value = objectUrl = URL.createObjectURL(bytes);
      }
    } catch {
      if (!controller.signal.aborted) failed.value = !url.value;
    } finally {
      release?.();
    }
  },
  { immediate: true },
);
onBeforeUnmount(() => {
  observer?.disconnect();
});
</script>

<template>
  <ImageFrame
    ref="element"
    :source="src"
    :paint-dimensions="paintSize"
    :resized-preview="preview !== src"
    :size-identity="sizeIdentity"
    :measured-identity="displayedIdentity"
    :url="url"
    :dimensions="dimensions"
    :placeholder="placeholder"
    :deferred="!visible"
    :failed="failed"
    :alt="String(attrs.alt ?? '')"
    :aria-label="zoom ? String(attrs.alt || i18n.t('chat.image')) : undefined"
    :class="{ zoomable: zoom }"
    :tabindex="zoom ? 0 : undefined"
    :role="zoom ? 'button' : undefined"
    @click="onOpen"
    @load="emit('load', $event)"
    @keydown.enter.prevent="onOpen"
    @keydown.space.prevent="onOpen"
  />
</template>
