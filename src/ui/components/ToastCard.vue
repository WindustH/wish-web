<script setup lang="ts">
import { onMounted, onBeforeUnmount, ref } from 'vue';
import { cfg } from '../../core/config.ts';
import { i18n } from '../../core/i18n/index.ts';
import Icon from './Icon.vue';

import { openNotifications, type ToastTone } from '../toast.ts';
const toneIcons: Record<ToastTone, string> = {
  info: 'info',
  success: 'check',
  warning: 'triangle-alert',
  error: 'circle-x',
};
const props = defineProps<{
  text: string;
  tone?: ToastTone;
  detail?: string;
  icon?: string;
  persistent?: boolean;
  pinned?: boolean;
  time?: string;
  progress?: number | null;
  dismissLabel?: string;
}>();
const emit = defineEmits<{ dismiss: [] }>();
let timer: ReturnType<typeof setTimeout> | undefined;
let hovered = false;
let focused = false;
function schedule() {
  clearTimeout(timer);
  if (!props.persistent && !hovered && !focused) timer = setTimeout(() => emit('dismiss'), cfg.notifications.toastMs);
}
function setHovered(value: boolean) {
  hovered = value;
  schedule();
}
function setFocused(value: boolean) {
  focused = value;
  schedule();
}
// Horizontal swipes dismiss the presentation, never the underlying task.
const drag = ref(0);
let start: Touch | undefined;
function touchStart(e: TouchEvent) {
  start = !props.pinned && e.touches.length === 1 ? e.touches[0] : undefined;
}
function touchMove(e: TouchEvent) {
  const point = e.touches[0];
  if (!start || !point) return;
  const dx = point.clientX - start.clientX;
  if (!drag.value && Math.abs(dx) < Math.max(8, Math.abs(point.clientY - start.clientY) * 1.3)) return;
  drag.value = dx;
}
function touchEnd(e: TouchEvent) {
  if (e.type === 'touchend' && Math.abs(drag.value) > (e.currentTarget as HTMLElement).clientWidth * 0.26)
    emit('dismiss');
  start = undefined;
  drag.value = 0;
}
onMounted(schedule);
onBeforeUnmount(() => clearTimeout(timer));
</script>

<template>
  <div
    class="toast popup-palette"
    :class="{ 'has-progress': progress !== undefined }"
    :style="drag ? { translate: `${drag}px 0`, opacity: Math.max(0.35, 1 - Math.abs(drag) / 360) } : undefined"
    @touchstart.passive="touchStart"
    @touchmove.passive="touchMove"
    @touchend.passive="touchEnd"
    @touchcancel.passive="touchEnd"
    :data-tone="tone ?? 'info'"
    @mouseenter="setHovered(true)"
    @mouseleave="setHovered(false)"
    @focusin="setFocused(true)"
    @focusout="setFocused(($event.currentTarget as HTMLElement).contains($event.relatedTarget as Node | null))"
  >
    <span class="toast-mark"><Icon :name="icon || toneIcons[tone ?? 'info']" :size="17" /></span>
    <div class="toast-copy">
      <div class="toast-title">
        <button
          type="button"
          class="progress-title"
          v-if="progress !== undefined && !pinned"
          @click="openNotifications"
          aria-haspopup="dialog"
        >
          {{ text }}
        </button>
        <span v-else :title="text">{{ text }}</span> <time v-if="time">{{ time }}</time><b v-if="progress != null"
          >{{ progress }}%</b
        >
      </div>
      <div
        v-if="progress !== undefined"
        class="toast-progress"
        role="progressbar"
        :aria-label="text"
        :aria-valuenow="progress ?? undefined"
        aria-valuemin="0"
        aria-valuemax="100"
      >
        <div :style="progress == null ? undefined : { width: `${progress}%` }" />
      </div>
      <small v-if="detail">{{ detail }}</small>
    </div>
    <button
      v-if="!pinned"
      type="button"
      class="btn ghost icon-only toast-close"
      :aria-label="dismissLabel || i18n.t('common.close')"
      @click="emit('dismiss')"
    >
      <Icon name="x" :size="15" />
    </button>
    <div v-if="$slots.default" class="toast-actions"><slot /></div>
  </div>
</template>

<style scoped>
.toast {
  --tone-ink: var(--fg-muted);
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: start;
  gap: 4px 10px;
  padding: 12px 12px 12px 14px;
  border-radius: 14px;
  background: color-mix(in srgb, var(--tone-ink) 5%, var(--bg-overlay));
  color: var(--fg);
  border: 1px solid color-mix(in srgb, var(--tone-ink) 25%, var(--line));
  box-shadow: var(--shadow-menu);
  pointer-events: auto;
  touch-action: pan-y;
}
.toast[data-tone='error'] {
  --tone-ink: var(--err);
}
.toast[data-tone='warning'] {
  --tone-ink: var(--warn);
}
.toast[data-tone='success'] {
  --tone-ink: var(--ok);
}
.toast-mark {
  width: 26px;
  height: 26px;
  display: grid;
  place-items: center;
  border-radius: 7px;
  color: var(--tone-ink);
  background: color-mix(in srgb, var(--tone-ink) 13%, transparent);
}
.toast-title {
  display: flex;
  align-items: baseline;
  gap: 8px;
  justify-content: space-between;
  font-weight: 600;
}
.toast-title time {
  flex: none;
  font-weight: 400;
  font-size: 11px;
  color: var(--fg-subtle);
}
.has-progress {
  --tone-ink: var(--accent);
}
.progress-title {
  border: 0;
  color: inherit;
  font: inherit;
  text-align: left;
  background: none;
  cursor: pointer;
  padding: 0;
}
.has-progress .toast-title :is(span, button) {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.has-progress .toast-title b {
  font-weight: 600;
  color: var(--accent);
}
.has-progress .toast-copy {
  min-width: 0;
  grid-template-columns: minmax(0, 1fr);
  gap: 7px;
}
.has-progress .toast-copy,
.toast-title time {
  font-variant-numeric: tabular-nums;
}
.toast-progress {
  height: 4px;
  background: var(--line);
  border-radius: 8px;
  overflow: hidden;
}
.toast-progress div {
  background: var(--accent);
  height: 100%;
  border-radius: inherit;
  width: 35%;
}
@media (prefers-reduced-motion: no-preference) {
  .toast-progress[aria-valuenow] div {
    transition: width 150ms linear;
  }
  .toast-progress:not([aria-valuenow]) div {
    animation: toast-loading 1.15s ease-in-out infinite alternate;
  }
  @keyframes toast-loading {
    from {
      transform: translateX(0);
    }
    to {
      transform: translateX(186%);
    }
  }
}
.toast-copy {
  padding-block: 2px;
  display: grid;
  gap: 3px;
  font-size: 13px;
  line-height: 1.55;
  overflow-wrap: anywhere;
  white-space: pre-line;
  max-height: min(160px, 18dvh);
  overflow-y: auto;
}
.toast-copy small {
  color: var(--fg-subtle);
  font-size: 12px;
}
.toast-close.btn {
  width: 28px;
  height: 28px;
  margin: -3px -4px 0 0;
  color: var(--fg-subtle);
}
@media (pointer: coarse), (max-width: 899px) {
  .toast-close.btn {
    width: 44px;
    height: 44px;
    margin: -8px -8px -4px 0;
  }
}
.toast-actions {
  flex-wrap: wrap;
  gap: 4px;
  grid-column: 2 / -1;
  display: flex;
  justify-content: flex-end;
}
</style>
