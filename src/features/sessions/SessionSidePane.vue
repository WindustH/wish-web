<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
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
import InfoPane from './InfoPane.vue';
import SessionBrowser from './SessionBrowser.vue';
import SessionTasks from './SessionTasks.vue';
import SessionLibrary from './SessionLibrary.vue';
import SessionLauncherTab from './SessionLauncherTab.vue';
import SessionFileTab from './SessionFileTab.vue';
import { hasDeviceBrowser, type SessionPanel } from './sidebarViews.ts';
import {
  tabMeta,
  useSidebarTabs,
  type FileTabNavigation,
  type SidebarFileData,
  type SidebarTab,
} from './sidebarTabs.ts';
import type { LibraryTarget } from './libraryTarget.ts';

const props = defineProps<{
  session: string;
  libraryOwner: string;
  open: boolean;
  mobile: boolean;
  snapshot?: SessionView | null;
  entries: EntryView[];
  libraryRevision: number;
  libraryTarget?: LibraryTarget;
  selectionModel?: string;
  selectionEffort?: string;
  selectionBusy?: boolean;
}>();

const emit = defineEmits<{
  close: [];
  openingChild: [id: string];
  taskCount: [count: number];
  mention: [files: StoredAttachmentReference[]];
  targetHandled: [request: number];
  activePanelChange: [panel: string];
}>();

const sessionRef = computed(() => props.session);
const tabStore = useSidebarTabs(sessionRef);
const { tabs, activeId, activeTab } = tabStore;

const stripRef = ref<HTMLElement>();
const switcherOpen = ref(false);
const everOpened = ref(props.open);
const fileNavigations = ref<Record<string, FileTabNavigation>>({});

const libraryRef = ref<InstanceType<typeof SessionLibrary>>();
const tasksRef = ref<InstanceType<typeof SessionTasks>>();

const pageActive = usePageActivity();

watch(
  () => props.open,
  (open) => {
    if (open) everOpened.value = true;
    else switcherOpen.value = false;
  },
  { immediate: true },
);
watch(
  () => props.session,
  () => {
    everOpened.value = props.open;
    switcherOpen.value = false;
    fileNavigations.value = {};
  },
);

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
    if (!open || mobile) return;
    await nextTick();
    const el = stripRef.value?.querySelector<HTMLElement>('.sp-tab.active');
    el?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  },
  { flush: 'post' },
);

const activeMeta = computed(() => tabMeta(activeTab.value));
const isInfoTab = computed(
  () => activeTab.value.kind === 'overview' || activeTab.value.kind === 'context' || activeTab.value.kind === 'settings',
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
  activeTab.value.kind === 'background' ||
  activeTab.value.kind === 'terminal' ||
  activeTab.value.kind === 'subagents'
    ? activeTab.value.kind
    : undefined,
);
const activeTaskId = computed(() => (activeTab.value.kind === 'background' ? activeTab.value.taskId : undefined));
const browserTab = computed(() => tabs.value.find((t) => t.kind === 'browser'));

// Keep open views mounted only while a matching tab exists in the tab bar
const hasInfoTab = computed(() =>
  tabs.value.some((t) => t.kind === 'overview' || t.kind === 'context' || t.kind === 'settings'),
);
const hasTasksTab = computed(() =>
  tabs.value.some((t) => t.kind === 'background' || t.kind === 'terminal' || t.kind === 'subagents'),
);
const hasLibraryTab = computed(() => tabs.value.some((t) => t.kind === 'library'));
const hasBrowserTab = computed(() => hasDeviceBrowser && tabs.value.some((t) => t.kind === 'browser'));
const openFileTabs = computed(() => tabs.value.filter((t) => t.kind === 'file' && t.file));

function handleOpenPanel(panel: SessionPanel, options?: { taskId?: string; browserUrl?: string }) {
  switcherOpen.value = false;
  tabStore.openPanel(panel, options);
}

function handleOpenFile(file: SidebarFileData, nav?: FileTabNavigation) {
  switcherOpen.value = false;
  const tab = tabStore.openFile(file);
  if (nav) {
    fileNavigations.value = { ...fileNavigations.value, [tab.id]: nav };
  }
}

