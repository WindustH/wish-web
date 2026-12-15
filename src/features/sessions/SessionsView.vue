<script setup lang="ts">
import { focusRegion, readWorkspaceRegion, rememberWorkspaceFocus } from './workspaceKeyboard.ts';
import { showComposerKeyboard } from '../../platform/native.ts';
import { topSurface } from '../../ui/keyboardNavigation.ts';
import { shortcuts } from '../../core/state/shortcutsSlice.ts';
import SessionListToggle from './SessionListToggle.vue';
import { useSessionMotion } from './useSessionMotion.ts';
useSessionMotion();
import Hint from '../../ui/components/Hint.vue';
// Two-pane shell (desktop): the session list stays mounted while the right
// side routes between (empty) and chat; chat stays mounted while its
// info/search/manage child routes change. Mobile: list and chat are
// exclusive full views.
import { computed, nextTick, onBeforeUnmount, onDeactivated, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useIsMobile } from '../../ui/composables/useMedia.ts';
import SessionList from './SessionList.vue';
import { prefs } from '../../core/state/prefsSlice.ts';
import {
  applyListWidth,
  applySavedListWidth,
  cancelListResize,
  onListResizePointerDown,
  onListResizeKeyDown,
  listWidth,
} from './listWidth.ts';
import { tr } from '../../core/i18n/tr.ts';
import { cfg } from '../../core/config.ts';
import { useRecentsSheet } from './useRecentsSheet.ts';

const route = useRoute();
const router = useRouter();
const isMobile = useIsMobile();
const split = ref<HTMLElement | null>(null);
let focusRestore = 0;
async function restoreSessionRegion(owner: string) {
  const token = ++focusRestore;
  const wanted = readWorkspaceRegion(owner);
  if (split.value) split.value.dataset.focusRegion = wanted;
  await nextTick();
  await nextTick();
  if (token !== focusRestore || route.params.id !== owner || !split.value) return;
  const surface = topSurface();
  if (surface && !surface.matches('.island-sheet,.island-drawer,[data-state="closed"]')) return;
  const opts = { save: false, noKeyboard: isMobile.value };
  if (!focusRegion(split.value, wanted, opts)) focusRegion(split.value, 'chat', opts);
}
watch(
  listWidth,
  (width) => {
    applyListWidth(width);
  },
  { immediate: true, flush: 'sync' },
);
watch(
  () => route.params.id,
  (nextId, prevId) => {
    const owner = typeof nextId === 'string' ? nextId : null;
    prefs.setSessionListOwner(owner);
    if (!owner) {
      if (split.value && !split.value.dataset.focusRegion) split.value.dataset.focusRegion = 'chat';
      return;
    }
    if (prevId !== undefined && nextId !== prevId) void restoreSessionRegion(owner);
    else if (split.value) split.value.dataset.focusRegion = readWorkspaceRegion(owner);
  },
  { immediate: true, flush: 'sync' },
);
const showList = computed(() => (isMobile.value ? route.name === 'all-sessions' : !prefs.sessionListCollapsed.value));
// A phone's home page and all sessions are one screen: the list is a sheet over the home page.
const listOffset = ref(0);
watch(
  () => route.name,
  (name, previous) => {
    if (isMobile.value && previous === 'all-sessions' && route.params.id)
      listOffset.value = split.value?.querySelector<HTMLElement>('#session-list .sl-scroll')?.scrollTop ?? 0;
    else if (name === 'sessions') listOffset.value = 0;
  },
  { flush: 'sync' },
);
const home = computed(() => route.name === 'sessions' || route.name === 'new-chat' || route.name === 'all-sessions');
useRecentsSheet(split);
const returnChat = ref('');
async function openWorkspaceList() {
  returnChat.value = route.fullPath;
  await router.push({ name: 'all-sessions' });
  await nextTick();
  if (split.value) focusRegion(split.value, 'list');
}
async function returnToChat() {
  if (!returnChat.value) return;
  if (router.options.history.state.back === returnChat.value) router.back();
  else await router.replace(returnChat.value);
}
watch(
  () => route.fullPath,
  (path, previous) => {
    if (router.resolve(previous).name !== 'all-sessions' || route.name === 'all-sessions') return;
    if (path === returnChat.value) void nextTick(() => split.value && focusRegion(split.value, 'chat'));
    returnChat.value = '';
  },
);

