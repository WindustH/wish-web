<script setup lang="ts">
import { computed } from 'vue';
import { tr } from '../../core/i18n/tr.ts';
import { openNotifications, notificationsOpen, unread, ongoing } from '../toast.ts';
import Icon from './Icon.vue';

const label = computed(() =>
  [
    tr('通知中心', 'Notifications'),
    ongoing.value.length ? tr(`${ongoing.value.length} 项进行中`, `${ongoing.value.length} ongoing`) : '',
    unread.value ? tr(`${unread.value} 条未读`, `${unread.value} unread`) : '',
  ]
    .filter(Boolean)
    .join(' · '),
);
</script>

<template>
  <button
    type="button"
    class="btn ghost icon-only notification-bell"
    data-sheet-drag-ignore
    :aria-label="label"
    :title="label"
    aria-haspopup="dialog"
    :aria-expanded="notificationsOpen"
    @click="openNotifications"
  >
    <Icon name="bell" :size="18" />
    <span v-if="unread || ongoing.length" class="bell-badge" aria-hidden="true">{{ unread || '' }}</span>
  </button>
</template>
<style scoped>
.notification-bell {
  position: relative;
  flex: none;
  color: var(--fg-muted);
}
/* Anchor to the bell, not the varying size of its hit area. Extra digits grow outward. */
.bell-badge {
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
  box-shadow: 0 0 0 1.5px var(--bell-surface, var(--bg));
  font: var(--weight-latin-semibold) 9px/1 var(--font);
  font-variant-numeric: tabular-nums;
  letter-spacing: 0;
  pointer-events: none;
}
.bell-badge:empty {
  bottom: calc(50% + 5px);
  left: calc(50% + 5px);
  min-width: 7px;
  height: 7px;
  padding: 0;
}
@media (hover: hover) {
  .notification-bell:hover {
    --bell-surface: var(--bg-hover);
  }
}
</style>
