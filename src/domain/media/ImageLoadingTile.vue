<script setup lang="ts">
import { tr } from '../../core/i18n/tr.ts';
import Icon from '../../ui/components/Icon.vue';
defineProps<{ sized?: boolean }>();
</script>
<template>
  <span
    :class="sized ? 'image-loading-tile image-loading-surface' : 'image-loading-indicator'"
    role="status"
    :aria-label="tr('正在读取图片…', 'Loading image…')"
  >
    <Icon v-if="!sized" name="loader-circle" :size="20" class="spin" />
  </span>
</template>
<style scoped>
.image-loading-tile {
  position: absolute;
  inset: 0;
  display: block;
  background: var(--bg-active);
  pointer-events: none;
}
.image-loading-indicator {
  position: absolute;
  display: flex;
  color: var(--fg-muted);
  pointer-events: none;
}
@media (prefers-reduced-motion: reduce) {
  .image-loading-indicator .icon.spin {
    animation: none;
  }
}
</style>
