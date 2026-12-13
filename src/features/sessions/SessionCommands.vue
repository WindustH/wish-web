<script setup lang="ts">
import type { SkillMention } from '../../core/skillMentions.ts';
import { isSidebarCycle, keyBinding, navigationAction } from '../../core/shortcuts.ts';
import { nextTick, onMounted, onBeforeUnmount, ref, watch } from 'vue';
import { handledShortcut } from '../../ui/shortcutEvents.ts';
import { shortcuts } from '../../core/state/shortcutsSlice.ts';
import { bus } from '../../core/bus.ts';
import { usePageActivity } from '../../ui/composables/usePageActivity.ts';
import SessionCommandPalette from './SessionCommandPalette.vue';
import type { QuickFileSelection } from './usePaletteFiles.ts';
import type { PaletteScope, PanelCommand, SkillContext } from './sessionCommands.ts';
import type { ModelSelection } from './useSessionSelection.ts';
const props = defineProps<{
  sessionId?: string;
  skills?: SkillContext;
  mobile: boolean;
  modelSelection?: ModelSelection;
}>();
const emit = defineEmits<{
  focus: [];
  skill: [skill: SkillMention];
  file: [file: QuickFileSelection];
  scroll: [direction: -1 | 1, message: boolean];
  selectModel: [value: ModelSelection];
  queue: [];
  btw: [];
  navigate: [command: PanelCommand];
}>();
const active = usePageActivity();
const opened = ref<PaletteScope>();
function show(scope: PaletteScope, value?: boolean) {
  if (!active.value) return;
  if (value === false || (value === undefined && opened.value === scope)) opened.value = undefined;
  else opened.value = scope;
}
function open() {
  show('all', true);
}
watch([() => props.sessionId, active], () => {
  opened.value = undefined;
});
async function insertSkill(skill: SkillMention) {
  const owner = props.sessionId;
  await nextTick();
  if (active.value && props.sessionId === owner && props.skills?.enabled) emit('skill', skill);
}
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
  // Native controls, video players and terminal widgets own their Space key.
  if (
    event.key === ' ' &&
    event
      .composedPath()
      .some(
        (node) =>
          node instanceof HTMLElement &&
          node.matches(
            'button,a[href],summary,video,audio,[role="button"],[role="switch"],[role="checkbox"],[role="slider"],[data-terminal-input],[data-navigation-ignore]',
          ),
      )
  )
    return;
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
    if (!event.repeat) show(event.key === ':' ? 'commands' : 'all', true);
  } else
    emit(
      'scroll',
      action === 'up' || action === 'previousMessage' ? -1 : 1,
      action === 'nextMessage' || action === 'previousMessage',
    );
}
const stopCommands = bus.on('session.command-palette', (payload) => show(payload?.scope ?? 'all', payload?.open));
const stopFiles = bus.on('library.quick-switch', ({ session, open }) => {
  if (session && session === props.sessionId) show('files', open);
});
onMounted(() => document.addEventListener('keydown', keydown, true));
onBeforeUnmount(() => {
  document.removeEventListener('keydown', keydown, true);
  stopCommands();
  stopFiles();
});
defineExpose({ open });
</script>
<template>
  <SessionCommandPalette
    v-if="opened"
    :key="sessionId"
    :session-id="sessionId"
    :initial-scope="opened"
    :skills="skills"
    @skill="insertSkill"
    @file="emit('file', $event)"
    :model-selection="modelSelection"
    @select-model="emit('selectModel', $event)"
    @navigate="emit('navigate', $event)"
    @close="opened = undefined"
    @btw="emit('btw')"
    @queue="
      opened = undefined;
      emit('queue');
    "
  />
</template>
