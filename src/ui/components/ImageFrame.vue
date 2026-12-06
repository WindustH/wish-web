<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { frameSize, rememberImage, type ImageSizeIdentity } from '../imageFrame.ts';
import { watchImageHeader } from '../imageHeader.ts';
import { tr } from '../../core/i18n/tr.ts';
import { getConnectionScope } from '../../core/connectionScope.ts';
import Icon from './Icon.vue';

const props = defineProps<{
  source: string;
  url: string;
  alt: string;
  dimensions?: readonly number[];
  failed?: boolean;
  placeholder?: string;
  deferred?: boolean;
  resizedPreview?: boolean;
  sizeIdentity?: ImageSizeIdentity;
  measuredIdentity?: ImageSizeIdentity;
  // Header of the current response. It may arrive after layout; change the paint,
  // not the reserved history-row height or the user's scroll position.
  paintDimensions?: readonly [number, number];
}>();
const emit = defineEmits<{ load: [event: Event]; error: [] }>();
const picture = ref<HTMLImageElement>();
const headerSize = ref<readonly [number, number]>();
const state = ref<'pending' | 'ready' | 'broken'>('pending');
let requestScope = getConnectionScope();
watch(
  () => props.url,
  () => {
    requestScope = getConnectionScope();
    state.value = 'pending';
    headerSize.value = undefined;
  },
  { flush: 'sync' },
);
const pending = computed(() => !props.deferred && !props.placeholder && !props.failed && state.value === 'pending');
// Freeze the slot for this source. Learning a legacy image's dimensions must
// benefit its next mount without moving the current reader's scroll position.
const slotStyle = computed(() => frameSize(props.source, props.dimensions, props.sizeIdentity));
const paintRatio = computed(() => {
  const size = props.paintDimensions ?? headerSize.value;
  return size ? String(size[0] / size[1]) : slotStyle.value['--image-ratio'];
});
watch(
  [picture, pending, paintRatio],
  ([img, waiting, ratio], _, cleanup) => {
    if (img && waiting && !ratio)
      cleanup(
        watchImageHeader(img, (size) => {
          headerSize.value = size;
        }),
      );
  },
  { flush: 'post' },
);
function finish(event: Event) {
  const img = event.target as HTMLImageElement;
  if (img.getAttribute('src') !== props.url) return;
  if (requestScope === getConnectionScope())
    rememberImage(
      props.source,
      img,
      props.resizedPreview,
      props.dimensions,
      props.measuredIdentity ?? props.sizeIdentity,
    );
  state.value = 'ready';
  emit('load', event);
}
function fail(event: Event) {
  if ((event.target as HTMLImageElement).getAttribute('src') !== props.url) return;
  state.value = 'broken';
  emit('error');
}
</script>
<template>
  <span
    class="image-frame"
    :style="{ ...slotStyle, '--image-paint-ratio': paintRatio }"
    :class="{
      'image-ready': state === 'ready',
      'image-loading-surface': pending,
      'image-size-known': !!paintRatio,
    }"
    :aria-busy="pending || undefined"
  >
    <img v-if="placeholder && state !== 'ready'" class="image-placeholder" :src="placeholder" alt="" />
    <img v-if="url" ref="picture" :key="url" :src="url" :alt="alt" decoding="async" @load="finish" @error="fail" />
    <span
      v-if="!placeholder && (failed || state === 'broken')"
      class="image-failed"
      role="img"
      :aria-label="tr('图片加载失败', 'Image unavailable')"
      ><Icon name="image"
    /></span>
  </span>
</template>

<style scoped>
.image-frame > .image-placeholder {
  opacity: 1;
}
</style>
