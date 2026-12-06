<script setup lang="ts">
import { tr } from '../../core/i18n/tr.ts';
</script>
<template>
  <span
    class="image-loading-tile image-loading-surface"
    role="status"
    :aria-label="tr('正在读取图片…', 'Loading image…')"
  />
</template>
<style scoped>
.image-loading-tile {
  position: relative;
  display: block;
  width: min(72%, 320px);
  aspect-ratio: 3 / 2;
  max-height: 65%;
  margin: auto;
  border-radius: var(--radius);
  background: var(--bg-active);
  pointer-events: none;
}
</style>
