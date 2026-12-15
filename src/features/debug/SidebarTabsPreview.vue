<script setup lang="ts">
import { useTemplateRef, computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { tr } from '../../core/i18n/tr.ts';
import Icon from '../../ui/components/Icon.vue';
import FileTypeIcon from '../../ui/components/FileTypeIcon.vue';
import Modal from '../../ui/components/Modal.vue';
import {
  captureSwitcherListSnapshot,
  captureTabStripSnapshot,
  playSwitcherListDiff,
  playTabStripDiff,
  prefersReducedMotion,
} from '../sessions/sidebarTabAnimations.ts';
import SidebarTabSearch from '../sessions/SidebarTabSearch.vue';
import TabSearchField from '../sessions/TabSearchField.vue';
import TabCloseNotice from '../sessions/TabCloseNotice.vue';
import CloseTabsDialog from '../sessions/CloseTabsDialog.vue';
import { useTabSwitcher } from '../sessions/useTabSwitcher.ts';
import { useSwitcherReorder, useTabStrip } from '../sessions/useTabStrip.ts';

export type SidebarPreviewMode =
  | 'sidebar-workspace'
  | 'sidebar-file-code'
  | 'sidebar-file-markdown'
  | 'sidebar-file-pdf'
  | 'sidebar-file-image'
  | 'sidebar-file-media'
  | 'sidebar-file-website'
  | 'sidebar-file-binary';

interface MockTab {
  id: string;
  kind:
    | 'launcher'
    | 'browser'
    | 'library'
    | 'terminal'
    | 'background'
    | 'overview'
    | 'context'
    | 'settings'
    | 'subagents'
    | 'file-code'
    | 'file-markdown'
    | 'file-pdf'
    | 'file-image'
    | 'file-video'
    | 'file-audio'
    | 'file-website'
    | 'file-binary';
  label: string;
  icon: string;
  mime?: string;
  sub?: string;
}

const props = defineProps<{
  mode: SidebarPreviewMode;
  placement: 'desktop' | 'mobile';
}>();

const isMobile = computed(() => props.placement === 'mobile');

function initialTabsFor(mode: SidebarPreviewMode): { tabs: MockTab[]; active: string } {
  const allPanelTabs: MockTab[] = [
    { id: 'launcher', kind: 'launcher', label: tr('新标签页', 'New Tab'), icon: 'plus' },
    {
      id: 'code',
      kind: 'file-code',
      label: 'AccountDialog.vue',
      icon: 'file',
      sub: '/home/windy/repo/wish/wish-web/src/features/account/AccountDialog.vue',
    },
    {
      id: 'browser',
      kind: 'browser',
      label: 'Google',
      icon: 'browser',
      sub: 'https://www.google.com/',
    },
    { id: 'library', kind: 'library', label: tr('文件库', 'Library'), icon: 'library' },
    { id: 'terminal', kind: 'terminal', label: tr('终端', 'Terminal'), icon: 'terminal' },
    { id: 'background', kind: 'background', label: tr('后台任务', 'Background tasks'), icon: 'briefcase' },
    { id: 'context', kind: 'context', label: tr('上下文', 'Context'), icon: 'context' },
    { id: 'overview', kind: 'overview', label: tr('概览', 'Overview'), icon: 'info' },
    { id: 'settings', kind: 'settings', label: tr('会话设置', 'Session settings'), icon: 'tune' },
    { id: 'subagents', kind: 'subagents', label: tr('子会话', 'Subagents'), icon: 'subagent' },
  ];

  const fileTabs: Record<string, MockTab> = {
    'sidebar-file-code': {
      id: 'code',
      kind: 'file-code',
      label: 'AccountDialog.vue',
      icon: 'file',
      sub: '/home/windy/repo/wish/wish-web/src/features/account/AccountDialog.vue',
    },
    'sidebar-file-markdown': {
      id: 'md',
      kind: 'file-markdown',
      label: 'architecture.md',
      icon: 'file',
      sub: '/home/windy/repo/wish/docs/architecture.md',
    },
    'sidebar-file-pdf': {
      id: 'pdf',
      kind: 'file-pdf',
      label: 'attention-summary.pdf',
      icon: 'file-pdf',
      mime: 'application/pdf',
      sub: '/home/windy/repo/wish/papers/attention-summary.pdf',
    },
    'sidebar-file-image': {
      id: 'img',
      kind: 'file-image',
      label: 'architecture-diagram.png',
      icon: 'image',
      mime: 'image/png',
      sub: '/home/windy/repo/wish/assets/architecture-diagram.png',
    },
    'sidebar-file-media': {
      id: 'video',
      kind: 'file-video',
      label: 'demo-capture.mp4',
      icon: 'video',
      mime: 'video/mp4',
      sub: '/home/windy/repo/wish/recordings/demo-capture.mp4',
    },
    'sidebar-file-website': {
      id: 'web',
      kind: 'file-website',
      label: 'Vite Dev Preview',
      icon: 'globe',
      mime: 'application/vnd.wish.website',
      sub: 'http://localhost:5173/demo',
    },
    'sidebar-file-binary': {
      id: 'bin',
      kind: 'file-binary',
      label: 'release-bundle.tar.gz',
      icon: 'file',
      mime: 'application/gzip',
      sub: tr('文件库 / 归档 / release-bundle.tar.gz', 'Library / Archives / release-bundle.tar.gz'),
    },
  };

  if (mode === 'sidebar-workspace') {
    return { tabs: allPanelTabs, active: 'launcher' };
  }
  if (mode === 'sidebar-file-media') {
    const audioTab: MockTab = {
      id: 'audio',
      kind: 'file-audio',
      label: 'voice-note.m4a',
      icon: 'audio',
      sub: '/home/windy/repo/wish/recordings/voice-note.m4a',
    };
    return {
      tabs: [
        fileTabs['sidebar-file-media'],
        audioTab,
        { id: 'library', kind: 'library', label: tr('文件库', 'Library'), icon: 'library' },
      ],
      active: 'video',
    };
  }
  const primary = fileTabs[mode] ?? fileTabs['sidebar-file-code'];
  return {
    tabs: [
      {
        id: 'other',
        kind: 'file-code',
        label: 'projections.ts',
        icon: 'file',
        sub: '/home/windy/repo/wish/wish-web/src/core/api/projections.ts',
      },
      primary,
      { id: 'browser', kind: 'browser', label: 'Google', icon: 'browser', sub: 'https://www.google.com/' },
    ],
    active: primary.id,
  };
}

const tabs = ref<MockTab[]>([]);
const activeId = ref('');
const searchItems = computed(() => tabs.value.map((tab) => ({ ...tab, isFile: isFileKind(tab.kind) })));
const browserLoading = ref(true);
const browserUrl = ref('https://www.google.com/');
const browserFocused = ref(false);
const mdMode = ref<'rendered' | 'source'>('rendered');
const breadcrumbMenuOpen = ref(false);
const activeBreadcrumbIndex = ref(-1);
const launcherQueries = ref<Record<string, string>>({});

const desktopLeftRef = ref<HTMLElement>();
const stripRef = ref<HTMLElement>();
const newBtnRef = ref<HTMLElement>();
const countBoxRef = ref<HTMLElement>();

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
} = useTabSwitcher(
  () => isMobile.value,
  activeId,
  searchItems,
  (id) => {
    activeId.value = id;
    breadcrumbMenuOpen.value = false;
  },
);

watch(
  () => props.mode,
  (mode) => {
    resetMorph();
    const init = initialTabsFor(mode);
    tabs.value = init.tabs;
    activeId.value = init.active;
    switcherOpen.value = false;
    breadcrumbMenuOpen.value = false;
    activeBreadcrumbIndex.value = -1;
    launcherQueries.value = {};
  },
  { immediate: true },
);

watch(isMobile, () => {
  resetMorph();
  switcherOpen.value = false;
  breadcrumbMenuOpen.value = false;
});

