<script setup lang="ts">
import { useTemplateRef, computed, provide, defineAsyncComponent, nextTick, ref, watch } from 'vue';
import type { EntryView, SessionView } from '../../core/api/projections.ts';
import type { StoredAttachmentReference } from '../../core/attachments.ts';
import { tr } from '../../core/i18n/tr.ts';
import { prefs } from '../../core/state/prefsSlice.ts';
import { useBackLayer } from '../../ui/composables/useBackLayer.ts';
import { usePageActivity } from '../../ui/composables/usePageActivity.ts';
import IslandSidebar from '../../ui/components/IslandSidebar.vue';
import Icon from '../../ui/components/Icon.vue';
import FileTypeIcon from '../../ui/components/FileTypeIcon.vue';
import Menu from '../../ui/components/Menu.vue';
import type { MenuItem } from '../../ui/menuTypes.ts';
import { detailTabKey } from './panelDetail.ts';
import InfoPane from './InfoPane.vue';
import SessionBrowser, { type BrowserNavigationRequest } from './SessionBrowser.vue';
import SessionSideQuestion from './SessionSideQuestion.vue';
import SessionTasks from './SessionTasks.vue';
import SessionLibrary from './SessionLibrary.vue';
import SessionLauncherTab from './SessionLauncherTab.vue';
import SessionFileTab from './SessionFileTab.vue';
import { hasDeviceBrowser, type SessionPanel } from './sidebarViews.ts';
import {
  tabMeta,
  tabSearchItem,
  useSidebarTabs,
  type FileTabNavigation,
  type SidebarFileData,
  type SidebarTab,
} from './sidebarTabs.ts';
import {
  captureSwitcherListSnapshot,
  captureTabStripSnapshot,
  playSwitcherListDiff,
  playTabStripDiff,
  prefersReducedMotion,
} from './sidebarTabAnimations.ts';
import SidebarTabSearch from './SidebarTabSearch.vue';
import TabSearchField from './TabSearchField.vue';
import TabCloseNotice from './TabCloseNotice.vue';
import CloseTabsDialog from './CloseTabsDialog.vue';
import { useTabSwitcher } from './useTabSwitcher.ts';
import { useSwitcherReorder, useTabStrip } from './useTabStrip.ts';
import type { LibraryTarget } from './libraryTarget.ts';

const props = defineProps<{
  session: string;
  libraryOwner: string;
  open: boolean;
  mobile: boolean;
  pinnedKeys?: string[];
  snapshot?: SessionView | null;
  entries: EntryView[];
  libraryRevision: number;
  libraryTarget?: LibraryTarget;
  selectionModel?: string;
  selectionEffort?: string;
  selectionBusy?: boolean;
}>();

const emit = defineEmits<{
  togglePin: [panel: SessionPanel];
  close: [];
  openingChild: [id: string];
  taskCount: [count: number];
  taskListActive: [active: boolean];
  mention: [files: StoredAttachmentReference[]];
  mentionDirectory: [path: string];
  targetHandled: [request: number];
  activePanelChange: [panel: string];
}>();

const sessionRef = computed(() => props.session);
const tabStore = useSidebarTabs(sessionRef);
const { tabs, activeId, activeTab } = tabStore;
const searchItems = computed(() => tabs.value.map(tabSearchItem));
provide(detailTabKey, tabStore.openDetail);
const infoRef = ref<InstanceType<typeof InfoPane>>();
const FileExplorer = defineAsyncComponent(() => import('./FileExplorer.vue'));
const GenerationDetail = defineAsyncComponent(() => import('./GenerationDetail.vue'));
const ReadOnlyTranscript = defineAsyncComponent(() => import('./ReadOnlyTranscript.vue'));
const target = computed(() => (activeTab.value.kind === 'detail' ? activeTab.value.detail : undefined));
function leaveDetail() {
  const panel = target.value?.panel;
  if (!panel) return;
  handleCloseTab(activeId.value);
  if (tabStore.hasKind(panel)) tabStore.activate(panel);
}

const desktopBarRef = ref<HTMLElement>();
const stripRef = ref<HTMLElement>();
const newBtnRef = ref<HTMLElement>();
const panelHeaderActionsRef = ref<HTMLElement>();
const countBoxRef = ref<HTMLElement>();

const everOpened = ref(props.open);
const focusLauncherOnMount = ref(false);
// Keep each launcher's search in memory without keeping hidden launchers mounted.
const launcherQueries = ref<Record<string, string>>({});
const fileNavigations = ref<Record<string, FileTabNavigation>>({});

const libraryRef = ref<InstanceType<typeof SessionLibrary>>();
const tasksRef = ref<InstanceType<typeof SessionTasks>>();

const pageActive = usePageActivity();

const {
  switcherListRef,
  tabQuery,
  filtering,
  mobileTabs,
  submitSearch,
  switcherOpen,
  switcherActive,
  creating,
  morphing,
  resetMorph,
  toggleSwitcher,
  closeSwitcherTo,
} = useTabSwitcher(() => props.mobile, activeId, searchItems, tabStore.activate);

watch(
  () => props.open,
  (open) => {
    if (open) everOpened.value = true;
    else {
      resetMorph();
      switcherOpen.value = false;
    }
  },
  { immediate: true },
);
watch(
  () => props.session,
  () => {
    resetMorph();
    everOpened.value = props.open;
    switcherOpen.value = false;
    launcherQueries.value = {};
    fileNavigations.value = {};
  },
);
watch(
  () => props.mobile,
  () => {
    resetMorph();
    switcherOpen.value = false;
  },
);

