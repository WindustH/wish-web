<script setup lang="ts">
import { onMounted, onBeforeUnmount, ref } from 'vue';
import { tr } from '../../core/i18n/tr.ts';
const emit = defineEmits<{ more: [] }>();
const end = ref<HTMLElement>();
let observer: IntersectionObserver | undefined;
onMounted(() => {
  const node = end.value;
  if (!node || !('IntersectionObserver' in window)) return;
  observer = new IntersectionObserver(
    ([entry]) => {
      if (entry?.isIntersecting && node.isConnected) emit('more');
    },
    { root: node.closest('[data-scroll-preserve]'), rootMargin: '0px 0px 240px' },
  );
  observer.observe(node);
});
onBeforeUnmount(() => observer?.disconnect());
</script>
<template>
  <div ref="end" class="more-rows">
    <button class="btn ghost sm" @click="emit('more')">{{ tr('加载更多', 'Load more') }}</button>
  </div>
</template>
<style scoped>
.more-rows {
  text-align: center;
  padding: 4px;
}
</style>