function movePreviewTab(tabId: string, toIndex: number) {
  const list = [...tabs.value];
  const fromIndex = list.findIndex((t) => t.id === tabId);
  if (fromIndex < 0) return;
  const clamped = Math.max(0, Math.min(list.length - 1, toIndex));
  if (fromIndex === clamped) return;
  const [moved] = list.splice(fromIndex, 1);
  list.splice(clamped, 0, moved);
  tabs.value = list;
}

const tabStrip = useTabStrip({
  stripRef,
  barRef: desktopLeftRef,
  itemCount: () => tabs.value.length,
  watchKey: () => `${props.mode}:${isMobile.value}:${tabs.value.map((t) => `${t.id}:${t.label}`).join('|')}`,
  onMove: movePreviewTab,
  onActivate: (tabId) => {
    activeId.value = tabId;
    breadcrumbMenuOpen.value = false;
  },
});

const closeNotice = useTemplateRef<InstanceType<typeof TabCloseNotice>>('closeNotice');
const switcherReorder = useSwitcherReorder({
  onDismiss: closeEntry,
  listRef: switcherListRef,
  canReorder: () => !filtering.value && tabs.value.length > 1,
  onMove: movePreviewTab,
});

function onPreviewTabWheel(event: WheelEvent) {
  const el = stripRef.value;
  if (!el) return;
  if (Math.abs(event.deltaY) > Math.abs(event.deltaX)) {
    event.preventDefault();
    el.scrollLeft += event.deltaY;
  }
}

function onPreviewTabClick(tabId: string) {
  if (tabStrip.shouldIgnoreClick()) return;
  activate(tabId);
}

function onPreviewCardClick(tabId: string) {
  if (switcherReorder.shouldIgnoreClick()) return;
  void closeSwitcherTo(tabId);
}

