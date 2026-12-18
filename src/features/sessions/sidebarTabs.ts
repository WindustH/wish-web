import { detailId, type PanelDetail } from './panelDetail.ts';
import { computed, type Ref } from 'vue';
import { useWorkspaceState } from '../../ui/composables/useWorkspaceState.ts';
import { hasDeviceBrowser, sidebarViews, type SessionPanel } from './sidebarViews.ts';
import { i18n } from '../../core/i18n/index.ts';
import { tr } from '../../core/i18n/tr.ts';
import type { BlobLocation } from '../../core/blobMentions.ts';
import type { ReplyReference } from '../../core/replyReferences.ts';
import { elicitMime, elicitPathId } from '../../domain/media/fileKind.ts';
import { randomUuid } from '../../platform/uuid.ts';

export type SidebarTabKind = 'launcher' | 'file' | 'detail' | SessionPanel;

export interface SidebarFileData {
  owner: string;
  id: string;
  name: string;
  /** Stable display title, separate from a mention’s hash and the download name. */
  elicitTitle?: string;
  mime_type?: string;
  byte_count?: number;
  visible?: boolean;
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
  detail?: PanelDetail;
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

function isElicit(file: SidebarFileData) {
  return (
    !!file.elicitTitle ||
    file.mime_type === elicitMime ||
    file.name?.endsWith('.elicit.json') ||
    !!elicitPathId(file.linked_path ?? file.localPath)
  );
}
export function fileTabLabel(file: SidebarFileData, name = file.name) {
  if (!isElicit(file)) return name;
  if (file.elicitTitle) return file.elicitTitle;
  const stem = name.replace(/\.elicit\.json$/, '');
  return !stem || elicitPathId(name) || (stem.length >= 8 && file.id.startsWith(stem))
    ? tr('意图探索', 'Elicit')
    : stem;
}
export function tabMeta(tab: SidebarTab): { label: string; icon: string } {
  if (tab.kind === 'launcher') {
    return { label: tr('新标签页', 'New Tab'), icon: 'plus' };
  }
  if (tab.kind === 'file') {
    const name = tab.file?.name || tab.title || tr('文件', 'File');
    return {
      label: tab.file ? fileTabLabel(tab.file, name) : name,
      icon: tab.icon || 'file',
    };
  }
  if (tab.kind === 'detail' && tab.detail) {
    const target = tab.detail;
    if (target.panel === 'context') return { label: target.title, icon: 'context' };
    if (target.panel === 'subagents') return { label: target.title, icon: 'subagent' };
    return { label: `${tr('任务', 'Task')} · ${target.taskId.slice(-8)}`, icon: 'briefcase' };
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

export interface TabSearchItem {
  id: string;
  label: string;
  icon: string;
  sub?: string;
  mime?: string;
  isFile: boolean;
}

export function tabSearchItem(tab: SidebarTab): TabSearchItem {
  const file = tab.file;
  const meta = tabMeta(tab);
  const elicit = file && isElicit(file);
  const sub = elicit
    ? tr('意图探索', 'Elicit')
    : file?.localPath ||
      file?.linked_path ||
      [file?.folderName, file?.linkedPath].filter(Boolean).join('/') ||
      tab.browserUrl;
  return {
    id: tab.id,
    ...meta,
    sub: sub === meta.label ? undefined : sub,
    isFile: tab.kind === 'file',
    mime: elicit ? elicitMime : file?.mime_type,
  };
}

// Follow strip order. No remote lookup or second tab history, even for linked files.
export function filterTabs(items: TabSearchItem[], query: string) {
  const terms = query.trim().toLocaleLowerCase().split(/\s+/);
  if (!terms[0]) return items;
  return items.filter(({ label, sub }) => {
    const text = `${label} ${sub ?? ''}`.toLocaleLowerCase();
    return terms.every((term) => text.includes(term));
  });
}

function makeLauncherTab(): SidebarTab {
  return { id: `launcher:${randomUuid()}`, kind: 'launcher' };
}

function normalizeState(raw: PersistedTabState): PersistedTabState {
  const validPanels = new Set<string>([
    'launcher',
    'file',
    'detail',
    'library',
    'explorer',
    'overview',
    'context',
    'settings',
    'background',
    'terminal',
    'subagents',
    'elicit',
    'side-question',
    ...(hasDeviceBrowser ? ['browser'] : []),
  ]);
  const seen = new Set<string>();
  const tabs: SidebarTab[] = [];
  for (const tab of Array.isArray(raw.tabs) ? raw.tabs : []) {
    if (!tab || typeof tab !== 'object' || typeof tab.id !== 'string' || !validPanels.has(tab.kind)) continue;
    if (tab.kind === 'file' && (!tab.file?.owner || !tab.file?.id)) continue;
    if (tab.kind === 'detail') {
      const target = tab.detail;
      if (!target || detailId(target) !== tab.id) continue;
      if (target.panel === 'background' && typeof target.taskId !== 'string') continue;
      if (target.panel === 'subagents' && typeof target.childId !== 'string') continue;
      if (
        target.panel === 'context' &&
        (!Number.isSafeInteger(target.generation) || (target.position !== -1 && !Number.isSafeInteger(target.entryId)))
      )
        continue;
    }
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

  function openDetail(detail: PanelDetail) {
    const id = detailId(detail);
    const list = [...tabs.value];
    if (list.some((tab) => tab.id === id)) return;
    list.splice(list.findIndex((tab) => tab.id === activeId.value) + 1, 0, { id, kind: 'detail', detail });
    commit(list, activeId.value);
  }

  function openFile(file: SidebarFileData, options?: { replaceTabId?: string; background?: boolean }): SidebarTab {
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
      commit(list, options?.background ? activeId.value : merged.id);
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
        commit(list, options?.background ? activeId.value : tab.id);
        return tab;
      }
    }
    const activeIdx = list.findIndex((t) => t.id === activeId.value);
    if (!options?.background && activeIdx >= 0 && list[activeIdx].kind === 'launcher') {
      list[activeIdx] = tab;
    } else if (activeIdx >= 0) {
      list.splice(activeIdx + 1, 0, tab);
    } else {
      list.push(tab);
    }
    commit(list, options?.background ? activeId.value : tab.id);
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

  // Closing a tab never dismisses the pane. Even a lone launcher is replaced
  // with a fresh identity so that its search and scroll state are discarded.
  function closeTab(tabId: string) {
    const list = [...tabs.value];
    const index = list.findIndex((t) => t.id === tabId);
    if (index < 0) return;
    list.splice(index, 1);
    if (!list.length) return closeAllTabs();
    const next = activeId.value === tabId ? list[Math.min(index, list.length - 1)].id : activeId.value;
    commit(list, next);
  }

  function restoreClosed(tab: SidebarTab, index: number, wasActive: boolean, fallbackLauncher?: string) {
    if (tabs.value.some((item) => item.id === tab.id)) return;
    // Remove only the placeholder created by closing the last tab.
    const list = tabs.value.filter((item) => item.id !== fallbackLauncher);
    list.splice(index, 0, tab);
    commit(list, wasActive ? tab.id : activeId.value);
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

  function moveTab(tabId: string, toIndex: number) {
    const list = [...tabs.value];
    const fromIndex = list.findIndex((t) => t.id === tabId);
    if (fromIndex < 0) return;
    const clamped = Math.max(0, Math.min(list.length - 1, toIndex));
    if (fromIndex === clamped) return;
    const [moved] = list.splice(fromIndex, 1);
    list.splice(clamped, 0, moved);
    commit(list, activeId.value);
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
    openDetail,
    openFile,
    updateTab,
    closeTab,
    restoreClosed,
    closeOtherTabs,
    closeTabsToRight,
    closeAllTabs,
    moveTab,
    cycle,
    hasKind,
  };
}
