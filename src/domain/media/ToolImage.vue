<script setup lang="ts">
import { useOpenImage } from './useOpenImage.ts';
import ImageFrame from '../../ui/components/ImageFrame.vue';
import { originalSize, previewBlob, type PixelSize } from './previewGeometry.ts';
import { ref, watch, onMounted, onBeforeUnmount } from 'vue';
import { imagePreviewUrl } from '../../core/api/endpoints.ts';
import { prefs } from '../../core/state/prefsSlice.ts';
import { cfg } from '../../core/config.ts';
import { acquireImageLoad } from '../../core/util/imageLoad.ts';
import { apiFetch, needsAccessToken } from '../../core/api/client.ts';
import { rememberImageDimensions } from '../../ui/imageFrame.ts';
import { tr } from '../../core/i18n/tr.ts';
const props = defineProps<{ src: string; mime: string; path: string }>();
const url = ref(''),
  error = ref(false),
  size = ref('');
const openImage = useOpenImage();
const surface = ref<HTMLElement>();
const visible = ref(false);
const paintSize = ref<PixelSize>();
let observer: IntersectionObserver | undefined;
let releaseImage = () => {};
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
  if (surface.value) observer.observe(surface.value);
});
onBeforeUnmount(() => observer?.disconnect());
function failed() {
  error.value = true;
  releaseImage();
}
const preview = () => imagePreviewUrl(props.src, 768, prefs.originalImages.value);
watch(
  () => [preview(), visible.value] as const,
  async ([src, ready], _, onCleanup) => {
    const controller = new AbortController();
    let objectUrl = '';
    let timeout: ReturnType<typeof setTimeout> | undefined;
    let timedOut = false;
    let active = true;
    const release = () => {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      objectUrl = '';
    };
    releaseImage = release;
    onCleanup(() => {
      active = false;
      clearTimeout(timeout);
      controller.abort();
      release();
    });
    paintSize.value = undefined;
    url.value = '';
    error.value = false;
    size.value = '';
    if (!ready) return;
    if (src === props.src && !needsAccessToken(src)) {
      url.value = src;
      return;
    }
    let releasePermit: (() => void) | undefined;
    try {
      releasePermit = await acquireImageLoad(controller.signal);
      controller.signal.throwIfAborted();
      timeout = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, cfg.api.requestTimeoutMs);
      const response = await apiFetch(src, { signal: controller.signal });
      if (!response.ok) throw new Error(String(response.status));
      const original = originalSize(response.headers);
      if (original && !controller.signal.aborted) {
        rememberImageDimensions(props.src, original);
        paintSize.value = original;
      }
      const bytes =
        src !== props.src && !original
          ? await previewBlob(response, (size) => {
              if (!controller.signal.aborted) paintSize.value = size;
            })
          : await response.blob();
      if (controller.signal.aborted) return;
      objectUrl = URL.createObjectURL(
        bytes.type || !props.mime || props.mime.includes('*') ? bytes : bytes.slice(0, bytes.size, props.mime),
      );
      url.value = objectUrl;
    } catch {
      if (active && (timedOut || !controller.signal.aborted)) error.value = true;
    } finally {
      clearTimeout(timeout);
      releasePermit?.();
    }
  },
  { immediate: true },
);
function loaded(event: Event) {
  const img = event.target as HTMLImageElement;
  size.value = `${img.naturalWidth} × ${img.naturalHeight}`;
}
</script>
<template>
  <figure ref="surface" class="tool-image">
    <button
      :disabled="!url || error"
      class="image-surface"
      type="button"
      :aria-label="tr('在侧栏查看图片', 'View image in sidebar')"
      @click="openImage(src, path)"
    >
      <ImageFrame
        :source="src"
        :paint-dimensions="paintSize"
        :resized-preview="preview() !== src"
        :deferred="!visible"
        :url="url"
        :alt="path"
        :failed="error"
        @load="loaded"
        @error="failed"
      />
    </button>
    <figcaption>
      <span>{{ path }}</span
      ><span>{{ size }}</span>
    </figcaption>
  </figure>
</template>
<style scoped>
.tool-image {
  margin: 0;
  border: 1px solid var(--line);
  border-radius: 8px;
  overflow: hidden;
  min-width: 0;
}
.image-surface {
  display: block;
  width: 100%;
  max-height: 65dvh;
  overflow: auto;
  padding: 12px;
  border: 0;
  background: var(--bg-inset);
  cursor: zoom-in;
  text-align: center;
}
.image-surface .image-frame {
  --image-height-limit: 60dvh;
  margin: auto;
}
figcaption {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 12px;
  font-size: 12px;
  color: var(--fg-subtle);
}
figcaption span:first-child {
  overflow-wrap: anywhere;
  min-width: 0;
}
figcaption span:last-child {
  white-space: nowrap;
}
p {
  padding: 12px;
  font-size: 13px;
}
</style>
