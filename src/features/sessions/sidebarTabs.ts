import { computed, type Ref } from 'vue';
import { useWorkspaceState } from '../../ui/composables/useWorkspaceState.ts';
import { hasDeviceBrowser, sidebarViews, type SessionPanel } from './sidebarViews.ts';
import { i18n } from '../../core/i18n/index.ts';
import { tr } from '../../core/i18n/tr.ts';
import type { BlobLocation } from '../../core/blobMentions.ts';
import type { ReplyReference } from '../../core/replyReferences.ts';
import { randomUuid } from '../../platform/uuid.ts';

export type SidebarTabKind = 'launcher' | 'file' | SessionPanel;

export interface SidebarFileData {
  owner: string;
  id: string;
  name: string;
  mime_type?: string;
  byte_count?: number;
  linked?: boolean;
  linked_path?: string | null;
  linkedFolder?: string;
  linkedPath?: string;
  localPath?: string;
  folderName?: string;
}

export interface SidebarTab {
  id: string;
  kind: SidebarTabKind;
  title?: string;
  icon?: string;
  file?: SidebarFileData;
  /** Optional dynamic browser page title or URL */
  browserTitle?: string;
  browserUrl?: string;
  /** Optional initial task id when jumping from launcher into background tasks */
  taskId?: string;
}

export interface FileTabNavigation {
  request: number;
  location?: BlobLocation;
  focusReference?: ReplyReference;
  view?: 'image';
}

interface PersistedTabState {
  tabs: SidebarTab[];
  activeId: string;
}

interface StoredTabRecord {
  tabsJson: string;
  activeId: string;
  [key: string]: string | number | boolean;
}

export function fileTabId(owner: string, blobId: string): string {
  return `file:${owner}/${blobId}`;
}

export function fileBadgeColor(name: string): string | undefined {
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  switch (ext) {
    case 'vue':
      return '#41b883';
    case 'ts':
    case 'tsx':
    case 'mts':
      return '#3178c6';
    case 'js':
    case 'jsx':
    case 'mjs':
      return '#e5c07b';
    case 'rs':
      return '#de6b48';
    case 'py':
      return '#4b8bbe';
    case 'css':
    case 'scss':
      return '#61afef';
    case 'html':
    case 'htm':
      return '#e06c75';
    case 'json':
    case 'toml':
    case 'yaml':
    case 'yml':
      return '#c678dd';
    case 'md':
    case 'markdown':
      return '#56b6c2';
    case 'pdf':
      return '#e06c75';
    case 'kt':
    case 'kts':
      return '#a97bff';
    default:
      return undefined;
  }
}

export function fileIconName(name: string, mime?: string): string {
  const m = (mime || '').toLowerCase();
  if (m === 'application/vnd.wish.website') return 'globe';
  if (m.startsWith('image/')) return 'image';
  if (m.startsWith('video/')) return 'video';
  if (m.startsWith('audio/')) return 'audio';
  if (m === 'application/pdf' || name.toLowerCase().endsWith('.pdf')) return 'file-pdf';
  if (/\.(png|jpe?g|gif|webp|avif|svg|bmp|ico)$/i.test(name)) return 'image';
  if (/\.(mp4|webm|mov|mkv)$/i.test(name)) return 'video';
  if (/\.(mp3|wav|ogg|flac|m4a|opus)$/i.test(name)) return 'audio';
  return 'file';
}

export function tabMeta(tab: SidebarTab): { label: string; icon: string; color?: string } {
  if (tab.kind === 'launcher') {
    return { label: tr('新标签页', 'New Tab'), icon: 'plus' };
  }
  if (tab.kind === 'file') {
    const name = tab.file?.name || tab.title || tr('文件', 'File');
    return {
      label: name,
      icon: tab.icon || fileIconName(name, tab.file?.mime_type),
      color: fileBadgeColor(name),
    };
  }
  if (tab.kind === 'browser') {
    const host = (() => {
      if (!tab.browserUrl) return '';
      try {
        return new URL(tab.browserUrl).hostname.replace(/^www\./, '');
      } catch {
        return tab.browserUrl;
      }
    })();
    return {
      label: tab.browserTitle || host || tr('浏览器', 'Browser'),
      icon: 'browser',
    };
  }
  const view = sidebarViews.value.find((item) => item.key === tab.kind);
  if (view) return { label: view.label, icon: view.icon };
  return { label: tab.title || i18n.t('library.title'), icon: tab.icon || 'file' };
}