// Horizontal desktop tab overflow fade masks & Chrome-style drag-to-reorder
const tabStrip = useTabStrip({
  stripRef,
  barRef: desktopBarRef,
  itemCount: () => tabs.value.length,
  watchKey: () =>
    `${props.open}:${props.mobile}:${tabs.value.map((t) => `${t.id}:${t.file?.elicitTitle ?? t.title ?? ''}:${t.browserTitle ?? ''}`).join('|')}`,
  onMove: (tabId, toIndex) => tabStore.moveTab(tabId, toIndex),
  onActivate: (tabId) => tabStore.activate(tabId),
});

// Vertical mobile tab switcher drag-to-reorder
const closeNotice = useTemplateRef<InstanceType<typeof TabCloseNotice>>('closeNotice');
const switcherReorder = useSwitcherReorder({
  onDismiss: closeEntry,
  listRef: switcherListRef,
  canReorder: () => !filtering.value && tabs.value.length > 1,
  onMove: (tabId, toIndex) => tabStore.moveTab(tabId, toIndex),
});

const tabIds = computed(() => tabs.value.map((t) => t.id));
watch(
  tabIds,
  (ids) => {
    // File IDs are reused. A bulk close followed by a reopen must not replay a jump.
    const open = new Set(ids);
    for (const id of Object.keys(launcherQueries.value)) {
      if (!open.has(id)) delete launcherQueries.value[id];
    }
    for (const id of Object.keys(fileNavigations.value)) {
      if (!open.has(id)) delete fileNavigations.value[id];
    }
  },
  { flush: 'sync' },
);

