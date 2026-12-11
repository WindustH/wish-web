<script setup lang="ts">
import { tr } from '../../core/i18n/tr.ts';
import { getConnectionScope } from '../../core/connectionScope.ts';
import ImageLoadingTile from './ImageLoadingTile.vue';
import RegionSelection from './RegionSelection.vue';
import type { ReplyReference } from '../../core/replyReferences.ts';
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import { i18n } from '../../core/i18n/index.ts';
import { usePageActivity } from '../../ui/composables/usePageActivity.ts';
import { usePreviewToolbar } from './usePreviewToolbar.ts';
import { useWorkspaceState } from '../../ui/composables/useWorkspaceState.ts';
import { zoomAt } from './imageTransform.ts';
import { usePinchZoom } from '../../ui/composables/usePinchZoom.ts';
import { useMiddleButtonGuard } from '../../ui/composables/useMiddleButtonGuard.ts';
import Icon from '../../ui/components/Icon.vue';
import { imageDimensions, rememberImage, type ImageSizeIdentity } from '../../ui/imageFrame.ts';

const props = defineProps<{
  src: string;
  sourceKey?: string;
  sizeIdentity?: ImageSizeIdentity;
  rememberSize?: boolean;
  dimensions?: readonly number[];
  alt: string;
  stateKey?: string;
  reference?: { session: string; blob: string };
  focus?: ReplyReference;
  toolbar?: HTMLElement;
}>();
const localToolbar = usePreviewToolbar(() => props.toolbar);
const initial = { zoom: 1, x: 0, y: 0 };
const workspace = useWorkspaceState('image', () => props.stateKey ?? '', initial);
const localState = shallowRef(initial);
const saved = () => (props.stateKey ? workspace : localState);
const emit = defineEmits<{ error: [] }>();
const surface = ref<HTMLElement>(),
  picture = ref<HTMLImageElement>();
useMiddleButtonGuard(surface);
const active = usePageActivity();
const zoom = ref(1),
  x = ref(0),
  y = ref(0);
