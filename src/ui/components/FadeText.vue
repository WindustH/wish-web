<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
const props = defineProps<{ text: string }>();
const outer = ref<HTMLElement | null>(null);
const inner = ref<HTMLElement | null>(null);
const overflow = ref(false);
let observer: ResizeObserver | undefined;
const measure = () => {
  overflow.value =
    !!outer.value && !!inner.value && inner.value.getBoundingClientRect().width > outer.value.clientWidth + 0.5;
};
onMounted(() => {
  observer = new ResizeObserver(measure);
  if (outer.value) observer.observe(outer.value);
  if (inner.value) observer.observe(inner.value);
  measure();
});
watch(
  () => props.text,
  () => void nextTick(measure),
);
onBeforeUnmount(() => observer?.disconnect());
</script>
<template>
  <span ref="outer" class="fade-text" :class="{ 'fade-text-overflow': overflow }"
    ><span ref="inner" class="fade-text-content">{{ text }}</span></span
  >
</template>
<style scoped>
.fade-text {
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: clip;
}
.fade-text-content {
  display: inline-block;
  white-space: nowrap;
}
.fade-text-overflow {
  mask-image: linear-gradient(to right, #000 calc(100% - var(--fade-text-size, 28px)), transparent);
  -webkit-mask-image: linear-gradient(to right, #000 calc(100% - var(--fade-text-size, 28px)), transparent);
}
</style>