watch(
  [isMobile, () => route.name],
  ([mobile, name]) => {
    if (!mobile && name === 'all-sessions') void router.replace('/sessions');
  },
  { immediate: true },
);
// Only launch and deliberate New visits request the keyboard. Ordinary chat
// navigation, returning from a picker and uncovering Home must not steal focus.
function focusMobileInput() {
  if (!isMobile.value || !split.value?.isConnected || router.currentRoute.value.fullPath !== route.fullPath) return;
  if (route.name !== 'sessions' && route.name !== 'new-chat' && route.name !== 'chat') return;
  const editor = split.value.querySelector<HTMLElement>('.content-pane [data-workspace-region="chat"] .composer-input');
  if (!editor?.getClientRects().length || editor.closest('[inert]') || getComputedStyle(editor).visibility === 'hidden')
    return;
  const surface = topSurface();
  if (surface && surface.dataset.state !== 'closed') return;
  editor.focus({ preventScroll: true });
  if (document.activeElement === editor) showComposerKeyboard();
}
watch(
  () => route.name,
  (name) => {
    if (name === 'new-chat') focusMobileInput();
  },
  { flush: 'post' },
);
onMounted(() => {
  applySavedListWidth();
  focusMobileInput();
  window.addEventListener('wish:android-launch', focusMobileInput);
  if (typeof route.params.id === 'string' && split.value) {
    split.value.dataset.focusRegion = readWorkspaceRegion(route.params.id);
  }
});
onBeforeUnmount(() => window.removeEventListener('wish:android-launch', focusMobileInput));
onDeactivated(cancelListResize);
onBeforeUnmount(cancelListResize);
</script>

<template>
  <div
    ref="split"
    class="sessions-split"
    data-focus-region="chat"
    :data-focus-owner="typeof route.params.id === 'string' ? route.params.id : undefined"
    :data-chat-navigation="
      route.params.id ||
      route.name === 'new-chat' ||
      route.name === 'sessions' ||
      (isMobile && route.name === 'all-sessions' && returnChat)
        ? ''
        : undefined
    "
    :data-focus-indicator="shortcuts.value.value.navigation.indicator || undefined"
    @workspace-open-list="openWorkspaceList"
    @workspace-return-chat="returnToChat"
    @focusin="rememberWorkspaceFocus"
    :class="{ 'sidebar-collapsed': !isMobile && !showList }"
  >
    <SessionListToggle />
    <SessionList
      v-if="!isMobile || home"
      :initial-offset="isMobile && showList ? listOffset : 0"
      :inert="!showList"
      :class="{ 'is-collapsed': !isMobile && !showList, 'sheet-closed': isMobile && !showList }"
      id="session-list"
    />
    <div v-if="!isMobile" class="session-list-edge">
      <Hint text="↔"
        ><div
          v-show="showList"
          class="list-resize"
          role="separator"
          aria-orientation="vertical"
          :aria-label="tr('调整会话列表宽度', 'Resize session list')"
          tabindex="0"
          aria-controls="session-list"
          :aria-valuenow="listWidth"
          :aria-valuemin="cfg.design.sessionListWidthMin"
          :aria-valuemax="cfg.design.sessionListWidthMax"
          @keydown="onListResizeKeyDown"
          @pointerdown="onListResizePointerDown"
      /></Hint>
    </div>
    <div class="content-pane" :class="{ 'sheet-covered': isMobile && showList }">
      <RouterView v-slot="{ Component }">
        <KeepAlive include="StartChat"><component :is="Component" /></KeepAlive>
      </RouterView>
    </div>
  </div>
</template>
