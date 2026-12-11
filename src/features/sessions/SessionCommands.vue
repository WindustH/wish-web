<script setup lang="ts">
import { isSidebarCycle, keyBinding, navigationAction } from '../../core/shortcuts.ts';
import { onMounted, onBeforeUnmount, ref, watch } from 'vue';
import { handledShortcut } from '../../ui/shortcutEvents.ts';
import { shortcuts } from '../../core/state/shortcutsSlice.ts';
import { bus } from '../../core/bus.ts';
import { usePageActivity } from '../../ui/composables/usePageActivity.ts';
import SessionCommandPalette from './SessionCommandPalette.vue';
import type { PanelCommand } from './sessionCommands.ts';
import type { ModelSelection } from './useSessionSelection.ts';
const props = defineProps<{ sessionId?: string; mobile: boolean; modelSelection?: ModelSelection }>();
const emit = defineEmits<{
  focus: [];
  scroll: [direction: -1 | 1, message: boolean];
  selectModel: [value: ModelSelection];
  queue: [];
  btw: [];
  navigate: [command: PanelCommand];
}>();
const active = usePageActivity();
const opened = ref(false);
function open() {
  if (active.value) opened.value = true;
}
watch([() => props.sessionId, active], () => {
  opened.value = false;
});
function keydown(event: KeyboardEvent) {
  const nav = shortcuts.value.value.navigation;
  if (
    !active.value ||
    !nav.enabled ||
    handledShortcut(event) ||
    event.isComposing ||
    event.keyCode === 229 ||
    opened.value
  )
    return;
  const action = navigationAction(nav, keyBinding(event));
  if (!action || isSidebarCycle(action) || action === 'openItem' || action === 'exit' || action === 'back') return;
  if (!props.sessionId && (action === 'nextMessage' || action === 'previousMessage')) return;
  const editing = (node: EventTarget | null) =>
    node instanceof HTMLElement &&
    (node.isContentEditable || node.matches('input,textarea,select,[role="textbox"],[role="combobox"]'));
  // Check both focus and event ancestry: typing always wins over navigation,
  // including fields inside a non-modal sidebar and inherited contenteditable.
  if (editing(document.activeElement) || event.composedPath().some(editing)) return;
  const overlays =
    '[role="dialog"]:not(.island-sidebar),.island-sheet,[role="alertdialog"],[role="menu"],[role="listbox"]';
  if (
    event
      .composedPath()
      .some((node) => node instanceof HTMLElement && node.matches(`${overlays},[data-keyboard-boundary]`))
  )
    return;
  // A popup owns the keyboard even before focus moves into its portal. Docked
  // and non-modal drawer sidebars remain ordinary workspace surfaces.
  if (
    [...document.querySelectorAll<HTMLElement>(overlays)].some(
      (element) => element.getClientRects().length > 0 && getComputedStyle(element).visibility !== 'hidden',
    )
  )
    return;
  event.preventDefault();
  event.stopPropagation();
  if (action === 'focus') {
    if (!event.repeat) emit('focus');
  } else if (action === 'command') {
    if (!event.repeat) open();
  } else
    emit(
      'scroll',
      action === 'up' || action === 'previousMessage' ? -1 : 1,
      action === 'nextMessage' || action === 'previousMessage',
    );
}
let stopPaletteBus = () => {};
onMounted(() => {
  document.addEventListener('keydown', keydown, true);
  stopPaletteBus = bus.on('session.command-palette', (payload) => {
    if (payload?.open === false) opened.value = false;
    else open();
  });
});
onBeforeUnmount(() => {
  document.removeEventListener('keydown', keydown, true);
  stopPaletteBus();
});
defineExpose({ open });
</script>
<template>
  <SessionCommandPalette
    v-if="opened"
    :key="sessionId"
    :session-id="sessionId"
    :model-selection="modelSelection"
    @select-model="emit('selectModel', $event)"
    @navigate="emit('navigate', $event)"
    @close="opened = false"
    @btw="emit('btw')"
    @queue="
      opened = false;
      emit('queue');
    "
  />
</template>
