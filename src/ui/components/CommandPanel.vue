<script setup lang="ts">
import { activeMobileComposer } from '../composerFocus.ts';
import { scrimSurface } from '../androidScrim.ts';
import Icon from './Icon.vue';
import { onBeforeUnmount, ref, watch } from 'vue';
import { usePageActivity } from '../composables/usePageActivity.ts';
const pageActive = usePageActivity();
import { DialogRoot, DialogPortal, DialogOverlay, DialogContent, DialogTitle } from 'reka-ui';
import { i18n } from '../../core/i18n/index.ts';
import { useDialogNesting } from '../composables/useDialogNesting.ts';
import { useDialogLayer } from '../composables/useDialogLayer.ts';
import { useDialogFocus } from '../composables/useDialogFocus.ts';
import { useBackLayer } from '../composables/useBackLayer.ts';

const props = defineProps<{ title: string; busy?: boolean; keepComposer?: boolean }>();
const emit = defineEmits<{ close: [] }>();
const focus = useDialogFocus();
// A modal focus trap would hide the focused composer from accessibility and
// dismiss its IME. Keep the scrim, but only move focus on explicit search.
const editor = props.keepComposer ? activeMobileComposer() : null;
let caret: Range | undefined;
function onPress(event: MouseEvent) {
  if (!editor) return;
  if (!(event.target instanceof HTMLInputElement)) {
    event.preventDefault();
    return;
  }
  const selection = window.getSelection();
  if (selection?.rangeCount && editor.contains(selection.anchorNode) && editor.contains(selection.focusNode))
    caret = selection.getRangeAt(0).cloneRange();
}
const layer = useDialogLayer();
const hasChildDialog = useDialogNesting(() => pageActive.value);
useBackLayer(
  () => pageActive.value,
  close,
  () => layer.value,
);
const closing = ref(false);
let closeCompleted = false;
let closeTimer: ReturnType<typeof setTimeout> | undefined;
function clearCloseTimer() {
  if (closeTimer !== undefined) clearTimeout(closeTimer);
  closeTimer = undefined;
}
function finishClose() {
  if (!closing.value || closeCompleted) return;
  closeCompleted = true;
  clearCloseTimer();
  emit('close');
}
function close() {
  if (props.busy || closing.value) return;
  closeCompleted = false;
  closing.value = true;
  if (editor?.isConnected && document.activeElement?.closest('.command-panel')) {
    editor.focus({ preventScroll: true });
    if (caret && editor.contains(caret.commonAncestorContainer)) {
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(caret);
    }
  }
  // An interrupted CSS animation must never leave an invisible modal mounted.
  closeTimer = setTimeout(finishClose, 300);
}
function finished(event: AnimationEvent) {
  if (event.target === event.currentTarget && event.animationName === 'popup-fade-out') finishClose();
}
watch(
  pageActive,
  (active) => {
    if (!active) {
      clearCloseTimer();
      closing.value = false;
      closeCompleted = false;
    }
  },
  { flush: 'sync' },
);
onBeforeUnmount(clearCloseTimer);
defineExpose({ close, layer });
</script>

<template>
  <DialogRoot
    :modal="!editor"
    :open="pageActive && !closing"
    @update:open="
      (open) => {
        if (!open) close();
      }
    "
  >
    <DialogPortal v-if="pageActive">
      <component
        v-if="editor"
        :is="scrimSurface"
        class="modal-overlay"
        :style="{ zIndex: layer }"
        :data-state="closing ? 'closed' : 'open'"
        @mousedown.prevent
      />
      <DialogOverlay v-else :as="scrimSurface" class="modal-overlay" :style="{ zIndex: layer }" />
      <!-- The fixed overlay owns pointer isolation. Avoid a document-wide pointer lock:
           cached routes can outlive a picker and must remain independently interactive. -->
      <DialogContent
        :disable-outside-pointer-events="false"
        @animationend="finished"
        class="command-panel window-surface"
        :style="{ zIndex: layer + 1 }"
        :aria-describedby="undefined"
        :aria-busy="busy"
        @mousedown="onPress"
        @open-auto-focus="editor ? $event.preventDefault() : focus.opened($event)"
        @close-auto-focus="editor ? $event.preventDefault() : focus.closed($event)"
        @escape-key-down="
          (event) => {
            if (busy) event.preventDefault();
          }
        "
        @interact-outside="
          (event) => {
            if (
              busy ||
              hasChildDialog ||
              (event.detail.originalEvent.target as Element | null)?.closest?.('[data-command-popover]')
            )
              event.preventDefault();
          }
        "
      >
        <DialogTitle class="visually-hidden">{{ title }}</DialogTitle>
        <button
          class="command-close btn ghost icon-only"
          :aria-label="i18n.t('common.close')"
          :disabled="busy"
          @click="close"
        >
          <Icon name="x" :size="18" />
        </button>
        <slot />
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>

<style scoped>
.command-panel {
  position: fixed;
  z-index: 61;
  left: 50%;
  display: flex;
  animation: palette-in var(--dur-fast) var(--ease-out);
}

.command-close {
  position: absolute;
  top: 6px;
  right: 6px;
  z-index: 1;
  width: 32px;
  height: 32px;
  min-height: 32px;
}
.command-panel :deep(.picker) {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
}
.command-panel :deep(.picker-search) {
  flex: none;
  min-height: 44px;
  margin: 0;
  padding: 8px 46px 8px 14px;
  border: 0;
  border-bottom: 1px solid var(--line);
  border-radius: 0;
}
.command-panel :deep(.picker-viewport) {
  min-height: 0;
  flex-shrink: 1;
  margin-block: 8px;
}
.command-panel :deep(.picker-list) {
  margin: 0;
  padding-inline: 8px;
}
.command-panel :deep(.picker-after) {
  padding: 0 16px 12px;
}
.command-panel :deep(.picker-after > .hint) {
  margin: 0;
  font-size: 12px;
}
.command-panel :deep(.command-status) {
  flex: none;
  margin: 0;
  padding: 8px 16px;
  font-size: 12px;
}
.command-panel :deep(.load-error) {
  margin: 0;
  padding: 8px;
  font-size: 12px;
}
.command-panel[data-state='closed'] {
  animation: popup-fade-out 120ms ease-in;
}
@media (prefers-reduced-motion: reduce) {
  .command-panel[data-state='open'] {
    animation: fade-in var(--dur-reduced) var(--ease-out);
  }
}
</style>
