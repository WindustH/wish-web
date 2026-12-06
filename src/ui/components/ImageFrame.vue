<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { frameSize, rememberImage } from '../imageFrame.ts';
import { tr } from '../../core/i18n/tr.ts';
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
}>();
const emit = defineEmits<{ load: [event: Event]; error: [] }>();
const state = ref<'pending' | 'ready' | 'broken'>('pending');
watch(
  () => props.url,
  () => {
    state.value = 'pending';
  },
  { flush: 'sync' },
);
const pending = computed(() => !props.deferred && !props.placeholder && !props.failed && state.value === 'pending');
// Freeze the slot for this source. Learning a legacy image's dimensions must
// benefit its next mount without moving the current reader's scroll position.
const style = computed(() => frameSize(props.source, props.dimensions));
function finish(event: Event) {
  const img = event.target as HTMLImageElement;
  if (img.getAttribute('src') !== props.url) return;
  rememberImage(props.source, img, props.resizedPreview, props.dimensions);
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
    :style="style"
    :class="{
      'image-ready': state === 'ready',
      'image-loading-surface': pending,
      'image-size-known': !!style['--image-ratio'],
    }"
    :aria-busy="pending || undefined"
  >
    <img v-if="placeholder && state !== 'ready'" class="image-placeholder" :src="placeholder" alt="" />
    <img v-if="url" :key="url" :src="url" :alt="alt" decoding="async" @load="finish" @error="fail" />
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
