<script setup lang="ts">
import { computed } from 'vue';
import { tr, intlLocale } from '../../core/i18n/tr.ts';
import { clearNotifications, notificationsOpen, ongoing, recent } from '../toast.ts';
import Icon from './Icon.vue';
import Modal from './Modal.vue';
import ToastCard from './ToastCard.vue';
const clock = computed(() => new Intl.DateTimeFormat(intlLocale(), { hour: '2-digit', minute: '2-digit' }));
</script>
<template>
  <Modal
    :open="notificationsOpen"
    :title="tr('通知中心', 'Notifications')"
    content-class="notice-shade"
    :layer="280"
    @close="notificationsOpen = false"
  >
    <template #actions>
      <button v-if="recent.length" type="button" class="btn ghost sm" @click="clearNotifications()">
        {{ tr('清除全部', 'Clear all') }}
      </button>
    </template>
    <section v-if="ongoing.length" class="shade-group">
      <h3>{{ tr('进行中', 'Ongoing') }} · {{ ongoing.length }}</h3>
      <ToastCard
        v-for="item in ongoing"
        :key="item.id"
        :text="item.text"
        :icon="item.icon"
        :detail="item.detail"
        :progress="item.progress"
        persistent
        pinned
      />
    </section>
    <section v-if="recent.length" class="shade-group">
      <h3>{{ tr('最近通知', 'Recent') }}</h3>
      <ToastCard
        v-for="item in recent"
        :key="item.id"
        :text="item.text"
        :detail="item.detail"
        :tone="item.tone"
        :icon="item.icon"
        :time="clock.format(item.at)"
        persistent
        @dismiss="clearNotifications(item.id)"
      >
        <template v-if="item.sessionId" #default>
          <RouterLink
            class="btn sm ghost"
            :to="{ name: 'chat', params: { id: item.sessionId } }"
            @click="notificationsOpen = false"
            >{{ tr('打开会话', 'Open session') }}<Icon name="chevron-right" :size="13"
          /></RouterLink>
        </template>
      </ToastCard>
    </section>
    <div v-if="!recent.length && !ongoing.length" class="shade-empty">
      <Icon name="bell" :size="26" />{{ tr('暂无通知', 'No notifications') }}
    </div>
  </Modal>
</template>
<style scoped>
:global(.modal-card.notice-shade) {
  width: min(410px, calc(100vw - 24px));
  top: calc(var(--viewport-top, 0px) + 10px + env(safe-area-inset-top));
  left: 12px;
  transform: none;
  border-radius: 20px;
  max-height: min(
    calc(var(--viewport-height, 100dvh) - 24px - env(safe-area-inset-top) - env(safe-area-inset-bottom)),
    690px
  );
  background: color-mix(in srgb, var(--bg) 94%, transparent);
  backdrop-filter: blur(20px);
}
:global(.notice-shade.content-window > .modal-body) {
  padding: 0 12px 12px;
  overflow-x: hidden;
}
@media (max-width: 899px) {
  :global(.modal-card.notice-shade) {
    left: 0;
    right: 0;
    margin-inline: auto;
    width: min(460px, calc(100vw - 16px));
  }
}
@media (prefers-reduced-motion: no-preference) {
  :global(.modal-card.notice-shade:not([data-state='closed'])) {
    animation: shade-in 200ms var(--ease-out);
  }
  @keyframes shade-in {
    from {
      opacity: 0;
      translate: 0 -36px;
    }
  }
}
.shade-group {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 8px;
}
.shade-group + .shade-group {
  margin-top: 16px;
}
.shade-group h3 {
  margin: 0 6px;
  font-size: 12px;
  font-weight: 500;
  color: var(--fg-subtle);
}
.shade-group :deep(.toast) {
  border-radius: 14px;
  box-shadow: none;
  border-color: var(--line);
}
.shade-group :deep(.toast-actions .btn) {
  min-height: 30px;
  font-size: 12px;
  gap: 3px;
  color: var(--accent);
}
.shade-empty {
  min-height: 160px;
  display: grid;
  justify-items: center;
  align-content: center;
  gap: 12px;
  color: var(--fg-subtle);
  font-size: 14px;
}
</style>