function makeLauncherTab(): SidebarTab {
  return { id: `launcher:${randomUuid()}`, kind: 'launcher' };
}

function normalizeState(raw: PersistedTabState): PersistedTabState {
  const validPanels = new Set<string>([
    'launcher',
    'file',
    'library',
    'overview',
    'context',
    'settings',
    'background',
    'terminal',
    'subagents',
    ...(hasDeviceBrowser ? ['browser'] : []),
  ]);
  const seen = new Set<string>();
  const tabs: SidebarTab[] = [];
  for (const tab of Array.isArray(raw.tabs) ? raw.tabs : []) {
    if (!tab || typeof tab !== 'object' || typeof tab.id !== 'string' || !validPanels.has(tab.kind)) continue;
    if (tab.kind === 'file' && (!tab.file?.owner || !tab.file?.id)) continue;
    if (seen.has(tab.id)) continue;
    seen.add(tab.id);
    tabs.push(tab);
  }
  if (!tabs.length) {
    const initial = makeLauncherTab();
    return { tabs: [initial], activeId: initial.id };
  }
  const activeId = tabs.some((t) => t.id === raw.activeId) ? raw.activeId : tabs[0].id;
  return { tabs, activeId };
}

export function useSidebarTabs(sessionId: Readonly<Ref<string>>) {
  const stored = useWorkspaceState<StoredTabRecord>('sidebar-tabs', () => sessionId.value, {
    tabsJson: '[]',
    activeId: '',
  });

  const state = computed(() => {
    let parsed: SidebarTab[] = [];
    try {
      const raw = JSON.parse(stored.value.tabsJson);
      if (Array.isArray(raw)) parsed = raw as SidebarTab[];
    } catch {
      parsed = [];
    }
    return normalizeState({ tabs: parsed, activeId: stored.value.activeId });
  });
  const tabs = computed(() => state.value.tabs);
  const activeId = computed(() => state.value.activeId);
  const activeTab = computed(() => tabs.value.find((t) => t.id === activeId.value) ?? tabs.value[0]);

  function commit(nextTabs: SidebarTab[], nextActiveId: string) {
    const normalized = normalizeState({ tabs: nextTabs, activeId: nextActiveId });
    stored.value = { tabsJson: JSON.stringify(normalized.tabs), activeId: normalized.activeId };
  }

  function activate(tabId: string) {
    if (tabs.value.some((t) => t.id === tabId)) {
      commit([...tabs.value], tabId);
    }
  }

  function openLauncher(createNew = true): SidebarTab {
    const list = [...tabs.value];
    if (!createNew) {
      const existing = list.find((t) => t.kind === 'launcher');
      if (existing) {
        commit(list, existing.id);
        return existing;
      }
    }
    // If current active tab is already an empty launcher, focus it rather than duplicating.
    if (activeTab.value?.kind === 'launcher') {
      return activeTab.value;
    }
    const tab = makeLauncherTab();
    list.push(tab);
    commit(list, tab.id);
    return tab;
  }

  function openPanel(panel: SessionPanel, options?: { taskId?: string; browserUrl?: string }): SidebarTab {
    if (panel === 'browser' && !hasDeviceBrowser) return activeTab.value;
    const list = [...tabs.value];
    const existingIndex = list.findIndex((t) => t.kind === panel);
    if (existingIndex >= 0) {
      const existing = {
        ...list[existingIndex],
        ...(options?.taskId !== undefined ? { taskId: options.taskId } : {}),
        ...(options?.browserUrl !== undefined ? { browserUrl: options.browserUrl } : {}),
      };
      list[existingIndex] = existing;
      commit(list, existing.id);
      return existing;
    }
    const tab: SidebarTab = {
      id: panel,
      kind: panel,
      ...(options?.taskId ? { taskId: options.taskId } : {}),
      ...(options?.browserUrl ? { browserUrl: options.browserUrl } : {}),
    };
    const activeIdx = list.findIndex((t) => t.id === activeId.value);
    if (activeIdx >= 0 && list[activeIdx].kind === 'launcher') {
      list[activeIdx] = tab;
    } else {
      list.push(tab);
    }
    commit(list, tab.id);
    return tab;
  }

  function openFile(file: SidebarFileData, options?: { replaceTabId?: string }): SidebarTab {
    const list = [...tabs.value];
    const targetId = fileTabId(file.owner, file.id);
    const existingIndex = list.findIndex((t) => t.id === targetId);
    if (existingIndex >= 0) {
      const merged: SidebarTab = {
        ...list[existingIndex],
        title: file.name || list[existingIndex].title,
        file: { ...list[existingIndex].file, ...file },
      };
      list[existingIndex] = merged;
      commit(list, merged.id);
      return merged;
    }
    const tab: SidebarTab = {
      id: targetId,
      kind: 'file',
      title: file.name,
      file,
    };
    if (options?.replaceTabId) {
      const replaceIdx = list.findIndex((t) => t.id === options.replaceTabId);
      if (replaceIdx >= 0) {
        list[replaceIdx] = tab;
        commit(list, tab.id);
        return tab;
      }
    }
    const activeIdx = list.findIndex((t) => t.id === activeId.value);
    if (activeIdx >= 0 && list[activeIdx].kind === 'launcher') {
      list[activeIdx] = tab;
    } else if (activeIdx >= 0) {
      list.splice(activeIdx + 1, 0, tab);
    } else {
      list.push(tab);
    }
    commit(list, tab.id);
    return tab;
  }

  function updateTab(tabId: string, patch: Partial<SidebarTab>) {
    const list = [...tabs.value];
    const index = list.findIndex((t) => t.id === tabId);
    if (index < 0) return;
    list[index] = {
      ...list[index],
      ...patch,
      file: patch.file ? { ...list[index].file, ...patch.file } : list[index].file,
    };
    commit(list, activeId.value);
  }

  /** Returns `true` if closing this tab means the sidebar itself should close (closed the lone launcher). */
  function closeTab(tabId: string): boolean {
    const list = [...tabs.value];
    const index = list.findIndex((t) => t.id === tabId);
    if (index < 0) return false;
    if (list.length === 1 && list[0].kind === 'launcher') {
      return true;
    }
    list.splice(index, 1);
    if (!list.length) {
      const launcher = makeLauncherTab();
      commit([launcher], launcher.id);
      return false;
    }
    let nextActive = activeId.value;
    if (activeId.value === tabId) {
      const fallback = list[Math.min(index, list.length - 1)] ?? list[0];
      nextActive = fallback.id;
    }
    commit(list, nextActive);
    return false;
  }

  function closeOtherTabs(keepId: string) {
    const keep = tabs.value.find((t) => t.id === keepId);
    if (!keep) return;
    commit([keep], keep.id);
  }

  function closeTabsToRight(fromId: string) {
    const index = tabs.value.findIndex((t) => t.id === fromId);
    if (index < 0) return;
    const next = tabs.value.slice(0, index + 1);
    const nextActive = next.some((t) => t.id === activeId.value) ? activeId.value : fromId;
    commit(next, nextActive);
  }

  function closeAllTabs() {
    const launcher = makeLauncherTab();
    commit([launcher], launcher.id);
  }

  function cycle(direction: number) {
    const list = tabs.value;
    if (list.length <= 1) return;
    const index = list.findIndex((t) => t.id === activeId.value);
    const next = list[(Math.max(0, index) + direction + list.length) % list.length];
    commit([...list], next.id);
  }

  function hasKind(kind: SidebarTabKind): boolean {
    return tabs.value.some((t) => t.kind === kind);
  }

  return {
    tabs,
    activeId,
    activeTab,
    activate,
    openLauncher,
    openPanel,
    openFile,
    updateTab,
    closeTab,
    closeOtherTabs,
    closeTabsToRight,
    closeAllTabs,
    cycle,
    hasKind,
  };
}