const viewport = shallowRef({ width: 0, height: 0 });
const intrinsic = shallowRef<readonly [number, number]>();
const imageState = ref<'pending' | 'ready' | 'failed'>('pending');
let requestScope = getConnectionScope();
watch(
  () => props.src,
  () => {
    requestScope = getConnectionScope();
    imageState.value = 'pending';
    intrinsic.value = undefined;
  },
  { flush: 'sync' },
);
const dimensions = computed(
  () => intrinsic.value ?? imageDimensions(props.sourceKey ?? props.src, props.dimensions, props.sizeIdentity),
);
const needsIntrinsicSize = computed(
  () =>
    imageState.value === 'pending' &&
    (!dimensions.value || (!intrinsic.value && !!props.sizeIdentity?.version && !props.sizeIdentity.immutable)),
);
const fitted = computed(() => {
  const size = dimensions.value;
  if (!size) return;
  const { width, height } = viewport.value;
  const scale = Math.min(1, width / size[0], height / size[1]);
  if (scale > 0) return { width: size[0] * scale, height: size[1] * scale };
});
const frameStyle = computed(() => {
  const frame = fitted.value;
  return frame && { width: `${frame.width}px`, height: `${frame.height}px` };
});
const style = computed(() => ({ transform: `translate(${x.value}px, ${y.value}px) scale(${zoom.value})` }));
function clamp() {
  const frame = fitted.value;
  if (!frame) return;
  const maxX = Math.max(0, (frame.width * zoom.value - viewport.value.width) / 2);
  const maxY = Math.max(0, (frame.height * zoom.value - viewport.value.height) / 2);
  x.value = Math.max(-maxX, Math.min(maxX, x.value));
  y.value = Math.max(-maxY, Math.min(maxY, y.value));
}
function remember() {
  const frame = fitted.value;
  if (frame) saved().value = { zoom: zoom.value, x: x.value / frame.width, y: y.value / frame.height };
}
function restore() {
  const frame = fitted.value;
  const state = saved().value;
  zoom.value = Math.max(1, Math.min(8, state.zoom));
  x.value = state.x * (frame?.width ?? 0);
  y.value = state.y * (frame?.height ?? 0);
  clamp();
}
watch([() => fitted.value?.width, () => fitted.value?.height, () => props.stateKey], restore, { immediate: true });
function observeIntrinsic(img: HTMLImageElement) {
  const { naturalWidth, naturalHeight } = img;
  if (!naturalWidth || !naturalHeight) return false;
  if (intrinsic.value?.[0] !== naturalWidth || intrinsic.value[1] !== naturalHeight)
    intrinsic.value = [naturalWidth, naturalHeight];
  return true;
}
function finish(event: Event) {
  const img = event.currentTarget as HTMLImageElement;
  if (img !== picture.value || img.getAttribute('src') !== props.src || !observeIntrinsic(img)) return;
  if (props.rememberSize !== false && requestScope === getConnectionScope())
    rememberImage(props.sourceKey ?? props.src, img, false, undefined, props.sizeIdentity);
  imageState.value = 'ready';
}
function fail(event: Event) {
  const img = event.currentTarget as HTMLImageElement;
  if (img !== picture.value || img.getAttribute('src') !== props.src) return;
  imageState.value = 'failed';
  emit('error');
}
// An invisible auto-sized img changes its box as soon as the browser knows
// its intrinsic size, which can be before load. No timer or duplicate request.
watch(
  [picture, needsIntrinsicSize, active],
  ([img, needed, shown], _, cleanup) => {
    if (!img || !needed || !shown || observeIntrinsic(img)) return;
    const resize = new ResizeObserver(() => {
      if (observeIntrinsic(img)) resize.disconnect();
    });
    resize.observe(img);
    cleanup(() => resize.disconnect());
  },
  { flush: 'post' },
);
function scale(next: number, anchorX = 0, anchorY = 0) {
  if (!fitted.value) return;
  const value = zoomAt(zoom.value, x.value, y.value, next, anchorX, anchorY);
  zoom.value = value.zoom;
  x.value = value.x;
  y.value = value.y;
  clamp();
  remember();
}
function wheel(event: WheelEvent) {
  event.preventDefault();
  const bounds = surface.value?.getBoundingClientRect();
  if (!bounds) return;
  scale(
    zoom.value * Math.exp(-event.deltaY * (event.deltaMode === 1 ? 0.05 : 0.002)),
    event.clientX - bounds.left - bounds.width / 2,
    event.clientY - bounds.top - bounds.height / 2,
  );
}
let drag: { id: number; x: number; y: number; target: HTMLElement } | undefined;
function start(event: PointerEvent) {
  if (
    !event.isPrimary ||
    !fitted.value ||
    pinching.value ||
    zoom.value <= 1 ||
    (props.reference && event.pointerType === 'mouse'
      ? event.button !== 1 && !(event.button === 0 && event.shiftKey)
      : event.button !== 0 && event.button !== 1)
  )
    return;
  event.preventDefault();
  const target = event.currentTarget as HTMLElement;
  target.setPointerCapture(event.pointerId);
  drag = { id: event.pointerId, x: event.clientX, y: event.clientY, target };
}
function move(event: PointerEvent) {
  if (!drag || drag.id !== event.pointerId) return;
  x.value += event.clientX - drag.x;
  y.value += event.clientY - drag.y;
  drag.x = event.clientX;
  drag.y = event.clientY;
  clamp();
  remember();
}
function stop() {
  const previous = drag;
  drag = undefined;
  if (previous?.target.hasPointerCapture(previous.id)) previous.target.releasePointerCapture(previous.id);
}
const pinching = usePinchZoom(
  surface,
  (ratio, from, to) => {
    const box = surface.value!.getBoundingClientRect();
    if (!fitted.value) return;
    scale(zoom.value * ratio, from.x - box.left - box.width / 2, from.y - box.top - box.height / 2);
    x.value += to.x - from.x;
    y.value += to.y - from.y;
    clamp();
    remember();
  },
  stop,
);
watch(
  [() => props.stateKey, () => props.sourceKey ?? props.src],
  () => {
    stop();
    if (!props.stateKey) localState.value = initial;
    restore();
  },
  { flush: 'pre' },
);
watch(active, (shown) => {
  if (!shown) stop();
});
let observer: ResizeObserver | undefined;
onMounted(() => {
  const box = surface.value;
  if (!box) return;
  const measure = () => {
    const width = box.clientWidth,
      height = box.clientHeight;
    if (viewport.value.width !== width || viewport.value.height !== height) viewport.value = { width, height };
  };
  measure();
  observer = new ResizeObserver(measure);
  observer.observe(box);
});
onBeforeUnmount(() => {
  stop();
  observer?.disconnect();
});
</script>

