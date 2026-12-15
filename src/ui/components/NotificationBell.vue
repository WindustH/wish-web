<script setup lang="ts">
import { computed } from 'vue';
import { tr } from '../../core/i18n/tr.ts';
import { openNotifications, notificationsOpen, unread, ongoing } from '../toast.ts';
import BadgedIcon from './BadgedIcon.vue';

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
    <BadgedIcon name="bell" :count="unread" :dot="!!ongoing.length" />
  </button>
</template>
<style scoped>
.notification-bell {
  position: relative;
  flex: none;
  color: var(--fg-muted);
}
@media (hover: hover) {
  .notification-bell:hover {
    --badge-surface: var(--bg-hover);
  }
}
</style>