// Animate desktop tab strip & mobile switcher list whenever tabs are added or removed
let tabAnimSession = props.session;
watch(
  tabIds,
  (nextIds, prevIds) => {
    const sameSession = tabAnimSession === props.session;
    tabAnimSession = props.session;
    if (!sameSession || !prevIds || !props.open) return;
    if (
      tabStrip.isReordering.value ||
      tabStrip.draggingId.value ||
      switcherReorder.isReordering.value ||
      switcherReorder.draggingId.value
    )
      return;
    if (nextIds.length === prevIds.length && nextIds.every((id, i) => id === prevIds[i])) return;

    if (!props.mobile) {
      const snap = captureTabStripSnapshot(desktopBarRef.value, stripRef.value, prevIds, nextIds, newBtnRef.value);
      void nextTick(() => {
        playTabStripDiff(desktopBarRef.value, stripRef.value, snap, newBtnRef.value);
        tabStrip.updateOverflow();
      });
    } else {
      if (countBoxRef.value && !prefersReducedMotion()) {
        countBoxRef.value.animate(
          [{ transform: 'scale(1)' }, { transform: 'scale(1.22)' }, { transform: 'scale(1)' }],
          { duration: 220, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
        );
      }
      if (switcherOpen.value && !morphing.value) {
        const snap = captureSwitcherListSnapshot(switcherListRef.value, prevIds, nextIds);
        void nextTick(() => playSwitcherListDiff(switcherListRef.value, snap));
      }
    }
  },
  { flush: 'pre' },
);

const confirmCloseAll = ref(false);
watch([switcherOpen, () => tabIds.value.join('|'), () => props.session, () => props.mobile, () => props.open], () => {
  confirmCloseAll.value = false;
});
function closeAllFromSwitcher() {
  if (!confirmCloseAll.value) return;
  confirmCloseAll.value = false;
  browserNavigation.value = undefined;
  tabStore.closeAllTabs();
  void closeSwitcherTo(undefined, 'reset');
}

watch(
  () => activeTab.value?.kind,
  (kind) => {
    emit('activePanelChange', kind || 'launcher');
  },
  { immediate: true },
);

// Keep active desktop tab scrolled into view
watch(
  [activeId, () => props.open, () => props.mobile],
  async ([, open, mobile]) => {
    if (!open || mobile || tabStrip.draggingId.value) return;
    await nextTick();
    const el = stripRef.value?.querySelector<HTMLElement>('.sp-tab.active');
    el?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    tabStrip.updateOverflow();
  },
  { flush: 'post' },
);

const activeMeta = computed(() => tabMeta(activeTab.value));
const isInfoTab = computed(
  () =>
    activeTab.value.kind === 'overview' || activeTab.value.kind === 'context' || activeTab.value.kind === 'settings',
);
const infoSection = computed<'overview' | 'context' | 'settings'>(() =>
  activeTab.value.kind === 'context' || activeTab.value.kind === 'settings' ? activeTab.value.kind : 'overview',
);
const isTaskTab = computed(
  () =>
    activeTab.value.kind === 'background' ||
    activeTab.value.kind === 'terminal' ||
    activeTab.value.kind === 'subagents',
);
const taskCommandTab = computed<'background' | 'terminal' | 'subagents' | undefined>(() =>
  activeTab.value.kind === 'background' || activeTab.value.kind === 'terminal' || activeTab.value.kind === 'subagents'
    ? activeTab.value.kind
    : undefined,
);
const activeTaskId = computed(() => (activeTab.value.kind === 'background' ? activeTab.value.taskId : undefined));
const browserTab = computed(() => tabs.value.find((t) => t.kind === 'browser'));
const browserNavigation = ref<BrowserNavigationRequest>();
let browserNavSeq = 0;

watch(
  () => props.session,
  () => {
    browserNavigation.value = undefined;
  },
);

// Keep open views mounted only while a matching tab exists in the tab bar
const hasInfoTab = computed(() =>
  tabs.value.some((t) => t.kind === 'overview' || t.kind === 'context' || t.kind === 'settings'),
);
const hasTasksTab = computed(() =>
  tabs.value.some((t) => t.kind === 'background' || t.kind === 'terminal' || t.kind === 'subagents'),
);
const hasLibraryTab = computed(() => tabs.value.some((t) => t.kind === 'library'));
const ElicitPane = defineAsyncComponent(() => import('./elicit/ElicitPane.vue'));
const hasElicitTab = computed(() => tabs.value.some((t) => t.kind === 'elicit'));
const hasSideQuestionTab = computed(() => tabs.value.some((t) => t.kind === 'side-question'));
const hasBrowserTab = computed(() => hasDeviceBrowser && tabs.value.some((t) => t.kind === 'browser'));
// Keep stable DOM order for mounted file panels so tab drag-reordering never reloads iframes/PDFs.
const openFileTabs = computed(() =>
  tabs.value.filter((t) => t.kind === 'file' && t.file).sort((a, b) => a.id.localeCompare(b.id)),
);

function handleOpenPanel(panel: SessionPanel, options?: { taskId?: string; browserUrl?: string }) {
  focusLauncherOnMount.value = false;
  resetMorph();
  switcherOpen.value = false;
  if (panel === 'browser') {
    if (options?.browserUrl) {
      browserNavigation.value = { url: options.browserUrl, seq: ++browserNavSeq };
    } else if (!hasBrowserTab.value) {
      browserNavigation.value = undefined;
    }
  }
  tabStore.openPanel(panel, options);
}

function handleOpenFile(file: SidebarFileData, nav?: FileTabNavigation, options?: { background?: boolean }) {
  if (!options?.background) {
    focusLauncherOnMount.value = false;
    resetMorph();
    switcherOpen.value = false;
  }
  const tab = tabStore.openFile(file, options);
  if (nav) {
    fileNavigations.value = { ...fileNavigations.value, [tab.id]: nav };
  }
}

function closeEntry(id: string) {
  if (!switcherOpen.value || morphing.value || confirmCloseAll.value) return false;
  const index = tabs.value.findIndex((t) => t.id === id);
  const tab = tabs.value[index];
  if (!tab) return false;
  const last = tabs.value.length === 1;
  const selected = activeId.value === id;
  const query = launcherQueries.value[id];
  const nav = fileNavigations.value[id];
  const session = props.session;
  handleCloseTab(id);
  const fallback = last ? activeId.value : undefined;
  closeNotice.value?.show(tabMeta(tab).label, () => {
    if (props.session !== session || tabs.value.some((t) => t.id === id)) return;
    tabStore.restoreClosed(tab, index, selected, fallback);
    if (nav) fileNavigations.value[id] = nav;
    if (query) launcherQueries.value[id] = query;
  });
  return true;
}

function handleCloseTab(tabId: string) {
  focusLauncherOnMount.value = false;
  if (browserTab.value?.id === tabId) browserNavigation.value = undefined;
  tabStore.closeTab(tabId);
}

function handleOpenLauncher() {
  focusLauncherOnMount.value = true;
  if (props.mobile && switcherOpen.value) {
    tabStore.openLauncher(true);
    void closeSwitcherTo(undefined, 'add-row');
    return;
  }
  resetMorph();
  switcherOpen.value = false;
  tabStore.openLauncher(true);
}

function onTabWheel(event: WheelEvent) {
  const el = stripRef.value;
  if (!el) return;
  if (Math.abs(event.deltaY) > Math.abs(event.deltaX)) {
    event.preventDefault();
    el.scrollLeft += event.deltaY;
  }
}

function onTabClick(tabId: string) {
  if (tabStrip.shouldIgnoreClick()) return;
  tabStore.activate(tabId);
}

function onSwitcherCardClick(tabId: string) {
  if (switcherReorder.shouldIgnoreClick()) return;
  void closeSwitcherTo(tabId);
}

function onTabMouseDown(event: MouseEvent, tabId: string) {
  if (event.button === 1) {
    event.preventDefault();
    handleCloseTab(tabId);
  }
}

function tabContextMenu(tab: SidebarTab): MenuItem[] {
  const idx = tabs.value.findIndex((t) => t.id === tab.id);
  return [
    { key: 'close', icon: 'x', label: tr('关闭标签页', 'Close tab') },
    {
      key: 'close-others',
      icon: 'minus',
      label: tr('关闭其他标签页', 'Close other tabs'),
      disabled: tabs.value.length <= 1,
    },
    {
      key: 'close-right',
      icon: 'chevron-right',
      label: tr('关闭右侧标签页', 'Close tabs to right'),
      disabled: idx < 0 || idx >= tabs.value.length - 1,
    },
    { key: 'close-all', icon: 'trash-2', danger: true, label: tr('关闭全部标签页', 'Close all tabs') },
  ];
}

function onTabContextAction(key: string, tabId: string) {
  if (key === 'close') handleCloseTab(tabId);
  else if (key === 'close-others') {
    if (browserTab.value && browserTab.value.id !== tabId) browserNavigation.value = undefined;
    tabStore.closeOtherTabs(tabId);
  } else if (key === 'close-right') {
    const idx = tabs.value.findIndex((t) => t.id === tabId);
    const browserIdx = browserTab.value ? tabs.value.findIndex((t) => t.id === browserTab.value!.id) : -1;
    if (idx >= 0 && browserIdx > idx) browserNavigation.value = undefined;
    tabStore.closeTabsToRight(tabId);
  } else if (key === 'close-all') {
    confirmCloseAll.value = true;
  }
}

function onBrowserPageInfo(info: { title: string; url: string }) {
  if (!browserTab.value) return;
  if (browserTab.value.browserTitle !== info.title || browserTab.value.browserUrl !== info.url) {
    tabStore.updateTab(browserTab.value.id, {
      browserTitle: info.title || undefined,
      browserUrl: info.url || undefined,
    });
  }
}

// Mobile Chrome-style horizontal swipe on header title to switch adjacent tabs
let swipeStartX = 0;
let swipeStartY = 0;
let swiping = false;
const swipeOffset = ref(0);

function onTitlePointerDown(event: PointerEvent) {
  if (!props.mobile || switcherOpen.value || tabs.value.length <= 1) return;
  swipeStartX = event.clientX;
  swipeStartY = event.clientY;
  swiping = true;
  swipeOffset.value = 0;
}

function onTitlePointerMove(event: PointerEvent) {
  if (!swiping) return;
  const dx = event.clientX - swipeStartX;
  const dy = event.clientY - swipeStartY;
  if (Math.abs(dy) > 24 && Math.abs(dy) > Math.abs(dx)) {
    swiping = false;
    swipeOffset.value = 0;
    return;
  }
  if (Math.abs(dx) > 8) {
    swipeOffset.value = Math.max(-44, Math.min(44, dx * 0.45));
  }
}

function onTitlePointerEnd(event: PointerEvent) {
  if (!swiping) return;
  const dx = event.clientX - swipeStartX;
  swiping = false;
  swipeOffset.value = 0;
  if (Math.abs(dx) >= 42) {
    tabStore.cycle(dx < 0 ? 1 : -1);
  }
}

function onTitlePointerCancel() {
  swiping = false;
  swipeOffset.value = 0;
}

function handleBack() {
  if (switcherOpen.value) {
    void closeSwitcherTo();
    return;
  }
  if (target.value) return leaveDetail();
  if (activeTab.value.kind === 'context' && infoRef.value?.goBack()) return;
  if (activeTab.value.kind === 'library' && libraryRef.value?.goBack()) return;
  if (isTaskTab.value && tasksRef.value?.goBack()) return;
  emit('close');
}

function handleKeyboardBack() {
  if (switcherOpen.value) {
    void closeSwitcherTo();
    return;
  }
  if (target.value) return leaveDetail();
  if (activeTab.value.kind === 'context' && infoRef.value?.goBack()) return;
  if (activeTab.value.kind === 'library' && libraryRef.value?.goBack()) return;
  if (isTaskTab.value && tasksRef.value?.goBack()) return;
  if (tabs.value.length === 1 && activeTab.value.kind === 'launcher') return emit('close');
  handleCloseTab(activeTab.value.id);
  if (props.open) {
    void nextTick(() => {
      const sidebar = document.getElementById('session-sidebar');
      if (sidebar && !sidebar.contains(document.activeElement)) {
        sidebar.focus({ preventScroll: true });
      }
    });
  }
}

function handleSidebarBack(source?: 'workspace' | 'escape') {
  if (source === 'workspace') handleKeyboardBack();
  else handleBack();
}

// Single authoritative mobile back-layer for the unified sidebar sheet
useBackLayer(
  () => props.open && props.mobile && pageActive.value,
  handleBack,
  () => 45,
);

function onPaneKeydown(event: KeyboardEvent) {
  if (props.mobile) return;
  const target = event.target as HTMLElement | null;
  if (target?.closest('[data-terminal-input]')) return;
  if ((event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 'w') {
    event.preventDefault();
    event.stopPropagation();
    handleCloseTab(activeTab.value.id);
  }
}

defineExpose({
  openPanel: handleOpenPanel,
  openFile: handleOpenFile,
  openLauncher: handleOpenLauncher,
  cycle: tabStore.cycle,
  activeKind: computed(() => activeTab.value.kind),
});
</script>

<template>
  <IslandSidebar
    :open="open"
    :overlay="mobile"
    :title="activeMeta.label"
    :width="prefs.rightSidebarWidth.value"
    :expanded="prefs.rightSidebarExpanded.value"
    @update:width="prefs.setRightSidebarWidth"
    @update:expanded="prefs.setRightSidebarExpanded"
    @close="emit('close')"
    @back="handleSidebarBack"
  >
    <template #leading>
      <button
        v-if="mobile && switcherOpen"
        type="button"
        class="btn ghost danger icon-only sp-mobile-btn sp-switcher-clear"
        data-sheet-drag-ignore
        :disabled="!!morphing || filtering"
        :aria-label="tr('关闭全部标签页', 'Close all tabs')"
        aria-haspopup="dialog"
        @click="confirmCloseAll = true"
      >
        <Icon name="trash-2" :size="18" />
      </button>
    </template>
    <template #title>
      <!-- Desktop / Tablet: Antigravity-style horizontal tab strip -->
      <div v-if="!mobile" ref="desktopBarRef" class="sp-desktop-bar" data-sheet-drag-ignore @keydown="onPaneKeydown">
        <SidebarTabSearch
          v-if="open && pageActive"
          :key="session"
          :items="searchItems"
          :active-id="activeId"
          @activate="tabStore.activate"
          @close-tab="handleCloseTab"
          @close-all="confirmCloseAll = true"
        />
        <div
          ref="stripRef"
          class="sp-strip"
          :class="{ 'fade-left': tabStrip.fadeLeft.value, 'fade-right': tabStrip.fadeRight.value }"
          role="tablist"
          :aria-label="tr('侧栏标签页', 'Sidebar tabs')"
          @wheel="onTabWheel"
          @scroll.passive="tabStrip.updateOverflow"
        >
          <Menu
            v-for="tab in tabs"
            :key="tab.id"
            context
            :items="tabContextMenu(tab)"
            @select="onTabContextAction($event, tab.id)"
          >
            <div
              class="sp-tab"
              :data-tab-id="tab.id"
              :class="{ active: tab.id === activeId, 'is-dragging': tabStrip.draggingId.value === tab.id }"
              :style="tabStrip.tabStyle(tab.id)"
              role="tab"
              :aria-selected="tab.id === activeId"
              :tabindex="tab.id === activeId ? 0 : -1"
              :title="tab.file?.elicitTitle || tab.file?.linked_path || tab.browserUrl || tabMeta(tab).label"
              @click="onTabClick(tab.id)"
              @mousedown="onTabMouseDown($event, tab.id)"
              @pointerdown="tabStrip.onTabPointerDown($event, tab.id)"
            >
              <FileTypeIcon
                v-if="tab.kind === 'file'"
                :name="tab.file?.name || tabMeta(tab).label"
                :mime="tab.file?.mime_type"
                :size="15"
                class="sp-tab-icon"
              />
              <Icon v-else :name="tabMeta(tab).icon" :size="15" class="sp-tab-icon" />
              <span class="sp-tab-label">{{ tabMeta(tab).label }}</span>
              <button
                type="button"
                class="sp-tab-close"
                :aria-label="tr('关闭标签页', 'Close tab')"
                @click.stop="handleCloseTab(tab.id)"
              >
                <Icon name="x" :size="12" />
              </button>
            </div>
          </Menu>
        </div>
        <button
          ref="newBtnRef"
          type="button"
          class="btn ghost icon-only sp-new-btn"
          :title="tr('新建标签页', 'New tab')"
          :aria-label="tr('新建标签页', 'New tab')"
          @click="handleOpenLauncher"
        >
          <Icon name="plus" />
        </button>
      </div>

      <!-- Mobile: Chrome-style swipeable active title pill (or switcher heading when switcher is open) -->
      <button
        v-else
        type="button"
        class="sp-mobile-title"
        data-sheet-drag-ignore
        @pointerdown="onTitlePointerDown"
        @pointermove="onTitlePointerMove"
        @pointerup="onTitlePointerEnd"
        @pointercancel="onTitlePointerCancel"
        @click="toggleSwitcher"
      >
        <div
          class="sp-mobile-title-inner"
          :style="swipeOffset && !switcherOpen ? { transform: `translateX(${swipeOffset}px)` } : undefined"
        >
          <template v-if="switcherOpen">
            <span class="sp-mobile-label">{{ tr('标签页', 'Tabs') }}</span>
          </template>
          <template v-else>
            <FileTypeIcon
              v-if="activeTab.kind === 'file'"
              :name="activeTab.file?.name || activeMeta.label"
              :mime="activeTab.file?.mime_type"
              :size="16"
              class="sp-tab-icon"
            />
            <Icon v-else :name="activeMeta.icon" :size="16" class="sp-tab-icon" />
            <span class="sp-mobile-label">{{ activeMeta.label }}</span>
          </template>
        </div>
      </button>
    </template>

    <template #actions>
      <div ref="panelHeaderActionsRef" class="sp-panel-actions" data-sheet-drag-ignore />
      <template v-if="mobile">
        <button
          type="button"
          class="btn ghost icon-only sp-mobile-btn"
          data-sheet-drag-ignore
          :aria-label="tr('新建标签页', 'New tab')"
          @click="handleOpenLauncher"
        >
          <Icon name="plus" :size="18" />
        </button>
        <button
          :aria-pressed="switcherOpen"
          type="button"
          class="btn ghost icon-only sp-mobile-btn sp-count-btn"
          data-sheet-drag-ignore
          :aria-label="tr(`所有标签页（${tabs.length}）`, `All tabs (${tabs.length})`)"
          @click="toggleSwitcher"
        >
          <span ref="countBoxRef" class="sp-count-box">{{ tabs.length > 99 ? '∞' : tabs.length }}</span>
        </button>
      </template>
    </template>

    <CloseTabsDialog
      :open="confirmCloseAll"
      :count="tabs.length"
      @close="confirmCloseAll = false"
      @confirm="closeAllFromSwitcher"
    />
    <div class="sp-stage" @keydown="onPaneKeydown">
      <!-- Mobile Tab Switcher Overlay (Chrome mobile style; header lives in IslandSidebar top bar) -->
      <section
        v-if="mobile && switcherOpen"
        :inert="!!morphing"
        ref="switcherRef"
        class="sp-switcher"
        :aria-label="tr('已打开的标签页', 'Open tabs')"
      >
        <TabSearchField v-model="tabQuery" @keydown.enter="submitSearch" />
        <div ref="switcherListRef" class="sp-switcher-list">
          <div
            v-for="tab in mobileTabs"
            :key="tab.id"
            :data-tab-id="tab.id"
            class="sp-switcher-card"
            :class="{
              active: tab.id === switcherActive,
              'tab-switcher-created': creating && tab.id === switcherActive,
              'is-dragging': switcherReorder.draggingId.value === tab.id,
            }"
            :style="switcherReorder.cardStyle(tab.id)"
            @pointerdown="switcherReorder.onCardPointerDown($event, tab.id)"
            @click="onSwitcherCardClick(tab.id)"
          >
            <FileTypeIcon v-if="tab.isFile" :name="tab.label" :mime="tab.mime" :size="18" class="sp-tab-icon" />
            <Icon v-else :name="tab.icon" :size="18" class="sp-tab-icon" />
            <div class="sp-switcher-text">
              <span class="sp-switcher-name">{{ tab.label }}</span>
              <small v-if="tab.sub" class="sp-switcher-sub">
                {{ tab.sub }}
              </small>
            </div>
            <button
              type="button"
              class="btn ghost icon-only sm sp-switcher-close"
              :aria-label="tr('关闭标签页', 'Close tab')"
              @click.stop="closeEntry(tab.id)"
            >
              <Icon name="x" :size="16" />
            </button>
          </div>
          <p v-if="!mobileTabs.length" class="tab-search-empty" role="status">
            {{ tr('没有匹配的标签页', 'No matching tabs') }}
          </p>
          <button v-if="!creating && !filtering" type="button" class="tab-switcher-add" @click="handleOpenLauncher">
            <Icon name="plus" :size="18" />
            <span>{{ tr('新标签页', 'New tab') }}</span>
          </button>
        </div>
        <TabCloseNotice ref="closeNotice" />
      </section>

      <!-- Active Tab Views wrapped in single-root .sp-active-layer for shared-element morphs -->
      <div
        v-if="everOpened"
        ref="frameRef"
        v-show="!(mobile && switcherOpen) || morphing !== null"
        class="sp-active-layer tab-page-frame"
        :class="{ 'is-morphing': morphing !== null }"
      >
        <div class="tab-page-content">
          <div v-if="activeTab.kind === 'launcher'" :key="activeTab.id" class="sp-panel-slot">
            <SessionLauncherTab
              v-model:query="launcherQueries[activeTab.id]"
              :session="session"
              :snapshot="snapshot"
              :mobile="mobile"
              :active="open && activeTab.kind === 'launcher' && (!switcherOpen || !!morphing)"
              :auto-focus="focusLauncherOnMount"
              :pinned-keys="pinnedKeys"
              @toggle-pin="emit('togglePin', $event)"
              @open-panel="handleOpenPanel"
              @open-file="(file, options) => handleOpenFile(file, undefined, options)"
            />
          </div>

          <div v-for="tab in openFileTabs" :key="tab.id" v-show="activeTab.id === tab.id" class="sp-panel-slot">
            <SessionFileTab
              :session="session"
              :file="tab.file!"
              :header-actions="
                mobile && open && activeTab.id === tab.id && !switcherOpen ? panelHeaderActionsRef : undefined
              "
              :elicit-enabled="snapshot?.descriptor?.tools?.elicit"
              :working-directory="snapshot?.descriptor?.cwd"
              :mobile="mobile"
              :active="open && activeTab.id === tab.id && (!switcherOpen || !!morphing)"
              :navigation="fileNavigations[tab.id]"
              @update-file="
                (patch) =>
                  tabStore.updateTab(tab.id, { file: { ...tab.file!, ...patch }, title: patch.name ?? tab.title })
              "
              @open-file="(file, options) => handleOpenFile(file, undefined, options)"
              @open-library="handleOpenPanel('library')"
              @mention="emit('mention', $event)"
            />
          </div>

          <!-- Opening in the background only inserts a locator. No hidden task polls,
             transcript subscriptions or full entry reads until the tab is visited. -->
          <div
            v-if="target && open && (!switcherOpen || morphing)"
            :key="session + ':' + activeId"
            class="sp-panel-slot sp-detail"
            data-keyboard-boundary
          >
            <GenerationDetail
              v-if="target.panel === 'context'"
              :session-id="session"
              :target="target"
              @back="leaveDetail"
            />
            <ReadOnlyTranscript v-else-if="target.panel === 'subagents'" :session="target.childId" />
            <SessionTasks
              v-else
              embedded
              standalone
              :mobile="mobile"
              :session="session"
              open
              command-tab="background"
              :selected-task-id="target.taskId"
              @navigate="handleOpenPanel"
              @close="leaveDetail"
            />
          </div>

          <div v-if="tabStore.hasKind('explorer')" v-show="activeTab.kind === 'explorer'" class="sp-panel-slot">
            <FileExplorer
              :key="session"
              :session="session"
              :working-directory="snapshot?.descriptor?.cwd"
              :active="open && activeTab.kind === 'explorer' && (!switcherOpen || !!morphing) && pageActive"
              @open-file="(file, options) => handleOpenFile(file, undefined, options)"
              @mention="emit('mention', $event)"
              @mention-directory="emit('mentionDirectory', $event)"
            />
          </div>

          <div v-if="hasLibraryTab" v-show="activeTab.kind === 'library'" class="sp-panel-slot">
            <SessionLibrary
              ref="libraryRef"
              :key="`library:${libraryOwner}`"
              embedded
              :header-actions="panelHeaderActionsRef"
              :session="libraryOwner"
              :elicit-enabled="libraryOwner === session && snapshot?.descriptor?.tools?.elicit"
              :mobile="mobile"
              :open="open && activeTab.kind === 'library' && (!switcherOpen || !!morphing)"
              :show-header-actions="open && activeTab.kind === 'library' && !switcherOpen"
              :entries="libraryOwner === session ? entries : []"
              :library-revision="libraryRevision"
              :pending-target="libraryTarget"
              @target-handled="emit('targetHandled', $event)"
              @open-file-tab="(file, options) => handleOpenFile(file, undefined, options)"
              @navigate="handleOpenPanel"
              @close="emit('close')"
              @mention="emit('mention', $event)"
            />
          </div>

          <div v-if="hasInfoTab" v-show="isInfoTab" class="sp-panel-slot">
            <InfoPane
              ref="infoRef"
              :key="`info:${session}`"
              sidebar
              embedded
              :open="open && isInfoTab && (!switcherOpen || !!morphing)"
              :initial-section="infoSection"
              :selection-model="selectionModel"
              :selection-effort="selectionEffort"
              :selection-busy="selectionBusy"
              @navigate="handleOpenPanel"
              @close="emit('close')"
            />
          </div>

          <div v-if="hasTasksTab" v-show="isTaskTab" class="sp-panel-slot">
            <SessionTasks
              ref="tasksRef"
              :key="`tasks:${session}`"
              embedded
              :header-actions="panelHeaderActionsRef"
              :show-header-actions="open && activeTab.kind === 'background' && !switcherOpen"
              :snapshot="snapshot?.id === session ? snapshot : null"
              :command-tab="taskCommandTab"
              :retain-children="tabStore.hasKind('subagents')"
              @list-active="emit('taskListActive', $event)"
              :selected-task-id="activeTaskId"
              :session="session"
              :open="open && isTaskTab && (!switcherOpen || !!morphing)"
              :active="open && isTaskTab && (!switcherOpen || !!morphing)"
              :mobile="mobile"
              @opening-child="emit('openingChild', $event)"
              @navigate="handleOpenPanel"
              @count="emit('taskCount', $event)"
              @close="emit('close')"
            />
          </div>

          <div v-if="hasElicitTab" v-show="activeTab.kind === 'elicit'" class="sp-panel-slot">
            <ElicitPane
              :key="`elicit:${session}`"
              :session="session"
              :enabled="snapshot?.descriptor?.tools?.elicit"
              :active="open && activeTab.kind === 'elicit' && !switcherOpen"
              @settings="handleOpenPanel('settings')"
            />
          </div>
          <div v-if="hasSideQuestionTab" v-show="activeTab.kind === 'side-question'" class="sp-panel-slot">
            <SessionSideQuestion
              :key="`side-question:${session}`"
              :session="session"
              :mobile="mobile"
              :active="open && activeTab.kind === 'side-question' && (!switcherOpen || !!morphing)"
              @open-external-link="(url) => handleOpenPanel('browser', { browserUrl: url })"
            />
          </div>

          <div v-if="hasBrowserTab" v-show="activeTab.kind === 'browser'" class="sp-panel-slot">
            <SessionBrowser
              :key="`browser:${session}`"
              embedded
              :session="session"
              :open="open && activeTab.kind === 'browser'"
              :occluded-by-host="switcherOpen || morphing !== null"
              :navigation="browserNavigation"
              :enabled="snapshot?.id === session && !!snapshot?.descriptor?.tools.browser"
              :mobile="mobile"
              @page-info="onBrowserPageInfo"
              @navigate="handleOpenPanel"
              @close="emit('close')"
            />
          </div>
        </div>
      </div>
    </div>
  </IslandSidebar>
</template>

<style scoped>
.sp-detail:has(.generation-detail) {
  padding: 12px;
}
.sp-desktop-bar {
  position: relative;
  display: flex;
  align-items: center;
  gap: 2px;
  width: 100%;
  min-width: 0;
}
.sp-strip {
  position: relative;
  flex: 0 1 auto;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 6px;
  padding-right: 4px;
  overflow-x: auto;
  scrollbar-width: none;
  touch-action: pan-x;
}
.sp-strip.fade-left {
  -webkit-mask-image: linear-gradient(to right, transparent 0, #000 28px, #000 100%);
  mask-image: linear-gradient(to right, transparent 0, #000 28px, #000 100%);
}
.sp-strip.fade-right {
  -webkit-mask-image: linear-gradient(to right, #000 0, #000 calc(100% - 28px), transparent 100%);
  mask-image: linear-gradient(to right, #000 0, #000 calc(100% - 28px), transparent 100%);
}
.sp-strip.fade-left.fade-right {
  -webkit-mask-image: linear-gradient(to right, transparent 0, #000 28px, #000 calc(100% - 28px), transparent 100%);
  mask-image: linear-gradient(to right, transparent 0, #000 28px, #000 calc(100% - 28px), transparent 100%);
}
.sp-strip::-webkit-scrollbar {
  display: none;
}
.sp-tab {
  position: relative;
  flex: 0 0 auto;
  max-width: 184px;
  height: 38px;
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 0 8px 0 13px;
  border-radius: 11px;
  color: var(--fg-muted);
  font: 400 13.5px/1.35 var(--font);
  cursor: pointer;
  user-select: none;
  transition:
    background var(--dur-fast),
    color var(--dur-fast);
}
.sp-strip > .sp-tab:only-child {
  flex-shrink: 1;
  min-width: 0;
}
.sp-strip > .sp-tab + .sp-tab::before,
.sp-strip > .sp-tab:last-of-type::after {
  content: '';
  position: absolute;
  top: 50%;
  width: 2px;
  height: 16px;
  transform: translateY(-50%);
  border-radius: 999px;
  background: var(--line-strong);
  pointer-events: none;
  transition: opacity var(--dur-fast);
}
.sp-strip > .sp-tab + .sp-tab::before {
  left: -4px;
}
.sp-strip > .sp-tab:last-of-type::after {
  right: -4px;
}
.sp-strip > .sp-tab.active::before,
.sp-strip > .sp-tab:hover::before,
.sp-strip > .sp-tab:focus-visible::before,
.sp-strip > .sp-tab.is-dragging::before,
.sp-strip > .sp-tab.active + .sp-tab::before,
.sp-strip > .sp-tab:hover + .sp-tab::before,
.sp-strip > .sp-tab:focus-visible + .sp-tab::before,
.sp-strip > .sp-tab.is-dragging + .sp-tab::before,
.sp-strip > .sp-tab.active::after,
.sp-strip > .sp-tab:hover::after,
.sp-strip > .sp-tab:focus-visible::after,
.sp-strip > .sp-tab.is-dragging::after,
.sp-desktop-bar:has(.sp-new-btn:hover) .sp-strip > .sp-tab:last-of-type::after {
  opacity: 0;
}
.sp-tab.is-dragging {
  z-index: 4;
  background: var(--bg-hover);
  color: var(--fg);
  box-shadow: 0 4px 14px color-mix(in srgb, #000 22%, transparent);
  cursor: grabbing;
  transition: none;
}
.sp-tab:hover {
  background: color-mix(in srgb, var(--bg-hover) 65%, transparent);
  color: var(--fg);
}
.sp-tab.active {
  background: var(--bg-hover);
  color: var(--fg);
  font-weight: 500;
}
.sp-tab-icon {
  flex: none;
}
.sp-tab-label {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.sp-tab-close {
  flex: none;
  width: 22px;
  height: 22px;
  padding: 0;
  border: 0;
  border-radius: 999px;
  background: transparent;
  color: var(--fg-subtle);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  opacity: 0;
  transition:
    opacity var(--dur-fast),
    background var(--dur-fast),
    color var(--dur-fast);
}
.sp-tab:hover .sp-tab-close,
.sp-tab.active .sp-tab-close,
.sp-tab-close:focus-visible {
  opacity: 1;
}
.sp-tab-close:hover {
  background: color-mix(in srgb, var(--fg) 14%, transparent);
  color: var(--fg);
}
.sp-new-btn {
  flex: none;
  width: 36px;
  height: 36px;
  min-height: 36px;
  border-radius: 10px;
}
.sp-new-btn :deep(.icon) {
  width: 17px;
  height: 17px;
}
.sp-panel-actions {
  display: inline-flex;
  align-items: center;
  gap: 2px;
}
.sp-panel-actions:empty {
  display: none;
}
.sp-panel-actions :deep(.btn.icon-only) {
  width: 36px;
  height: 36px;
  min-height: 36px;
  padding: 0;
  border-radius: 10px;
}
.sp-panel-actions :deep(.btn.icon-only .icon) {
  width: 17px;
  height: 17px;
}

/* Mobile Chrome-style header */
.sp-mobile-title {
  width: 100%;
  overflow: hidden;
  background: none;
  border: none;
  color: var(--fg);
  flex: 1;
  min-width: 0;
  min-height: 38px;
  display: flex;
  align-items: center;
  padding: 0 6px;
  border-radius: 10px;
  touch-action: pan-y;
  user-select: none;
  cursor: pointer;
}
.sp-mobile-title:active {
  background: var(--bg-hover);
}
.sp-mobile-title-inner {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  transition: transform 0.14s ease-out;
}
.sp-mobile-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font: 600 14.5px/1.3 var(--font);
  color: var(--fg);
}
.sp-mobile-btn {
  width: 36px;
  height: 36px;
  min-height: 36px;
}
.sp-mobile-btn :deep(.icon) {
  width: 18px;
  height: 18px;
}
.sp-switcher-clear.btn.ghost {
  color: var(--danger);
  margin-right: 8px;
}
.sp-count-btn[aria-pressed='true'] .sp-count-box {
  background: var(--accent);
  border-color: var(--accent);
  color: var(--accent-fg);
}
.sp-count-box {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 20px;
  height: 20px;
  padding: 0 4px;
  border: 1.7px solid currentColor;
  border-radius: 5.5px;
  font: 600 11px/1 var(--font);
  box-sizing: border-box;
}

.sp-stage {
  position: relative;
  flex: 1;
  min-height: 0;
  min-width: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border-top: 1px solid var(--line);
}
.sp-active-layer {
  flex: 1;
  min-height: 0;
  min-width: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: var(--bg);
}
.sp-panel-slot {
  flex: 1;
  min-height: 0;
  min-width: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

/* Mobile Tab Switcher Overlay */
.sp-switcher {
  position: absolute;
  inset: 0;
  z-index: 5;
  display: flex;
  flex-direction: column;
  background: var(--bg);
}
.sp-switcher-list {
  position: relative;
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 10px 12px max(12px, env(safe-area-inset-bottom));
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.sp-switcher-card {
  flex: none;
  min-height: 52px;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 8px 10px 8px 14px;
  border-radius: 12px;
  border: 1px solid var(--line);
  background: var(--bg-soft, var(--bg-elevated, var(--bg)));
  cursor: pointer;
}
.sp-switcher-card.active {
  --file-icon-color: currentColor;
  color: var(--accent);
  border-color: var(--accent);
  background: color-mix(in srgb, var(--accent) 10%, var(--bg));
}
.sp-switcher-card.is-dragging {
  position: relative;
  z-index: 4;
  border-color: var(--accent);
  box-shadow: 0 10px 24px color-mix(in srgb, #000 28%, transparent);
  cursor: grabbing;
}
:global(html.wish-tab-dragging),
:global(html.wish-tab-dragging *) {
  user-select: none !important;
  cursor: grabbing !important;
}
.sp-switcher-text {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.sp-switcher-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font: 500 14px/1.3 var(--font);
}
.sp-switcher-sub {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 11.5px;
  color: var(--fg-subtle);
}
.sp-switcher-close {
  flex: none;
  min-width: 36px;
  min-height: 36px;
}
</style>