function handleCloseTab(tabId: string) {
  const shouldClosePane = tabStore.closeTab(tabId);
  if (fileNavigations.value[tabId]) {
    const next = { ...fileNavigations.value };
    delete next[tabId];
    fileNavigations.value = next;
  }
  if (shouldClosePane) {
    switcherOpen.value = false;
    emit('close');
  }
}

function handleOpenLauncher() {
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
    { key: 'close-all', icon: 'trash-2', label: tr('关闭全部标签页', 'Close all tabs') },
  ];
}

function onTabContextAction(key: string, tabId: string) {
  if (key === 'close') handleCloseTab(tabId);
  else if (key === 'close-others') tabStore.closeOtherTabs(tabId);
  else if (key === 'close-right') tabStore.closeTabsToRight(tabId);
  else if (key === 'close-all') tabStore.closeAllTabs();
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
  if (!props.mobile || tabs.value.length <= 1) return;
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
    switcherOpen.value = false;
    return;
  }
  if (activeTab.value.kind === 'library' && libraryRef.value?.goBack()) return;
  if (isTaskTab.value && tasksRef.value?.goBack()) return;
  emit('close');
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
    @back="handleBack"
  >
    <template #title>
      <!-- Desktop / Tablet: Antigravity-style horizontal tab strip -->
      <div v-if="!mobile" class="sp-desktop-bar" data-sheet-drag-ignore @keydown="onPaneKeydown">
        <div
          ref="stripRef"
          class="sp-strip"
          role="tablist"
          :aria-label="tr('侧栏标签页', 'Sidebar tabs')"
          @wheel="onTabWheel"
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
              :class="{ active: tab.id === activeId }"
              role="tab"
              :aria-selected="tab.id === activeId"
              :tabindex="tab.id === activeId ? 0 : -1"
              :title="tab.file?.linked_path || tab.browserUrl || tabMeta(tab).label"
              @click="tabStore.activate(tab.id)"
              @mousedown="onTabMouseDown($event, tab.id)"
            >
              <FileTypeIcon
                v-if="tab.kind === 'file'"
                :name="tabMeta(tab).label"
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
          type="button"
          class="btn ghost icon-only sp-new-btn"
          :title="tr('新建标签页', 'New tab')"
          :aria-label="tr('新建标签页', 'New tab')"
          @click="handleOpenLauncher"
        >
          <Icon name="plus" />
        </button>
      </div>

      <!-- Mobile: Chrome-style swipeable active title pill -->
      <div
        v-else
        class="sp-mobile-title"
        data-sheet-drag-ignore
        @pointerdown="onTitlePointerDown"
        @pointermove="onTitlePointerMove"
        @pointerup="onTitlePointerEnd"
        @pointercancel="onTitlePointerCancel"
        @click="switcherOpen = !switcherOpen"
      >
        <div
          class="sp-mobile-title-inner"
          :style="swipeOffset ? { transform: `translateX(${swipeOffset}px)` } : undefined"
        >
          <FileTypeIcon
            v-if="activeTab.kind === 'file'"
            :name="activeMeta.label"
            :mime="activeTab.file?.mime_type"
            :size="16"
            class="sp-tab-icon"
          />
          <Icon v-else :name="activeMeta.icon" :size="16" class="sp-tab-icon" />
          <span class="sp-mobile-label">{{ activeMeta.label }}</span>
        </div>
      </div>
    </template>

    <template #actions>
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
          type="button"
          class="btn ghost icon-only sp-mobile-btn sp-count-btn"
          :class="{ active: switcherOpen }"
          data-sheet-drag-ignore
          :aria-label="tr(`所有标签页（${tabs.length}）`, `All tabs (${tabs.length})`)"
          :aria-pressed="switcherOpen"
          @click="switcherOpen = !switcherOpen"
        >
          <span class="sp-count-box">{{ tabs.length > 99 ? '∞' : tabs.length }}</span>
        </button>
      </template>
    </template>

    <div class="sp-stage" @keydown="onPaneKeydown">
      <!-- Mobile Tab Switcher Overlay (Chrome mobile style) -->
      <section v-if="mobile && switcherOpen" class="sp-switcher" :aria-label="tr('已打开的标签页', 'Open tabs')">
        <header class="sp-switcher-head">
          <strong>{{ tr(`标签页（${tabs.length}）`, `Tabs (${tabs.length})`) }}</strong>
          <div class="sp-switcher-head-actions">
            <button
              v-if="tabs.length > 1 || activeTab.kind !== 'launcher'"
              type="button"
              class="btn ghost sm"
              @click="
                tabStore.closeAllTabs();
                switcherOpen = false;
              "
            >
              {{ tr('全部关闭', 'Close all') }}
            </button>
            <button type="button" class="btn ghost sm" @click="switcherOpen = false">
              {{ tr('完成', 'Done') }}
            </button>
          </div>
        </header>
        <div class="sp-switcher-list">
          <div
            v-for="tab in tabs"
            :key="tab.id"
            class="sp-switcher-card"
            :class="{ active: tab.id === activeId }"
            @click="
              tabStore.activate(tab.id);
              switcherOpen = false;
            "
          >
            <FileTypeIcon
              v-if="tab.kind === 'file'"
              :name="tabMeta(tab).label"
              :mime="tab.file?.mime_type"
              :size="18"
              class="sp-tab-icon"
            />
            <Icon v-else :name="tabMeta(tab).icon" :size="18" class="sp-tab-icon" />
            <div class="sp-switcher-text">
              <span class="sp-switcher-name">{{ tabMeta(tab).label }}</span>
              <small v-if="tab.file?.linked_path || tab.browserUrl" class="sp-switcher-sub">
                {{ tab.file?.linked_path || tab.browserUrl }}
              </small>
            </div>
            <button
              type="button"
              class="btn ghost icon-only sm sp-switcher-close"
              :aria-label="tr('关闭标签页', 'Close tab')"
              @click.stop="handleCloseTab(tab.id)"
            >
              <Icon name="x" :size="16" />
            </button>
          </div>
        </div>
        <div class="sp-switcher-foot">
          <button type="button" class="btn sp-switcher-new" @click="handleOpenLauncher">
            <Icon name="plus" :size="16" />
            <span>{{ tr('新建标签页', 'New Tab') }}</span>
          </button>
        </div>
      </section>

      <!-- Active Tab Views wrapped in single-root .sp-panel-slot so v-show never leaks multi-root components -->
      <template v-if="everOpened">
        <div v-if="activeTab.kind === 'launcher'" v-show="!(mobile && switcherOpen)" class="sp-panel-slot">
        <SessionLauncherTab
          :session="session"
          :snapshot="snapshot"
          :mobile="mobile"
          :active="open && activeTab.kind === 'launcher' && !switcherOpen"
          @open-panel="handleOpenPanel"
          @open-file="(file) => handleOpenFile(file)"
        />
      </div>

      <div
        v-for="tab in openFileTabs"
        :key="tab.id"
        v-show="activeTab.id === tab.id && !(mobile && switcherOpen)"
        class="sp-panel-slot"
      >
        <SessionFileTab
          :session="session"
          :file="tab.file!"
          :working-directory="snapshot?.descriptor?.cwd"
          :mobile="mobile"
          :active="open && activeTab.id === tab.id && !switcherOpen"
          :navigation="fileNavigations[tab.id]"
          @update-file="(patch) => tabStore.updateTab(tab.id, { file: { ...tab.file!, ...patch }, title: patch.name ?? tab.title })"
          @open-file="(file) => handleOpenFile(file)"
          @open-library="handleOpenPanel('library')"
          @mention="emit('mention', $event)"
        />
      </div>

      <div
        v-if="hasLibraryTab"
        v-show="activeTab.kind === 'library' && !(mobile && switcherOpen)"
        class="sp-panel-slot"
      >
        <SessionLibrary
          ref="libraryRef"
          :key="`library:${libraryOwner}`"
          embedded
          :session="libraryOwner"
          :mobile="mobile"
          :open="open && activeTab.kind === 'library' && !switcherOpen"
          :entries="libraryOwner === session ? entries : []"
          :library-revision="libraryRevision"
          :pending-target="libraryTarget"
          @target-handled="emit('targetHandled', $event)"
          @open-file-tab="(file) => handleOpenFile(file)"
          @navigate="handleOpenPanel"
          @close="emit('close')"
          @mention="emit('mention', $event)"
        />
      </div>

      <div v-if="hasInfoTab" v-show="isInfoTab && !(mobile && switcherOpen)" class="sp-panel-slot">
        <InfoPane
          :key="`info:${session}`"
          sidebar
          embedded
          :open="open && isInfoTab && !switcherOpen"
          :initial-section="infoSection"
          :selection-model="selectionModel"
          :selection-effort="selectionEffort"
          :selection-busy="selectionBusy"
          @navigate="handleOpenPanel"
          @close="emit('close')"
        />
      </div>

      <div v-if="hasTasksTab" v-show="isTaskTab && !(mobile && switcherOpen)" class="sp-panel-slot">
        <SessionTasks
          ref="tasksRef"
          :key="`tasks:${session}`"
          embedded
          :snapshot="snapshot?.id === session ? snapshot : null"
          :command-tab="taskCommandTab"
          :selected-task-id="activeTaskId"
          :session="session"
          :open="open && isTaskTab && !switcherOpen"
          :active="open && isTaskTab && !switcherOpen"
          :mobile="mobile"
          @opening-child="emit('openingChild', $event)"
          @navigate="handleOpenPanel"
          @count="emit('taskCount', $event)"
          @close="emit('close')"
        />
      </div>

      <div
        v-if="hasBrowserTab"
        v-show="activeTab.kind === 'browser' && !(mobile && switcherOpen)"
        class="sp-panel-slot"
      >
        <SessionBrowser
          :key="`browser:${session}`"
          embedded
          :session="session"
          :open="open && activeTab.kind === 'browser'"
          :occluded-by-host="switcherOpen"
          :initial-url="browserTab?.browserUrl"
          :enabled="snapshot?.id === session && !!snapshot?.descriptor?.tools.browser"
          :mobile="mobile"
          @page-info="onBrowserPageInfo"
          @navigate="handleOpenPanel"
          @close="emit('close')"
        />
      </div>
      </template>
    </div>
  </IslandSidebar>