<template>
  <div class="image-preview">
    <Teleport :to="toolbar ?? 'body'" :disabled="localToolbar">
      <div class="image-toolbar">
        <button
          class="btn ghost icon-only"
          :aria-label="i18n.t('library.zoomOut')"
          :disabled="!fitted || zoom <= 1"
          @click="scale(zoom / 1.25)"
        >
          <Icon name="minus" />
        </button>
        <button
          class="btn ghost sm"
          :disabled="!fitted"
          :title="tr('恢复为适合窗口', 'Reset to fit view')"
          @click="scale(1)"
        >
          {{ Math.round(zoom * 100) }}%
        </button>
        <button
          class="btn ghost icon-only"
          :aria-label="i18n.t('library.zoomIn')"
          :disabled="!fitted || zoom >= 8"
          @click="scale(zoom * 1.25)"
        >
          <Icon name="plus" />
        </button>
      </div>
    </Teleport>
    <div
      ref="surface"
      class="image-viewport"
      data-gesture-ignore
      :aria-busy="imageState === 'pending' || undefined"
      :class="{ zoomed: !!fitted && zoom > 1, selecting: !!reference && imageState === 'ready' }"
      @wheel="wheel"
      @pointerdown="start"
      @pointermove="move"
      @pointerup="stop"
      @pointercancel="stop"
      @lostpointercapture="stop"
      @dblclick="scale(1)"
    >
      <div class="image-stage" :style="frameStyle">
        <ImageLoadingTile v-if="imageState === 'pending' && fitted" sized :style="style" />
        <img
          v-if="src"
          :key="src"
          crossorigin="anonymous"
          ref="picture"
          :src="src"
          :alt="alt"
          :style="style"
          :class="{ ready: imageState === 'ready' && !!fitted, probing: needsIntrinsicSize }"
          :aria-hidden="imageState !== 'ready' || undefined"
          draggable="false"
          @load="finish"
          @error="fail"
        />
      </div>
      <ImageLoadingTile v-if="imageState === 'pending' && !fitted" />
    </div>
    <RegionSelection
      v-if="reference"
      :target="imageState === 'ready' ? picture : undefined"
      :session="reference.session"
      :blob="reference.blob"
      :name="alt"
      :focus="focus"
      @selecting="(selecting) => selecting && stop()"
    />
  </div>
</template>

<style scoped>
.image-preview {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-width: 0;
  min-height: 0;
  height: 100%;
  width: 100%;
  box-sizing: border-box;
}
@media (max-width: 899px) {
  .image-preview {
    padding-inline: 10px;
  }
}
.image-toolbar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  justify-content: center;
  flex: none;
}
.image-viewport {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  flex: 1;
  min-height: 0;
  overflow: hidden;
  touch-action: none;
}
.image-viewport.zoomed {
  cursor: grab;
}
.image-viewport.zoomed:active {
  cursor: grabbing;
}
.image-viewport.selecting {
  cursor: crosshair;
}
.image-stage {
  position: relative;
  flex: none;
}
img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: contain;
  opacity: 0;
  pointer-events: none;
  user-select: none;
}
img.probing {
  inset: auto;
  width: auto;
  height: auto;
  max-width: none;
  max-height: none;
}
img.ready {
  opacity: 1;
  pointer-events: auto;
}
</style>
