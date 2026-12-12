<script setup lang="ts">
import { nextTick, ref, watch } from 'vue';
import AskContext from '../../domain/chat/AskContext.vue';
import { hasDeviceBrowser } from './sidebarViews.ts';

const props = defineProps<{
  session: string;
  mobile: boolean;
  active: boolean;
}>();

const emit = defineEmits<{
  openExternalLink: [url: string];
}>();

const askRef = ref<InstanceType<typeof AskContext>>();

watch(
  () => props.active,
  (active) => {
    if (active && !props.mobile) {
      void nextTick(() => askRef.value?.focus());
    }
  },
  { immediate: true },
);

function onLinkClick(event: MouseEvent) {
  if (
    !hasDeviceBrowser ||
    event.defaultPrevented ||
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey
  )
    return;
  const anchor = event.composedPath().find((node): node is HTMLAnchorElement => node instanceof HTMLAnchorElement);
  if (
    !anchor ||
    anchor.hasAttribute('download') ||
    anchor.hasAttribute('data-file-mention') ||
    !anchor.getAttribute('href')
  )
    return;
  if (!['http:', 'https:'].includes(anchor.protocol) || anchor.origin === location.origin) return;
  event.preventDefault();
  emit('openExternalLink', anchor.href);
}
</script>

<template>
  <section class="side-question-pane" @click="onLinkClick">
    <AskContext ref="askRef" :session-id="session" :mobile="mobile" :active="active" />
  </section>
</template>

<style scoped>
.side-question-pane {
  flex: 1;
  min-height: 0;
  min-width: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
</style>
