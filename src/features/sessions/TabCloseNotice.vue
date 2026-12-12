<script setup lang="ts">
import { onBeforeUnmount, shallowRef } from 'vue';
import { tr } from '../../core/i18n/tr.ts';

// Lives in the switcher, not a global toast: Undo belongs only to this list.
const last = shallowRef<{ label: string; restore: () => void }>();
let timer: ReturnType<typeof setTimeout>;
function clear() {
  clearTimeout(timer);
  last.value = undefined;
}
function show(label: string, restore: () => void) {
  clear();
  last.value = { label, restore };
  timer = setTimeout(clear, 5000);
}
function undo() {
  const entry = last.value;
  clear();
  entry?.restore();
}
onBeforeUnmount(clear);
defineExpose({ show });
</script>
<template>
  <Transition name="notice">
    <div v-if="last" class="tab-close-notice popup-palette" role="status">
      <span>{{ tr(`已关闭「${last.label}」`, `Closed “${last.label}”`) }}</span>
      <button type="button" class="btn ghost" @click="undo">{{ tr('撤销', 'Undo') }}</button>
    </div>
  </Transition>
</template>
<style scoped>
.tab-close-notice {
  position: absolute;
  z-index: 5;
  bottom: max(12px, env(safe-area-inset-bottom));
  left: 12px;
  right: 12px;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 6px 8px 6px 16px;
  background: var(--bg-overlay);
  border: 1px solid var(--line);
  box-shadow: var(--shadow-menu);
  border-radius: 14px;
  color: var(--fg);
  font-size: 14px;
  pointer-events: auto;
}
.tab-close-notice span {
  flex: 1;
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.tab-close-notice button {
  color: var(--accent);
  font-weight: 600;
  min-height: 40px;
  pointer-events: auto;
}
.notice-enter-active,
.notice-leave-active {
  transition: opacity 120ms ease-out;
}
.notice-enter-from,
.notice-leave-to {
  opacity: 0;
}
.notice-leave-active button {
  pointer-events: none;
}
</style>
