<script setup lang="ts">
import {
  dismissAllToasts,
  dismissToast,
  useToasts,
  notificationsOpen,
  openNotifications,
  ongoing,
  recent,
  clearNotifications,
  consumeNotification,
  type ToastItem,
} from '../toast.ts';
import { needRefresh, refreshApp } from '../pwa.ts';
import { i18n } from '../../core/i18n/index.ts';
import { tr } from '../../core/i18n/tr.ts';
import ToastStack from './ToastStack.vue';
import ToastCard from './ToastCard.vue';

import NotificationCenter from './NotificationCenter.vue';
import { useIsMobile } from '../composables/useMedia.ts';
const mobile = useIsMobile();
const items = useToasts();
function actionLabel(item: ToastItem) {
  if (item.progress !== undefined) return tr('查看下载进度', 'View download progress');
  if (item.sessionId) return item.action?.label ?? tr('打开会话', 'Open session');
  if (!item.persistent && !item.action && !item.actions?.length) return tr('清除通知', 'Dismiss notification');
}
function activate(item: ToastItem) {
  if (item.progress !== undefined) return openNotifications();
  item.action?.run();
  if (!item.action?.keepOpen) consumeNotification(item.id);
}
</script>

<template>
  <NotificationCenter
    :open="notificationsOpen"
    :recent="recent"
    :ongoing="ongoing"
    @close="notificationsOpen = false"
    @clear="clearNotifications"
  />
  <ToastStack v-if="!notificationsOpen">
    <ToastCard
      v-for="item in items.slice(0, mobile ? 2 : 3)"
      :key="item.id"
      :text="item.text"
      :detail="item.detail"
      :icon="item.icon"
      :tone="item.tone"
      :progress="item.progress"
      :persistent="item.persistent"
      :action-label="actionLabel(item)"
      :to="item.sessionId && !item.action ? { name: 'chat', params: { id: item.sessionId } } : undefined"
      @activate="activate(item)"
      @dismiss="(manual) => dismissToast(item.id, manual)"
    >
      <template v-if="item.actions?.length" #default>
        <button v-for="action in item.actions" :key="action.label" class="btn ghost" @click="action.run()">
          {{ action.label }}
        </button>
      </template>
      <template v-else-if="item.action && !item.sessionId" #default>
        <button class="btn ghost" @click="activate(item)">{{ item.action.label }}</button>
      </template>
    </ToastCard>
    <button
      v-if="items.length > 1 && ongoing.length"
      type="button"
      key="open-shade"
      class="btn toast-clear popup-palette"
      @click="openNotifications"
    >
      {{ tr('通知中心', 'Notifications') }}
    </button>
    <button
      v-else-if="items.length > 1"
      key="clear-toasts"
      type="button"
      class="btn toast-clear popup-palette"
      @click="dismissAllToasts"
    >
      {{ tr('全部清除', 'Clear all') }} ({{ items.length }})
    </button>
    <ToastCard
      v-if="needRefresh"
      key="update"
      class="pwa-update"
      persistent
      icon="sparkles"
      :text="i18n.t('pwa.updateAvailable')"
      :detail="i18n.t('pwa.reloadHint')"
      :dismiss-label="i18n.t('pwa.later')"
      @dismiss="needRefresh = false"
    >
      <button class="btn primary" @click="refreshApp()">{{ i18n.t('pwa.reload') }}</button>
    </ToastCard>
  </ToastStack>
</template>

<style scoped>
.toast-clear {
  pointer-events: auto;
  justify-self: end;
  background: var(--bg-overlay);
}
</style>