</template>

<style scoped>
.sp-desktop-bar {
  display: flex;
  align-items: center;
  gap: 4px;
  width: 100%;
  min-width: 0;
}
.sp-strip {
  flex: 0 1 auto;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 2px;
  overflow-x: auto;
  scrollbar-width: none;
  touch-action: pan-x;
}
.sp-strip::-webkit-scrollbar {
  display: none;
}
.sp-tab {
  flex: 0 0 auto;
  max-width: 176px;
  height: 32px;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 0 6px 0 11px;
  border-radius: 999px;
  color: var(--fg-muted);
  font: 400 13px/1 var(--font);
  cursor: pointer;
  user-select: none;
  transition: background var(--dur-fast), color var(--dur-fast);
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
  width: 20px;
  height: 20px;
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
  transition: opacity var(--dur-fast), background var(--dur-fast), color var(--dur-fast);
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
  width: 32px;
  height: 32px;
  min-height: 32px;
  border-radius: 999px;
}
.sp-new-btn :deep(.icon) {
  width: 16px;
  height: 16px;
}

/* Mobile Chrome-style header */
.sp-mobile-title {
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
.sp-count-btn.active .sp-count-box {
  background: var(--accent);
  border-color: var(--accent);
  color: var(--bg);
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
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  background: var(--bg);
}
.sp-switcher-head {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 14px;
  border-bottom: 1px solid var(--line);
  font-size: 13.5px;
}
.sp-switcher-head-actions {
  display: flex;
  align-items: center;
  gap: 4px;
}
.sp-switcher-list {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.sp-switcher-card {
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
  border-color: var(--accent);
  background: color-mix(in srgb, var(--accent) 10%, var(--bg));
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
  color: var(--fg);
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
.sp-switcher-foot {
  flex: none;
  padding: 10px 12px max(12px, env(safe-area-inset-bottom));
  border-top: 1px solid var(--line);
}
.sp-switcher-new {
  width: 100%;
  min-height: 44px;
  justify-content: center;
  gap: 8px;
}
</style>
