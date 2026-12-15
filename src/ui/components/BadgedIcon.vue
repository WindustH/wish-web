<script setup lang="ts">
import Icon from './Icon.vue';

defineProps<{ name: 'bell' | 'queue'; count: number; dot?: boolean }>();
</script>

<template>
  <span class="badged-icon" aria-hidden="true">
    <Icon :name="name" :size="name === 'queue' ? 20 : 16" />
    <span v-if="count || dot" class="icon-badge">
      <span v-if="count">{{ count > 99 ? '99+' : count }}</span>
    </span>
  </span>
</template>
<style scoped>
.badged-icon {
  display: inline-grid;
  position: relative;
  place-items: center;
  flex: none;
}
/* Anchor to the icon, not the varying size of its hit area. Extra digits grow outward. */
.icon-badge {
  position: absolute;
  bottom: calc(50% + 3px);
  left: calc(50% + 3px);
  display: grid;
  place-items: center;
  min-width: 1.55em;
  height: 1.55em;
  padding-inline: 0.32em;
  border-radius: 999px;
  background: var(--accent);
  color: var(--accent-fg);
  box-shadow: 0 0 0 1.5px var(--badge-surface, var(--bg));
  font: var(--weight-latin-semibold) 9px/1 var(--font);
  font-variant-numeric: lining-nums tabular-nums;
  white-space: nowrap;
  letter-spacing: 0;
  pointer-events: none;
}
/* Center the digits between cap height and baseline, not the font's full line box. */
.icon-badge > span {
  text-box: trim-both cap alphabetic;
}
.icon-badge:empty {
  bottom: calc(50% + 5px);
  left: calc(50% + 5px);
  min-width: 7px;
  height: 7px;
  padding: 0;
}
</style>
