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
.bell-badge {
  position: absolute;
  top: 3px;
  right: 3px;
  background: var(--accent);
  color: var(--accent-fg);
  font: 600 10px/15px var(--font);
  min-width: 15px;
  padding: 0 3px;
  border-radius: 30px;
  text-align: center;
}
.bell-badge:empty {
  min-width: 8px;
  height: 8px;
  top: 6px;
  right: 6px;
}
</style>
