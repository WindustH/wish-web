<script setup lang="ts">
import { i18n } from '../../core/i18n/index.ts';
</script>
<template>
  <div class="sl-skeleton" role="status" :aria-label="i18n.t('sessions.loading')">
    <span v-for="n in 5" :key="n" class="chat-skeleton" aria-hidden="true" />
  </div>
</template>
<style scoped>
.sl-skeleton {
  display: grid;
  grid-auto-rows: var(--h-session-row);
  align-items: center;
  padding: 8px 12px;
}
.sl-skeleton .chat-skeleton {
  width: 62%;
  height: 14px;
}
.sl-skeleton .chat-skeleton:nth-child(2n) {
  width: 44%;
}
.sl-skeleton .chat-skeleton:nth-child(3n) {
  width: 76%;
}
</style>
