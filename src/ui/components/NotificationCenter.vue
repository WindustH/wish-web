<script setup lang="ts">
import { computed } from 'vue';
import { tr, intlLocale } from '../../core/i18n/tr.ts';
import type { RecentNotice, ToastItem } from '../toast.ts';
import Icon from './Icon.vue';
import Modal from './Modal.vue';
import ToastCard from './ToastCard.vue';
defineProps<{ open: boolean; recent: RecentNotice[]; ongoing: ToastItem[]; preview?: boolean }>();
const emit = defineEmits<{ close: []; clear: [id?: number] }>();
function activate(item: RecentNotice) {
  emit('clear', item.id);
  if (item.sessionId) emit('close');
}
const clock = computed(() => new Intl.DateTimeFormat(intlLocale(), { hour: '2-digit', minute: '2-digit' }));
</script>
<template>
  <Modal
    :open="open"
    :title="tr('通知中心', 'Notifications')"
    content-class="notice-shade"
    :layer="280"
    @close="emit('close')"
  >
    <template #actions>
      <button v-if="recent.length" type="button" class="btn ghost sm" @click="emit('clear')">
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
        :to="item.sessionId && !preview ? { name: 'chat', params: { id: item.sessionId } } : undefined"
        :forward="!!item.sessionId"
        :action-label="item.sessionId ? tr('打开会话', 'Open session') : tr('清除通知', 'Dismiss notification')"
        @activate="activate(item)"
        @dismiss="emit('clear', item.id)"
      />
    </section>
    <div v-if="!recent.length && !ongoing.length" class="shade-empty">
      <Icon name="bell" :size="26" />{{ tr('暂无通知', 'No notifications') }}
    </div>
  </Modal>
</template>
<style scoped>
:global(.modal-card.notice-shade) {
  width: min(410px, calc(100vw - 24px));
  border-radius: 16px;
  max-height: min(
    calc(var(--viewport-height, 100dvh) - 24px - env(safe-area-inset-top) - env(safe-area-inset-bottom)),
    690px
  );
  background: color-mix(in srgb, var(--bg) 94%, transparent);
  backdrop-filter: blur(20px);
}
:global(.notice-shade.content-window > .modal-body) {
  padding: 0 10px 10px;
  overflow-x: hidden;
}
@media (max-width: 899px) {
  :global(.modal-card.notice-shade) {
    top: calc(var(--viewport-top, 0px) + 10px + env(safe-area-inset-top));
    transform: none;
    left: 0;
    right: 0;
    margin-inline: auto;
    width: min(460px, calc(100vw - 16px));
  }
}
@media (max-width: 899px) and (prefers-reduced-motion: no-preference) {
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
  border-radius: 10px;
  overflow: hidden;
}
.shade-group + .shade-group {
  margin-top: 12px;
}
.shade-group h3 {
  margin: 0 5px 5px;
  font-size: 12px;
  font-weight: 500;
  color: var(--fg-subtle);
}
.shade-group :deep(.toast) {
  border-radius: 0;
  position: relative;
  border: none;
  box-shadow: none;
  background-color: var(--bg-raised);
}
.shade-group :deep(.toast:first-of-type) {
  border-radius: 10px 10px 0 0;
}
.shade-group :deep(.toast + .toast::before) {
  content: '';
  position: absolute;
  inset: 0 12px auto 38px;
  height: 1px;
  background: var(--line);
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
