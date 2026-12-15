<script setup lang="ts">
import { onMounted, onBeforeUnmount, ref } from 'vue';
import { cfg } from '../../core/config.ts';
import { i18n } from '../../core/i18n/index.ts';
import Icon from './Icon.vue';

import type { ToastTone } from '../toast.ts';
import type { RouteLocationRaw } from 'vue-router';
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
  actionLabel?: string;
  to?: RouteLocationRaw;
  forward?: boolean;
}>();
const emit = defineEmits<{ dismiss: [manual: boolean]; activate: [] }>();
let timer: ReturnType<typeof setTimeout> | undefined;
let hovered = false;
let focused = false;
function schedule() {
  clearTimeout(timer);
  if (!props.persistent && !hovered && !focused)
    timer = setTimeout(() => emit('dismiss', false), cfg.notifications.toastMs);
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
    emit('dismiss', true);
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
    <component
      :is="to ? 'RouterLink' : actionLabel ? 'button' : 'div'"
      :to="to"
      :type="actionLabel && !to ? 'button' : undefined"
      :title="actionLabel"
      class="toast-main"
      @click="actionLabel && emit('activate')"
    >
      <span class="toast-mark"><Icon :name="icon || toneIcons[tone ?? 'info']" :size="16" /></span>
      <span class="toast-copy">
        <span class="toast-title">
          <span v-if="actionLabel" class="visually-hidden">{{ actionLabel }}: </span>
          <span class="toast-text">{{ text }}</span>
          <Icon v-if="to || forward" class="toast-forward" name="chevron-right" :size="12" />
          <time v-if="time">{{ time }}</time>
          <b v-if="progress != null">{{ progress }}%</b>
        </span>
        <span
          v-if="progress !== undefined"
          class="toast-progress"
          role="progressbar"
          :aria-label="text"
          :aria-valuenow="progress ?? undefined"
          aria-valuemin="0"
          aria-valuemax="100"
        >
          <span :style="progress == null ? undefined : { width: `${progress}%` }" />
        </span>
        <small v-if="detail">{{ detail }}</small>
      </span>
    </component>
    <button
      v-if="!pinned"
      type="button"
      class="btn ghost icon-only toast-close"
      :aria-label="dismissLabel || i18n.t('common.close')"
      @click="emit('dismiss', true)"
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
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: start;
  border-radius: 12px;
  background: var(--bg-overlay);
  color: var(--fg);
  border: 1px solid var(--line);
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
.toast-main {
  display: grid;
  grid-template-columns: 16px minmax(0, 1fr);
  gap: 9px;
  align-items: start;
  min-width: 0;
  color: inherit;
  background: none;
  border: 0;
  padding: 11px 0 11px 13px;
  text-align: start;
  text-decoration: none;
}
.toast-main:only-child {
  padding-right: 13px;
}
a.toast-main,
button.toast-main {
  cursor: pointer;
}
@media (hover: hover) {
  .toast:has(:is(a, button).toast-main:hover) {
    background: var(--bg-hover);
  }
}
.toast-mark {
  color: var(--tone-ink);
  display: grid;
  place-items: center;
  height: 20px;
}
.toast-title {
  display: flex;
  align-items: baseline;
  gap: 5px;
  font-weight: 500;
}
.toast-text {
  min-width: 0;
}
.toast-forward {
  color: var(--fg-subtle);
  align-self: center;
}
.toast-title time {
  margin-left: auto;
  flex: none;
  font-weight: 400;
  font-size: 11px;
  color: var(--fg-subtle);
}
.has-progress {
  --tone-ink: var(--accent);
}
.has-progress .toast-title {
  justify-content: space-between;
}
.has-progress .toast-text {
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
  gap: 4px;
}
.has-progress .toast-copy,
.toast-title time {
  font-variant-numeric: tabular-nums;
}
.toast-progress {
  height: 3px;
  background: var(--line);
  border-radius: 8px;
  overflow: hidden;
}
.toast-progress > span {
  display: block;
  background: var(--accent);
  height: 100%;
  border-radius: inherit;
  width: 35%;
}
@media (prefers-reduced-motion: no-preference) {
  .toast-progress[aria-valuenow] > span {
    transition: width 150ms linear;
  }
  .toast-progress:not([aria-valuenow]) > span {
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
  display: grid;
  gap: 2px;
  font-size: 13px;
  line-height: 1.5;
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
  width: 36px;
  height: 36px;
  margin: 3px 1px 0;
  color: var(--fg-subtle);
}
@media (pointer: coarse), (max-width: 899px) {
  .toast-main {
    min-height: 44px;
    padding-block: 12px;
  }
  .toast-close.btn {
    width: 44px;
    height: 44px;
    margin: 0;
  }
}
.toast-actions {
  flex-wrap: wrap;
  gap: 4px;
  grid-column: 1 / -1;
  padding: 0 8px 7px;
  display: flex;
  justify-content: flex-end;
}
</style>