const tabIds = computed(() => tabs.value.map((t) => t.id));
let lastMode = props.mode;
watch(
  tabIds,
  (nextIds, prevIds) => {
    const sameMode = lastMode === props.mode;
    lastMode = props.mode;
    if (!sameMode || !prevIds) return;
    if (
      tabStrip.isReordering.value ||
      tabStrip.draggingId.value ||
      switcherReorder.isReordering.value ||
      switcherReorder.draggingId.value
    )
      return;
    if (nextIds.length === prevIds.length && nextIds.every((id, i) => id === prevIds[i])) return;
    if (!isMobile.value) {
      const snap = captureTabStripSnapshot(desktopLeftRef.value, stripRef.value, prevIds, nextIds, newBtnRef.value);
      void nextTick(() => {
        playTabStripDiff(desktopLeftRef.value, stripRef.value, snap, newBtnRef.value);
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

const activeTab = computed(() => tabs.value.find((t) => t.id === activeId.value) ?? tabs.value[0]);

watch(activeId, async () => {
  await nextTick();
  stripRef.value?.querySelector('.stp-tab.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
});
function activate(id: string) {
  if (switcherOpen.value) {
    void closeSwitcherTo(id);
    return;
  }
  activeId.value = id;
  breadcrumbMenuOpen.value = false;
}

function closeEntry(id: string) {
  const index = tabs.value.findIndex((t) => t.id === id);
  const tab = tabs.value[index];
  if (!tab || morphing.value || confirmCloseAll.value) return false;
  const selected = id === activeId.value;
  const last = tabs.value.length === 1;
  const query = launcherQueries.value[id];
  closeTab(id);
  const fallback = last ? activeId.value : undefined;
  closeNotice.value?.show(tab.label, () => {
    if (tabs.value.some((t) => t.id === id)) return;
    if (fallback) {
      tabs.value = tabs.value.filter((t) => t.id !== fallback);
      delete launcherQueries.value[fallback];
    }
    if (query) launcherQueries.value[id] = query;
    tabs.value.splice(index, 0, tab);
    if (selected) activeId.value = id;
  });
  return true;
}
let nextLauncher = 0;
function makeLauncher(): MockTab {
  return { id: `new-${++nextLauncher}`, kind: 'launcher', label: tr('新标签页', 'New Tab'), icon: 'plus' };
}
function resetLauncher() {
  const item = makeLauncher();
  tabs.value = [item];
  activeId.value = item.id;
  launcherQueries.value = {};
}
function closeTab(id: string) {
  const idx = tabs.value.findIndex((t) => t.id === id);
  if (idx < 0) return;
  if (tabs.value.length === 1) return resetLauncher();
  delete launcherQueries.value[id];
  tabs.value = tabs.value.filter((t) => t.id !== id);
  if (activeId.value === id) {
    activeId.value = tabs.value[Math.min(idx, tabs.value.length - 1)].id;
  }
}

const confirmCloseAll = ref(false);
watch([switcherOpen, () => tabIds.value.join('|'), isMobile, () => props.mode], () => {
  confirmCloseAll.value = false;
});
function closeAllFromSwitcher() {
  if (!confirmCloseAll.value) return;
  confirmCloseAll.value = false;
  resetLauncher();
  void closeSwitcherTo(undefined, 'reset');
}
function openLauncher() {
  const target = makeLauncher();
  tabs.value = [...tabs.value, target];
  if (switcherOpen.value) void closeSwitcherTo(target.id, 'add-row');
  else activate(target.id);
}

const mockBreadcrumb = computed(() => {
  const k = activeTab.value?.kind;
  if (k === 'file-code') return ['wish', 'wish-web', 'src', 'features', 'account', activeTab.value.label];
  if (k === 'file-markdown') return ['wish', 'docs', 'architecture.md'];
  if (k === 'file-pdf') return ['wish', 'papers', 'attention-summary.pdf'];
  if (k === 'file-image') return ['wish', 'assets', 'architecture-diagram.png'];
  if (k === 'file-video') return ['wish', 'recordings', 'demo-capture.mp4'];
  if (k === 'file-audio') return ['wish', 'recordings', 'voice-note.m4a'];
  if (k === 'file-website') return [tr('文件库', 'Library'), 'Vite Dev Preview'];
  if (k === 'file-binary') return [tr('文件库', 'Library'), tr('归档', 'Archives'), 'release-bundle.tar.gz'];
  return [];
});

const previewFbNavRef = ref<HTMLElement>();
const fbFadeLeft = ref(false);
const fbFadeRight = ref(false);
let fbPinnedRight = true;
let fbResizeObserver: ResizeObserver | undefined;

function updateFbOverflow() {
  const el = previewFbNavRef.value;
  if (!el) {
    fbFadeLeft.value = false;
    fbFadeRight.value = false;
    return;
  }
  const maxScroll = el.scrollWidth - el.clientWidth;
  if (maxScroll <= 1) {
    fbFadeLeft.value = false;
    fbFadeRight.value = false;
    return;
  }
  fbFadeLeft.value = el.scrollLeft > 1;
  fbFadeRight.value = el.scrollLeft < maxScroll - 1;
}

function scrollFbToRight() {
  const el = previewFbNavRef.value;
  if (!el) return;
  el.scrollLeft = Math.max(0, el.scrollWidth - el.clientWidth);
  updateFbOverflow();
}

function onPreviewFbScroll() {
  const el = previewFbNavRef.value;
  if (!el) return;
  const maxScroll = el.scrollWidth - el.clientWidth;
  fbPinnedRight = maxScroll <= 1 || el.scrollLeft >= maxScroll - 2;
  updateFbOverflow();
}

function onPreviewFbWheel(event: WheelEvent) {
  const el = previewFbNavRef.value;
  if (!el || el.scrollWidth <= el.clientWidth + 1) return;
  if (Math.abs(event.deltaY) > Math.abs(event.deltaX)) {
    event.preventDefault();
    el.scrollLeft += event.deltaY;
    onPreviewFbScroll();
  }
}

watch(
  previewFbNavRef,
  (el) => {
    fbResizeObserver?.disconnect();
    fbResizeObserver = undefined;
    if (!el) {
      fbFadeLeft.value = false;
      fbFadeRight.value = false;
      return;
    }
    fbResizeObserver = new ResizeObserver(() => {
      if (fbPinnedRight) scrollFbToRight();
      else updateFbOverflow();
    });
    fbResizeObserver.observe(el);
    void nextTick(() => {
      if (fbPinnedRight) scrollFbToRight();
      else updateFbOverflow();
    });
  },
  { immediate: true, flush: 'post' },
);

watch(
  [mockBreadcrumb, isMobile],
  async () => {
    fbPinnedRight = true;
    await nextTick();
    scrollFbToRight();
  },
  { immediate: true, flush: 'post' },
);

onBeforeUnmount(() => {
  fbResizeObserver?.disconnect();
});

const mockDirEntries = {
  dirs: ['account', 'connection', 'data', 'debug'],
  files: ['AccountDialog.vue', 'AccountStatus.vue', 'AccountView.vue', 'accountState.ts', 'useAccountStates.ts'],
};

const codeLines = [
  '<script setup lang="ts">',
  '// Account status as a window or mobile page.',
  "import { watch } from 'vue';",
  "import Modal from '../../ui/components/Modal.vue';",
  "import { useIsMobile } from '../../ui/composables/useMedia.ts';",
  "import Icon from '../../ui/components/Icon.vue';",
  "import { tr } from '../../core/i18n/tr.ts';",
  '',
  'const isMobile = useIsMobile();',
  'const props = defineProps<{ open: boolean }>();',
  'const emit = defineEmits<{ close: [] }>();',
  '<' + '/script>',
];

const previewSvgDataUrl =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="520" height="280" viewBox="0 0 520 280">
      <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#1e293b"/><stop offset="100%" stop-color="#0f172a"/></linearGradient></defs>
      <rect width="520" height="280" rx="14" fill="url(#g)"/>
      <rect x="34" y="42" width="132" height="72" rx="10" fill="#1d4ed8" fill-opacity="0.28" stroke="#60a5fa" stroke-width="1.5"/>
      <text x="100" y="76" fill="#e2e8f0" font-size="13" text-anchor="middle" font-family="sans-serif">SessionSidePane</text>
      <text x="100" y="96" fill="#94a3b8" font-size="11" text-anchor="middle" font-family="sans-serif">Unified Tabs</text>
      <rect x="200" y="42" width="132" height="72" rx="10" fill="#0f766e" fill-opacity="0.28" stroke="#2dd4bf" stroke-width="1.5"/>
      <text x="266" y="76" fill="#e2e8f0" font-size="13" text-anchor="middle" font-family="sans-serif">FileBreadcrumb</text>
      <text x="266" y="96" fill="#94a3b8" font-size="11" text-anchor="middle" font-family="sans-serif">Dir Tree Picker</text>
      <rect x="366" y="42" width="120" height="72" rx="10" fill="#9a3412" fill-opacity="0.28" stroke="#fb923c" stroke-width="1.5"/>
      <text x="426" y="76" fill="#e2e8f0" font-size="13" text-anchor="middle" font-family="sans-serif">BrowserBar</text>
      <text x="426" y="96" fill="#94a3b8" font-size="11" text-anchor="middle" font-family="sans-serif">Pill + Progress</text>
      <path d="M166 78 H200 M332 78 H366" stroke="#64748b" stroke-width="1.5" stroke-dasharray="4 3"/>
      <rect x="34" y="152" width="452" height="86" rx="10" fill="#0b1220" stroke="#334155"/>
      <text x="260" y="192" fill="#cbd5e1" font-size="13" text-anchor="middle" font-family="sans-serif">Desktop Tab Strip  ·  Mobile Chrome Swipe &amp; [N] Switcher</text>
      <text x="260" y="214" fill="#64748b" font-size="11" text-anchor="middle" font-family="sans-serif">Offline Style Preview Fixture · 520 × 280</text>
    </svg>`,
  );

function toggleBreadcrumb(idx: number) {
  if (breadcrumbMenuOpen.value && activeBreadcrumbIndex.value === idx) {
    breadcrumbMenuOpen.value = false;
    activeBreadcrumbIndex.value = -1;
  } else {
    activeBreadcrumbIndex.value = idx;
    breadcrumbMenuOpen.value = true;
  }
}

function isFileKind(kind: MockTab['kind']) {
  return kind.startsWith('file-');
}
</script>

<template>
  <div class="stp-frame" :class="isMobile ? 'is-mobile' : 'is-desktop'">
    <!-- Mobile Sheet Handle -->
    <div v-if="isMobile" class="stp-sheet-handle"><span /></div>

    <!-- Top Tab Header -->
    <header class="stp-header">
      <template v-if="!isMobile">
        <div ref="desktopLeftRef" class="stp-desktop-left">
          <SidebarTabSearch :items="searchItems" :active-id="activeId" @activate="activate" @close-tab="closeTab" />
          <div
            ref="stripRef"
            class="stp-strip"
            :class="{ 'fade-left': tabStrip.fadeLeft.value, 'fade-right': tabStrip.fadeRight.value }"
            role="tablist"
            @wheel="onPreviewTabWheel"
            @scroll.passive="tabStrip.updateOverflow"
          >
            <div
              v-for="tab in tabs"
              :key="tab.id"
              :data-tab-id="tab.id"
              class="stp-tab"
              :class="{ active: tab.id === activeId, 'is-dragging': tabStrip.draggingId.value === tab.id }"
              :style="tabStrip.tabStyle(tab.id)"
              role="tab"
              :aria-selected="tab.id === activeId"
              @pointerdown="tabStrip.onTabPointerDown($event, tab.id)"
              @click="onPreviewTabClick(tab.id)"
            >
              <FileTypeIcon
                v-if="isFileKind(tab.kind)"
                :name="tab.label"
                :mime="tab.mime"
                :size="15"
                class="stp-icon"
              />
              <Icon v-else :name="tab.icon" :size="14" class="stp-icon" />
              <span class="stp-tab-label">{{ tab.label }}</span>
              <button
                type="button"
                class="stp-tab-close"
                :aria-label="tr('关闭标签页', 'Close tab')"
                @click.stop="closeTab(tab.id)"
              >
                <Icon name="x" :size="11" />
              </button>
            </div>
          </div>
          <button
            ref="newBtnRef"
            type="button"
            class="btn ghost icon-only sm stp-new-btn"
            :title="tr('新建标签页', 'New tab')"
            @click="openLauncher"
          >
            <Icon name="plus" :size="15" />
          </button>
        </div>
        <template v-if="activeTab.kind === 'library'">
          <button type="button" class="btn ghost icon-only sm" :title="tr('快速切换文件', 'Quick switch files')">
            <Icon name="search" :size="15" />
          </button>
          <button type="button" class="btn ghost icon-only sm" :title="tr('文件库操作', 'Library actions')">
            <Icon name="ellipsis-vertical" :size="15" />
          </button>
        </template>
        <template v-else-if="activeTab.kind === 'background'">
          <button type="button" class="btn ghost icon-only sm" :title="tr('运行后台命令', 'Run background command')">
            <Icon name="plus" :size="15" />
          </button>
          <button type="button" class="btn ghost icon-only sm" :title="tr('刷新', 'Refresh')">
            <Icon name="refresh-cw" :size="15" />
          </button>
        </template>
        <button type="button" class="btn ghost icon-only sm" :title="tr('收起侧栏', 'Collapse sidebar')">
          <Icon name="panel-right" :size="15" />
        </button>
      </template>

      <template v-else>
        <button
          v-if="switcherOpen"
          type="button"
          class="btn ghost danger icon-only sm stp-switcher-clear"
          data-sheet-drag-ignore
          :disabled="!!morphing || filtering"
          :aria-label="tr('关闭全部标签页', 'Close all tabs')"
          aria-haspopup="dialog"
          @click="confirmCloseAll = true"
        >
          <Icon name="trash-2" :size="18" />
        </button>
        <button type="button" class="stp-mobile-title" @click="toggleSwitcher">
          <template v-if="switcherOpen">
            <span class="stp-mobile-label">{{ tr('标签页', 'Tabs') }}</span>
          </template>
          <template v-else>
            <FileTypeIcon
              v-if="isFileKind(activeTab.kind)"
              :name="activeTab.label"
              :mime="activeTab.mime"
              :size="16"
              class="stp-icon"
            />
            <Icon v-else :name="activeTab.icon" :size="16" class="stp-icon" />
            <span class="stp-mobile-label">{{ activeTab.label }}</span>
          </template>
        </button>
        <template v-if="!switcherOpen && activeTab.kind === 'library'">
          <button type="button" class="btn ghost icon-only sm" :aria-label="tr('快速切换文件', 'Quick switch files')">
            <Icon name="search" :size="17" />
          </button>
          <button type="button" class="btn ghost icon-only sm" :aria-label="tr('文件库操作', 'Library actions')">
            <Icon name="ellipsis-vertical" :size="17" />
          </button>
        </template>
        <template v-else-if="!switcherOpen && activeTab.kind === 'background'">
          <button
            type="button"
            class="btn ghost icon-only sm"
            :aria-label="tr('运行后台命令', 'Run background command')"
          >
            <Icon name="plus" :size="17" />
          </button>
          <button type="button" class="btn ghost icon-only sm" :aria-label="tr('刷新', 'Refresh')">
            <Icon name="refresh-cw" :size="17" />
          </button>
        </template>
        <button
          type="button"
          class="btn ghost icon-only sm"
          :aria-label="tr('新建标签页', 'New tab')"
          @click="openLauncher"
        >
          <Icon name="plus" :size="17" />
        </button>
        <button
          :aria-pressed="switcherOpen"
          type="button"
          class="btn ghost icon-only sm stp-count-btn"
          :aria-label="tr('所有标签页', 'All tabs')"
          @click="toggleSwitcher"
        >
          <span ref="countBoxRef" class="stp-count-box">{{ tabs.length }}</span>
        </button>
        <button type="button" class="btn ghost icon-only sm" :aria-label="tr('关闭', 'Close')">
          <Icon name="x" :size="17" />
        </button>
      </template>
    </header>

    <CloseTabsDialog
      :open="confirmCloseAll"
      :count="tabs.length"
      @close="confirmCloseAll = false"
      @confirm="closeAllFromSwitcher"
    />
    <div class="stp-stage">
      <!-- Mobile Tab Switcher Overlay -->
      <section :inert="!!morphing" v-if="isMobile && switcherOpen" ref="switcherRef" class="stp-switcher">
        <TabSearchField v-model="tabQuery" @keydown.enter="submitSearch" />
        <div ref="switcherListRef" class="stp-switcher-list">
          <div
            v-for="tab in mobileTabs"
            :key="tab.id"
            :data-tab-id="tab.id"
            class="stp-switcher-card"
            :class="{
              active: tab.id === switcherActive,
              'tab-switcher-created': creating && tab.id === switcherActive,
              'is-dragging': switcherReorder.draggingId.value === tab.id,
            }"
            :style="switcherReorder.cardStyle(tab.id)"
            @pointerdown="switcherReorder.onCardPointerDown($event, tab.id)"
            @click="onPreviewCardClick(tab.id)"
          >
            <FileTypeIcon v-if="tab.isFile" :name="tab.label" :mime="tab.mime" :size="17" />
            <Icon v-else :name="tab.icon" :size="17" />
            <div class="stp-switcher-text">
              <span>{{ tab.label }}</span>
              <small v-if="tab.sub">{{ tab.sub }}</small>
            </div>
            <button type="button" class="btn ghost icon-only sm" @click.stop="closeEntry(tab.id)">
              <Icon name="x" :size="15" />
            </button>
          </div>
          <p v-if="!mobileTabs.length" class="tab-search-empty" role="status">
            {{ tr('没有匹配的标签页', 'No matching tabs') }}
          </p>
          <button v-if="!creating && !filtering" type="button" class="tab-switcher-add" @click="openLauncher">
            <Icon name="plus" :size="18" />
            <span>{{ tr('新标签页', 'New tab') }}</span>
          </button>
        </div>
        <TabCloseNotice ref="closeNotice" />
      </section>

      <!-- Main Tab Body -->
      <div
        ref="frameRef"
        v-show="!(isMobile && switcherOpen) || morphing !== null"
        class="stp-body tab-page-frame"
        :class="{ 'is-morphing': morphing !== null }"
      >
        <div class="tab-page-content">
          <!-- 1. Launcher -->
          <div v-if="activeTab.kind === 'launcher'" class="stp-launcher">
            <div class="stp-omnibox">
              <Icon name="search" :size="15" class="stp-muted" />
              <input
                v-model="launcherQueries[activeTab.id]"
                class="stp-omni-input"
                :placeholder="tr('搜索文件、面板或输入网址…', 'Search or enter a URL')"
              />
            </div>
            <div class="stp-launcher-list">
              <button type="button" class="stp-lrow" @click="activate('library')">
                <Icon name="library" :size="15" /><span>{{ tr('文件库', 'Library') }}</span>
              </button>
              <button type="button" class="stp-lrow" @click="activate('code')">
                <Icon name="file" :size="15" /><span>{{ tr('打开本地文件', 'Open File') }}</span>
              </button>
              <button type="button" class="stp-lrow" @click="activate('terminal')">
                <Icon name="terminal" :size="15" /><span>{{ tr('终端', 'Terminal') }}</span>
              </button>
              <button type="button" class="stp-lrow" @click="activate('browser')">
                <Icon name="browser" :size="15" /><span>{{ tr('浏览器', 'Browser') }}</span>
              </button>
              <button type="button" class="stp-lrow" @click="activate('overview')">
                <Icon name="side-question" :size="15" /><span>{{ tr('临时对话', 'Side Question') }}</span>
              </button>
              <button type="button" class="stp-lrow" @click="activate('background')">
                <Icon name="briefcase" :size="15" /><span>{{ tr('后台任务', 'Background tasks') }}</span>
                <span class="stp-badge">2</span>
              </button>
              <button type="button" class="stp-lrow" @click="activate('context')">
                <Icon name="context" :size="15" /><span>{{ tr('上下文', 'Context') }}</span>
              </button>
            </div>
            <div class="stp-launcher-sec">
              <header>{{ tr('后台任务', 'Background Tasks') }} <span class="stp-pill-count">3</span></header>
              <button type="button" class="stp-lrow" @click="activate('background')">
                <Icon name="loader-circle" :size="14" class="spin stp-accent" />
                <span class="mono">cargo build --release --offline</span>
              </button>
              <button type="button" class="stp-lrow" @click="activate('background')">
                <Icon name="terminal" :size="14" class="stp-muted" />
                <span class="mono">pnpm --dir wish-web build</span>
              </button>
            </div>
            <div class="stp-launcher-sec">
              <header>{{ tr('最近文件', 'Recent Files') }} <span class="stp-pill-count">4</span></header>
              <button type="button" class="stp-lrow" @click="activate('code')">
                <FileTypeIcon name="AccountDialog.vue" :size="15" />
                <span>AccountDialog.vue</span>
                <small class="stp-lsub">features / account</small>
              </button>
            </div>
          </div>

          <!-- 2. Browser Tab -->
          <div v-else-if="activeTab.kind === 'browser'" class="stp-browser">
            <header class="stp-bt-bar" :class="{ 'is-loading': browserLoading }">
              <div v-if="!(isMobile && browserFocused)" class="stp-bt-nav">
                <button type="button" class="btn ghost icon-only sm"><Icon name="arrow-left" :size="14" /></button>
                <button v-if="!isMobile" type="button" class="btn ghost icon-only sm">
                  <Icon name="chevron-right" :size="14" />
                </button>
                <button
                  v-if="!isMobile"
                  type="button"
                  class="btn ghost icon-only sm"
                  :title="tr('切换加载态预览', 'Toggle loading preview')"
                  @click="browserLoading = !browserLoading"
                >
                  <Icon name="refresh-cw" :size="13" :class="{ spin: browserLoading }" />
                </button>
                <button
                  v-if="!isMobile"
                  type="button"
                  class="btn ghost icon-only sm"
                  :title="tr('主页', 'Home')"
                  @click="browserUrl = 'https://www.google.com/'"
                >
                  <Icon name="house" :size="13" />
                </button>
              </div>
              <div class="stp-bt-pill">
                <Icon name="info" :size="13" class="stp-muted" />
                <input
                  v-model="browserUrl"
                  class="stp-bt-input"
                  @focus="browserFocused = true"
                  @blur="browserFocused = false"
                />
                <Icon v-if="browserLoading" name="loader-circle" :size="13" class="spin stp-muted" />
                <button
                  v-else-if="isMobile"
                  type="button"
                  class="btn ghost icon-only sm"
                  @click="browserLoading = !browserLoading"
                >
                  <Icon name="refresh-cw" :size="12" />
                </button>
              </div>
              <div v-if="!(isMobile && browserFocused)" class="stp-bt-actions">
                <button type="button" class="btn ghost icon-only sm" :title="tr('框选引用', 'Quote region')">
                  <Icon name="quote" :size="14" />
                </button>
                <button
                  v-if="!isMobile"
                  type="button"
                  class="btn ghost icon-only sm"
                  :title="tr('保存到文件库', 'Save')"
                >
                  <Icon name="bookmark" :size="14" />
                </button>
                <button
                  v-if="!isMobile"
                  type="button"
                  class="btn ghost icon-only sm"
                  :title="tr('外部打开', 'External')"
                >
                  <Icon name="external-link" :size="14" />
                </button>
                <button type="button" class="btn ghost icon-only sm">
                  <Icon name="ellipsis-vertical" :size="14" />
                </button>
              </div>
              <span v-if="browserLoading" class="stp-bt-progress" />
            </header>
            <div class="stp-browser-canvas">
              <div class="stp-mock-web">
                <div class="stp-mock-logo">Google</div>
                <div class="stp-mock-search">
                  {{ tr('点击工具栏刷新图标可切换加载进度条状态', 'Click reload to toggle loading progress bar') }}
                </div>
                <button type="button" class="btn sm ghost" @click="browserLoading = !browserLoading">
                  {{
                    browserLoading
                      ? tr('停止加载演示', 'Stop loading demo')
                      : tr('演示加载中状态', 'Show loading state')
                  }}
                </button>
              </div>
            </div>
          </div>

          <!-- 3. File Tabs (with interactive Breadcrumb Bar) -->
          <div v-else-if="isFileKind(activeTab.kind)" class="stp-file-wrap">
            <div class="stp-fb-bar">
              <nav
                ref="previewFbNavRef"
                class="stp-fb-nav"
                :class="{ 'fade-left': fbFadeLeft, 'fade-right': fbFadeRight }"
                @wheel="onPreviewFbWheel"
                @scroll.passive="onPreviewFbScroll"
              >
                <template v-for="(seg, idx) in mockBreadcrumb" :key="`${idx}:${seg}`">
                  <Icon v-if="idx > 0" name="chevron-right" :size="12" class="stp-fb-sep" />
                  <button
                    type="button"
                    class="stp-fb-seg"
                    :class="{
                      'is-file': idx === mockBreadcrumb.length - 1,
                      'is-open': breadcrumbMenuOpen && activeBreadcrumbIndex === idx,
                    }"
                    @click="toggleBreadcrumb(idx)"
                  >
                    <FileTypeIcon
                      v-if="idx === mockBreadcrumb.length - 1"
                      :name="activeTab.label"
                      :mime="activeTab.mime"
                      :size="15"
                    />
                    <span>{{ seg }}</span>
                  </button>
                </template>
              </nav>
              <div class="stp-fb-actions">
                <button
                  v-if="activeTab.kind === 'file-markdown'"
                  type="button"
                  class="btn ghost sm stp-mode-chip"
                  @click="mdMode = mdMode === 'rendered' ? 'source' : 'rendered'"
                >
                  {{ mdMode === 'rendered' ? tr('源码', 'Source') : tr('渲染', 'Preview') }}
                </button>
                <span v-else-if="activeTab.kind === 'file-pdf'" class="stp-pdf-counter">3 / 18</span>
                <button type="button" class="btn ghost icon-only sm"><Icon name="refresh-cw" :size="13" /></button>
                <button
                  v-if="!isMobile"
                  type="button"
                  class="btn ghost icon-only sm"
                  :title="tr('提及到输入框', 'Mention in input')"
                >
                  <Icon name="at-sign" :size="13" />
                </button>
                <button type="button" class="btn ghost icon-only sm">
                  <Icon name="ellipsis-vertical" :size="13" />
                </button>
              </div>
            </div>

            <!-- Desktop inline breadcrumb dropdown preview -->
            <div v-if="breadcrumbMenuOpen && !isMobile" class="stp-fb-popover">
              <button
                v-for="dir in mockDirEntries.dirs"
                :key="dir"
                type="button"
                class="stp-fb-dd-item"
                :class="{ active: dir === 'account' }"
                @click="breadcrumbMenuOpen = false"
              >
                <FileTypeIcon :name="dir" folder :size="15" />
                <span>{{ dir }}</span>
                <Icon name="chevron-right" :size="12" class="stp-muted" />
              </button>
              <button
                v-for="f in mockDirEntries.files"
                :key="f"
                type="button"
                class="stp-fb-dd-item"
                :class="{ active: f === activeTab.label }"
                @click="breadcrumbMenuOpen = false"
              >
                <FileTypeIcon :name="f" :size="15" />
                <span>{{ f }}</span>
              </button>
            </div>

            <!-- Mobile breadcrumb bottom picker -->
            <Modal
              v-if="isMobile"
              :open="breadcrumbMenuOpen"
              :title="mockBreadcrumb[activeBreadcrumbIndex] || tr('浏览目录', 'Browse folder')"
              sheet
              @close="breadcrumbMenuOpen = false"
            >
              <div class="stp-mobile-picker">
                <button
                  v-for="dir in mockDirEntries.dirs"
                  :key="dir"
                  type="button"
                  class="stp-mobile-prow"
                  @click="breadcrumbMenuOpen = false"
                >
                  <FileTypeIcon :name="dir" folder :size="16" /><span>{{ dir }}</span
                  ><Icon name="chevron-right" :size="14" class="stp-muted" />
                </button>
                <button
                  v-for="f in mockDirEntries.files"
                  :key="f"
                  type="button"
                  class="stp-mobile-prow"
                  @click="breadcrumbMenuOpen = false"
                >
                  <FileTypeIcon :name="f" :size="16" />
                  <span>{{ f }}</span>
                </button>
              </div>
            </Modal>

            <!-- File Content by Type -->
            <div v-if="activeTab.kind === 'file-code'" class="stp-code-view">
              <div v-for="(line, i) in codeLines" :key="i" class="stp-code-line" :class="{ highlight: i === 8 }">
                <span class="stp-ln">{{ i + 1 }}</span>
                <code class="stp-lc">{{ line || ' ' }}</code>
              </div>
            </div>

            <div v-else-if="activeTab.kind === 'file-markdown'" class="stp-md-view">
              <template v-if="mdMode === 'rendered'">
                <h4>Wish Sidebar Architecture</h4>
                <p>
                  {{
                    tr(
                      '右侧栏采用统一多标签容器，桌面端提供横向标签条与交互式路径面包屑，移动端提供 Chrome 风格滑切与 [N] 标签切换器。',
                      'Unified multi-tab sidebar with desktop tab strip + breadcrumbs and mobile Chrome-style swipe + [N] switcher.',
                    )
                  }}
                </p>
                <ul>
                  <li>
                    <code>SessionSidePane.vue</code> — {{ tr('统一壳与多端顶栏', 'Unified shell & responsive header') }}
                  </li>
                  <li>
                    <code>FileBreadcrumbBar.vue</code> —
                    {{ tr('路径导航与同级目录树', 'Path navigation & sibling tree') }}
                  </li>
                </ul>
              </template>
              <pre v-else class="stp-md-source">
# Wish Sidebar Architecture

- `SessionSidePane.vue`: Unified tabbed host
- `FileBreadcrumbBar.vue`: Click any folder segment</pre>
            </div>

            <div v-else-if="activeTab.kind === 'file-pdf'" class="stp-pdf-view">
              <div class="stp-pdf-sheet">
                <div class="stp-pdf-title">Attention Mechanisms &amp; Context Compaction</div>
                <div class="stp-pdf-line long" />
                <div class="stp-pdf-line" />
                <div class="stp-pdf-line med" />
                <div class="stp-pdf-box">
                  {{ tr('第 3 页 · 支持页码锚点 #page=3 与局部框选引用', 'Page 3 · Supports #page=3 & region quotes') }}
                </div>
                <div class="stp-pdf-line long" />
                <div class="stp-pdf-line med" />
              </div>
            </div>

            <div v-else-if="activeTab.kind === 'file-image'" class="stp-image-view">
              <img :src="previewSvgDataUrl" alt="Architecture diagram preview" />
            </div>

            <div v-else-if="activeTab.kind === 'file-video'" class="stp-video-view">
              <div class="stp-video-stage">
                <Icon name="video" :size="36" />
                <span>demo-capture.mp4 · 1920×1080</span>
                <div class="stp-player-bar">
                  <Icon name="play" :size="14" />
                  <div class="stp-player-track"><span style="width: 38%" /></div>
                  <small>00:12 / 00:31</small>
                </div>
              </div>
            </div>

            <div v-else-if="activeTab.kind === 'file-audio'" class="stp-audio-view">
              <Icon name="audio" :size="48" />
              <strong>voice-note.m4a</strong>
              <div class="stp-player-bar">
                <Icon name="play" :size="14" />
                <div class="stp-player-track"><span style="width: 62%" /></div>
                <small>01:24 / 02:15</small>
              </div>
            </div>

            <div v-else-if="activeTab.kind === 'file-website'" class="stp-website-view">
              <div class="stp-website-card">
                <Icon name="globe" :size="28" class="stp-accent" />
                <strong>http://localhost:5173/demo</strong>
                <small>{{
                  tr(
                    '托管网页预览 · 支持框选引用与独立刷新',
                    'Hosted website preview · Supports region quotes & reload',
                  )
                }}</small>
              </div>
            </div>

            <div v-else-if="activeTab.kind === 'file-binary'" class="stp-binary-view">
              <Icon name="paperclip" :size="34" class="stp-muted" />
              <strong>release-bundle.tar.gz</strong>
              <small>application/gzip · 14.8 MiB</small>
              <button type="button" class="btn sm">
                <Icon name="download" :size="14" />{{ tr('下载文件', 'Download') }}
              </button>
            </div>
          </div>

          <!-- 4. Other Panel Tabs -->
          <div v-else-if="activeTab.kind === 'library'" class="stp-panel-demo">
            <div class="stp-lib-grid">
              <div class="stp-lib-card" @click="activate('code')">
                <FileTypeIcon name="AccountDialog.vue" :size="24" />
                <span>AccountDialog.vue</span>
              </div>
              <div class="stp-lib-card">
                <FileTypeIcon name="summary.pdf" mime="application/pdf" :size="24" />
                <span>summary.pdf</span>
              </div>
              <div class="stp-lib-card">
                <FileTypeIcon name="diagram.png" mime="image/png" :size="24" />
                <span>diagram.png</span>
              </div>
              <div class="stp-lib-card">
                <FileTypeIcon name="docs" folder :size="24" />
                <span>docs/</span>
              </div>
            </div>
          </div>

          <div v-else-if="activeTab.kind === 'terminal'" class="stp-term-view">
            <div class="stp-term-line"><span class="stp-term-prompt">~/repo/wish $</span> git status -s</div>
            <div class="stp-term-line">M wish-web/src/features/sessions/ChatPane.vue</div>
            <div class="stp-term-line">A wish-web/src/features/sessions/SessionSidePane.vue</div>
            <div class="stp-term-line">
              <span class="stp-term-prompt">~/repo/wish $</span> <span class="stp-cursor" />
            </div>
          </div>

          <div v-else-if="activeTab.kind === 'background'" class="stp-panel-demo">
            <div class="stp-task-list">
              <div class="stp-task-card">
                <Icon name="loader-circle" :size="14" class="spin stp-accent" />
                <div>
                  <code class="mono">cargo build --release --offline</code>
                  <small>{{ tr('运行中 · 18s', 'Running · 18s') }}</small>
                </div>
              </div>
              <div class="stp-task-card">
                <Icon name="check" :size="14" />
                <div>
                  <code class="mono">pnpm --dir wish-web build</code>
                  <small>{{ tr('已退出 · 0', 'Exited · 0') }}</small>
                </div>
              </div>
            </div>
          </div>

          <div v-else class="stp-generic-panel">
            <Icon :name="activeTab.icon" :size="28" class="stp-muted" />
            <strong>{{ activeTab.label }}</strong>
            <small>{{
              tr(
                '内嵌面板直接复用现有组件内容，无需重复顶栏与下拉菜单。',
                'Embedded panel reuses the existing view directly without duplicate headers or dropdown menus.',
              )
            }}</small>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.stp-frame {
  position: relative;
  display: flex;
  flex-direction: column;
  height: 460px;
  border: 1px solid var(--line);
  border-radius: 14px;
  background: var(--bg);
  overflow: hidden;
}
.stp-frame.is-mobile {
  width: min(375px, 100%);
  height: 540px;
  margin: 0 auto;
  border-radius: 22px;
}
.stp-sheet-handle {
  display: flex;
  justify-content: center;
  padding: 7px 0 2px;
}
.stp-sheet-handle > span {
  width: 36px;
  height: 4px;
  border-radius: 999px;
  background: var(--line);
}
.stp-header {
  flex: none;
  display: flex;
  align-items: center;
  gap: 4px;
  height: 44px;
  padding: 4px 8px;
  border-bottom: 1px solid var(--line);
}
.stp-desktop-left {
  position: relative;
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 2px;
}
.stp-header :deep(.btn.icon-only),
.stp-bt-bar :deep(.btn.icon-only),
.stp-fb-actions :deep(.btn.icon-only) {
  width: 30px;
  height: 30px;
  min-height: 30px;
  padding: 0;
  border-radius: 8px;
}
.stp-header :deep(.btn.icon-only .icon),
.stp-bt-bar :deep(.btn.icon-only .icon),
.stp-fb-actions :deep(.btn.icon-only .icon) {
  width: 16px;
  height: 16px;
}
.stp-frame.is-mobile .stp-header :deep(.btn.icon-only),
.stp-frame.is-mobile .stp-bt-bar :deep(.btn.icon-only),
.stp-frame.is-mobile .stp-fb-actions :deep(.btn.icon-only) {
  width: 34px;
  height: 34px;
  min-height: 34px;
  border-radius: 9px;
}
.stp-frame.is-mobile .stp-header :deep(.btn.icon-only .icon),
.stp-frame.is-mobile .stp-bt-bar :deep(.btn.icon-only .icon),
.stp-frame.is-mobile .stp-fb-actions :deep(.btn.icon-only .icon) {
  width: 17px;
  height: 17px;
}
.stp-strip {
  position: relative;
  flex: 0 1 auto;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 6px;
  padding-right: 4px;
  overflow-x: auto;
  scrollbar-width: none;
}
.stp-strip.fade-left {
  -webkit-mask-image: linear-gradient(to right, transparent 0, #000 24px, #000 100%);
  mask-image: linear-gradient(to right, transparent 0, #000 24px, #000 100%);
}
.stp-strip.fade-right {
  -webkit-mask-image: linear-gradient(to right, #000 0, #000 calc(100% - 24px), transparent 100%);
  mask-image: linear-gradient(to right, #000 0, #000 calc(100% - 24px), transparent 100%);
}
.stp-strip.fade-left.fade-right {
  -webkit-mask-image: linear-gradient(to right, transparent 0, #000 24px, #000 calc(100% - 24px), transparent 100%);
  mask-image: linear-gradient(to right, transparent 0, #000 24px, #000 calc(100% - 24px), transparent 100%);
}
.stp-strip::-webkit-scrollbar {
  display: none;
}
.stp-tab {
  position: relative;
  flex: 0 0 auto;
  max-width: 172px;
  height: 34px;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 0 7px 0 11px;
  border-radius: 10px;
  color: var(--fg-muted);
  font: 400 13px/1.35 var(--font);
  cursor: pointer;
  user-select: none;
  transition:
    background var(--dur-fast),
    color var(--dur-fast);
}
.stp-strip > .stp-tab + .stp-tab::before,
.stp-strip > .stp-tab:last-of-type::after {
  content: '';
  position: absolute;
  top: 50%;
  width: 2px;
  height: 15px;
  transform: translateY(-50%);
  border-radius: 999px;
  background: var(--line-strong);
  pointer-events: none;
  transition: opacity var(--dur-fast);
}
.stp-strip > .stp-tab + .stp-tab::before {
  left: -4px;
}
.stp-strip > .stp-tab:last-of-type::after {
  right: -4px;
}
.stp-strip > .stp-tab.active::before,
.stp-strip > .stp-tab:hover::before,
.stp-strip > .stp-tab:focus-visible::before,
.stp-strip > .stp-tab.is-dragging::before,
.stp-strip > .stp-tab.active + .stp-tab::before,
.stp-strip > .stp-tab:hover + .stp-tab::before,
.stp-strip > .stp-tab:focus-visible + .stp-tab::before,
.stp-strip > .stp-tab.is-dragging + .stp-tab::before,
.stp-strip > .stp-tab.active::after,
.stp-strip > .stp-tab:hover::after,
.stp-strip > .stp-tab:focus-visible::after,
.stp-strip > .stp-tab.is-dragging::after,
.stp-desktop-left:has(.stp-new-btn:hover) .stp-strip > .stp-tab:last-of-type::after {
  opacity: 0;
}
.stp-tab.is-dragging {
  z-index: 4;
  background: var(--bg-hover);
  color: var(--fg);
  box-shadow: 0 4px 14px color-mix(in srgb, #000 22%, transparent);
  cursor: grabbing;
  transition: none;
}
.stp-tab:hover {
  background: color-mix(in srgb, var(--bg-hover) 65%, transparent);
  color: var(--fg);
}
.stp-tab.active {
  background: var(--bg-hover);
  color: var(--fg);
  font-weight: 500;
}
.stp-icon {
  flex: none;
}
.stp-tab-label {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.stp-tab-close {
  width: 16px;
  height: 16px;
  padding: 0;
  border: 0;
  border-radius: 999px;
  background: transparent;
  color: var(--fg-subtle);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  opacity: 0;
  cursor: pointer;
}
.stp-tab:hover .stp-tab-close,
.stp-tab.active .stp-tab-close {
  opacity: 1;
}
.stp-mobile-title {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 8px;
  border: 0;
  border-radius: 10px;
  background: transparent;
  color: var(--fg);
  font: 600 14px/1.2 var(--font);
  text-align: left;
  cursor: pointer;
}
.stp-mobile-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.stp-switcher-clear.btn.ghost {
  color: var(--danger);
  margin-right: 8px;
}
.stp-count-btn[aria-pressed='true'] .stp-count-box {
  background: var(--accent);
  border-color: var(--accent);
  color: var(--accent-fg);
}
.stp-count-box {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 20px;
  height: 20px;
  padding: 0 4px;
  border: 1.6px solid currentColor;
  border-radius: 6px;
  font: 600 11px/1 var(--font);
}

.stp-stage {
  position: relative;
  flex: 1;
  min-height: 0;
  min-width: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.stp-body {
  position: relative;
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  background: var(--bg);
  overflow: hidden;
}
.stp-switcher {
  position: absolute;
  inset: 0;
  z-index: 5;
  display: flex;
  flex-direction: column;
  background: var(--bg);
}
.stp-switcher-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 12px;
  border-bottom: 1px solid var(--line);
  font-size: 13px;
}
.stp-switcher-list {
  position: relative;
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 10px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.stp-switcher-card {
  background: var(--bg);
  flex: none;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 9px 10px 9px 12px;
  border-radius: 11px;
  border: 1px solid var(--line);
  cursor: pointer;
}
.stp-switcher-card.active {
  border-color: var(--accent);
  background: color-mix(in srgb, var(--accent) 10%, var(--bg));
}
.stp-switcher-card.is-dragging {
  position: relative;
  z-index: 4;
  border-color: var(--accent);
  box-shadow: 0 10px 24px color-mix(in srgb, #000 28%, transparent);
  cursor: grabbing;
}
.stp-switcher-text {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-size: 13.5px;
}
.stp-switcher-text small {
  font-size: 11px;
  color: var(--fg-subtle);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
/* Launcher */
.stp-launcher {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 14px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.stp-omnibox {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 38px;
  padding: 0 12px;
  border-radius: 999px;
  border: 1px solid var(--accent);
  background: var(--bg-soft, var(--bg));
}
.stp-omni-input {
  flex: 1;
  min-width: 0;
  border: 0;
  outline: none;
  background: transparent;
  color: var(--fg);
  font-size: 13px;
}
.stp-launcher-list,
.stp-launcher-sec {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.stp-launcher-sec header {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 2px 8px 4px;
  font-size: 11.5px;
  color: var(--fg-subtle);
}
.stp-pill-count {
  padding: 1px 6px;
  border-radius: 999px;
  background: var(--bg-hover);
  color: var(--fg-muted);
  font-size: 10.5px;
}
.stp-lrow {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 34px;
  padding: 5px 8px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--fg-muted);
  font-size: 13px;
  text-align: left;
  cursor: pointer;
}
.stp-lrow:hover {
  background: var(--bg-hover);
  color: var(--fg);
}
.stp-lsub {
  margin-left: auto;
  font-size: 11px;
  color: var(--fg-subtle);
}
.stp-badge {
  margin-left: auto;
  padding: 1px 6px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--accent) 18%, transparent);
  color: var(--accent);
  font-size: 11px;
  font-weight: 600;
}

/* Browser */
.stp-browser {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
.stp-bt-bar {
  position: relative;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 8px;
  border-bottom: 1px solid var(--line);
}
.stp-bt-nav,
.stp-bt-actions {
  display: flex;
  align-items: center;
  gap: 2px;
}
.stp-bt-pill {
  flex: 1;
  min-width: 0;
  height: 30px;
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 0 10px;
  border-radius: 999px;
  border: 1px solid var(--line);
  background: var(--bg-soft, var(--bg));
}
.stp-bt-input {
  flex: 1;
  min-width: 0;
  border: 0;
  outline: none;
  background: transparent;
  color: var(--fg);
  font-size: 12.5px;
}
.stp-bt-progress {
  position: absolute;
  left: 0;
  right: 0;
  bottom: -1px;
  height: 2px;
  background: linear-gradient(90deg, transparent, var(--accent), transparent);
  background-size: 50% 100%;
  animation: stp-prog 1.1s ease-in-out infinite;
}
@keyframes stp-prog {
  0% {
    background-position: -60% 0;
  }
  100% {
    background-position: 160% 0;
  }
}
.stp-browser-canvas {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  margin: 8px;
  border-radius: 10px;
  background: var(--bg-soft, rgba(255, 255, 255, 0.02));
  border: 1px dashed var(--line);
}
.stp-mock-web {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  padding: 20px;
  text-align: center;
}
.stp-mock-logo {
  font: 700 28px/1 var(--font);
  letter-spacing: -0.02em;
  color: var(--fg);
}
.stp-mock-search {
  padding: 8px 14px;
  border-radius: 999px;
  border: 1px solid var(--line);
  color: var(--fg-muted);
  font-size: 12px;
}

/* File tabs & breadcrumbs */
.stp-file-wrap {
  position: relative;
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
.stp-fb-bar {
  flex: none;
  display: flex;
  align-items: center;
  gap: 6px;
  min-height: 34px;
  padding: 2px 8px;
  border-bottom: 1px solid var(--line);
}
.stp-fb-nav {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 2px;
  overflow-x: auto;
  scrollbar-width: none;
}
.stp-fb-nav::-webkit-scrollbar {
  display: none;
}
.stp-fb-nav.fade-left {
  -webkit-mask-image: linear-gradient(to right, transparent 0, #000 24px, #000 100%);
  mask-image: linear-gradient(to right, transparent 0, #000 24px, #000 100%);
}
.stp-fb-nav.fade-right {
  -webkit-mask-image: linear-gradient(to right, #000 0, #000 calc(100% - 24px), transparent 100%);
  mask-image: linear-gradient(to right, #000 0, #000 calc(100% - 24px), transparent 100%);
}
.stp-fb-nav.fade-left.fade-right {
  -webkit-mask-image: linear-gradient(to right, transparent 0, #000 24px, #000 calc(100% - 24px), transparent 100%);
  mask-image: linear-gradient(to right, transparent 0, #000 24px, #000 calc(100% - 24px), transparent 100%);
}
.stp-fb-sep {
  flex: none;
  color: var(--fg-subtle);
}
.stp-fb-seg {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 3px 6px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--fg-muted);
  font-size: 12px;
  cursor: pointer;
  white-space: nowrap;
}
.stp-fb-seg:hover,
.stp-fb-seg.is-open {
  background: var(--bg-hover);
  color: var(--fg);
}
.stp-fb-seg.is-file {
  color: var(--fg);
  font-weight: 500;
}
.stp-fb-actions {
  flex: none;
  display: flex;
  align-items: center;
  gap: 2px;
}
.stp-mode-chip {
  font-size: 11.5px;
  padding: 2px 8px;
  height: 24px;
}
.stp-pdf-counter {
  font-size: 11.5px;
  color: var(--fg-muted);
  padding: 0 6px;
}
.stp-fb-popover {
  position: absolute;
  top: 38px;
  left: 110px;
  z-index: 10;
  width: 240px;
  padding: 4px;
  border-radius: 10px;
  border: 1px solid var(--line);
  background: var(--bg-elevated, var(--bg));
  box-shadow: 0 12px 28px rgba(0, 0, 0, 0.35);
  display: flex;
  flex-direction: column;
  gap: 1px;
}
.stp-fb-dd-item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 8px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--fg-muted);
  font-size: 12.5px;
  text-align: left;
  cursor: pointer;
}
.stp-fb-dd-item span {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.stp-fb-dd-item:hover,
.stp-fb-dd-item.active {
  background: var(--bg-hover);
  color: var(--fg);
}
.stp-mobile-picker {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.stp-mobile-prow {
  min-height: 44px;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 10px;
  border: 0;
  border-radius: 10px;
  background: transparent;
  color: var(--fg);
  font-size: 14px;
  text-align: left;
}
.stp-mobile-prow span {
  flex: 1;
}

.stp-code-view {
  flex: 1;
  overflow: auto;
  padding: 8px 0;
  font-family: var(--font-mono, monospace);
  font-size: 12px;
  line-height: 1.65;
}
.stp-code-line {
  display: flex;
  padding: 0 12px;
  gap: 14px;
}
.stp-code-line.highlight {
  background: color-mix(in srgb, var(--accent) 14%, transparent);
}
.stp-ln {
  flex: none;
  width: 24px;
  text-align: right;
  color: var(--fg-subtle);
  user-select: none;
}
.stp-lc {
  white-space: pre;
  color: var(--fg);
}
.stp-md-view {
  flex: 1;
  overflow: auto;
  padding: 16px;
  font-size: 13.5px;
  line-height: 1.6;
}
.stp-md-view h4 {
  margin: 0 0 8px;
}
.stp-md-source {
  margin: 0;
  font-family: var(--font-mono, monospace);
  font-size: 12.5px;
  white-space: pre-wrap;
}
.stp-pdf-view {
  flex: 1;
  overflow: auto;
  padding: 0;
  display: flex;
  justify-content: center;
  background: var(--bg-soft, rgba(0, 0, 0, 0.14));
}
.stp-pdf-sheet {
  width: 100%;
  max-width: none;
  padding: 20px;
  border-radius: 0;
  background: var(--bg-elevated, var(--bg));
  border-bottom: 1px solid var(--line);
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.stp-frame.is-mobile .stp-pdf-view {
  padding: 0 8px;
}
.stp-frame.is-mobile .stp-pdf-sheet {
  border-radius: 6px;
  border: 1px solid var(--line);
}
.stp-pdf-title {
  font-weight: 600;
  font-size: 14px;
}
.stp-pdf-line {
  height: 8px;
  border-radius: 4px;
  background: var(--bg-hover);
  width: 90%;
}
.stp-pdf-line.long {
  width: 100%;
}
.stp-pdf-line.med {
  width: 72%;
}
.stp-pdf-box {
  padding: 14px 12px;
  border-radius: 8px;
  border: 1px dashed var(--accent);
  color: var(--fg-muted);
  font-size: 12px;
  text-align: center;
}
.stp-image-view {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0;
}
.stp-image-view img {
  max-width: 100%;
  max-height: 100%;
  border-radius: 0;
}
.stp-frame.is-mobile .stp-image-view {
  padding: 0 10px;
}
.stp-video-view,
.stp-audio-view,
.stp-website-view,
.stp-binary-view,
.stp-generic-panel {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  padding: 20px;
  text-align: center;
}
.stp-video-stage {
  width: 100%;
  max-width: 380px;
  padding: 26px 16px 14px;
  border-radius: 12px;
  background: #0d1117;
  border: 1px solid var(--line);
  color: #e2e8f0;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
}
.stp-player-bar {
  width: 100%;
  max-width: 340px;
  display: flex;
  align-items: center;
  gap: 10px;
}
.stp-player-track {
  flex: 1;
  height: 5px;
  border-radius: 999px;
  background: var(--bg-hover);
  overflow: hidden;
}
.stp-player-track > span {
  display: block;
  height: 100%;
  background: var(--accent);
}
.stp-website-card {
  padding: 24px;
  border-radius: 12px;
  border: 1px solid var(--line);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
}
.stp-panel-demo {
  flex: 1;
  display: flex;
  flex-direction: column;
}
.stp-subbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: 36px;
  padding: 0 10px;
  border-bottom: 1px solid var(--line);
  font-size: 12.5px;
  color: var(--fg-muted);
}
.stp-subbar-actions {
  display: flex;
  gap: 10px;
}
.stp-lib-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
  padding: 12px;
}
.stp-lib-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 16px 10px;
  border-radius: 10px;
  border: 1px solid var(--line);
  font-size: 12px;
  cursor: pointer;
}
.stp-lib-card:hover {
  background: var(--bg-hover);
}
.stp-term-view {
  flex: 1;
  padding: 12px 14px;
  background: #0d1016;
  color: #cbd5e1;
  font-family: var(--font-mono, monospace);
  font-size: 12px;
  line-height: 1.7;
}
.stp-term-prompt {
  color: #34d399;
}
.stp-cursor {
  display: inline-block;
  width: 7px;
  height: 13px;
  vertical-align: -2px;
  background: var(--accent);
}
.stp-task-list {
  padding: 10px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.stp-task-card {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 12px;
  border-radius: 10px;
  border: 1px solid var(--line);
}
.stp-task-card div {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
.stp-task-card small,
.stp-binary-view small,
.stp-generic-panel small,
.stp-website-card small {
  color: var(--fg-muted);
  font-size: 12px;
}
.stp-muted {
  color: var(--fg-muted);
}
.stp-accent {
  color: var(--accent);
}
.mono {
  font-family: var(--font-mono, monospace);
  font-size: 12px;
}
</style>
