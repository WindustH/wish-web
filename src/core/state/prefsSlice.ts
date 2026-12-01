// UI preferences slice. Persisted through the platform storage adapter —
// in a shell these become native settings with zero feature changes.
import { shallowRef } from 'vue';
import { cfg } from '../config.ts';
import { platform } from '../../platform/index.ts';
import { shortcuts } from './shortcutsSlice.ts';
import { gestures } from './gesturesSlice.ts';
import { getConnectionScope } from '../api/client.ts';
import { readWorkspaceState, writeWorkspaceState } from '../util/workspaceState.ts';

// An on/off preference, stored as '1' or '0'; until one is stored it has its default.
function toggle(key: string, fallback: boolean) {
  const value = shallowRef(fallback);
  return {
    value,
    load() {
      const stored = platform('storage').get(key);
      if (stored != null) value.value = stored === '1';
    },
    set(next: boolean) {
      value.value = next;
      platform('storage').set(key, next ? '1' : '0');
    },
  };
}

export type TerminalEngine = 'xterm' | 'restty' | 'wraith';
export const prefs = (() => {
  const terminalEngine = shallowRef<TerminalEngine>('restty');
  function setTerminalEngine(engine: TerminalEngine) {
    terminalEngine.value = engine;
    platform('storage').set('pref.terminalEngine', engine);
  }
  const originalImages = toggle('pref.originalImages', false);
  const sourceWrap = toggle('pref.sourceWrap', true);
  const sendOnEnter = toggle('pref.sendOnEnter', cfg.composer.sendOnEnter);
  const keepAwake = toggle('pref.keepAwake', false);
  const notifyOnFailure = toggle('pref.notifyOnFailure', false); // decisions 22: default OFF
  // Former global preferences remain the home/default state. Session overrides
  // share the same bounded, server-scoped workspace storage.
  const LIST_WIDTH = 'pref.listWidth';
  const RIGHT_SIDEBAR_WIDTH = 'pref.rightSidebarWidth';
  const clampListWidth = (w: number) =>
    Math.min(cfg.design.sessionListWidthMax, Math.max(cfg.design.sessionListWidthMin, Math.round(w)));
  const validListWidth = (w: unknown): w is number =>
    typeof w === 'number' &&
    Number.isFinite(w) &&
    w >= cfg.design.sessionListWidthMin &&
    w <= cfg.design.sessionListWidthMax;
  const normalizeRightWidth = (w: unknown) =>
    typeof w === 'number' && Number.isFinite(w) && w >= 280 ? Math.round(w) : 0;

  const defaultListCollapsed = toggle('pref.sessionListCollapsed', false);
  let defaultListWidth = cfg.design.sessionListWidth;
  let defaultRightSidebarWidth = 0;
  const sessionListCollapsed = shallowRef(false);
  const sessionListWidth = shallowRef(cfg.design.sessionListWidth);
  const rightSidebarWidth = shallowRef(0);
  const rightSidebarExpanded = shallowRef(false);
  let sessionListKey: string | null = null;
  let rightSidebarKey: string | null = null;

  function restoreSessionLayout() {
    if (sessionListKey) {
      const saved = readWorkspaceState(sessionListKey, {
        collapsed: defaultListCollapsed.value.value,
        width: -1,
      });
      sessionListCollapsed.value = saved.collapsed;
      sessionListWidth.value = validListWidth(saved.width) ? clampListWidth(saved.width) : defaultListWidth;
    } else {
      sessionListCollapsed.value = defaultListCollapsed.value.value;
      sessionListWidth.value = defaultListWidth;
    }
    if (rightSidebarKey) {
      const saved = readWorkspaceState(rightSidebarKey, { width: -1, expanded: false });
      rightSidebarWidth.value = saved.width >= 0 ? normalizeRightWidth(saved.width) : defaultRightSidebarWidth;
      rightSidebarExpanded.value = saved.expanded;
    } else {
      rightSidebarWidth.value = defaultRightSidebarWidth;
      rightSidebarExpanded.value = false;
    }
  }
  function setSessionListOwner(id: string | null) {
    const scope = getConnectionScope();
    sessionListKey = id ? JSON.stringify([scope, 'session-list', id]) : null;
    rightSidebarKey = id ? JSON.stringify([scope, 'right-sidebar', id]) : null;
    restoreSessionLayout();
  }
  function setSessionListCollapsed(collapsed: boolean) {
    sessionListCollapsed.value = collapsed;
    if (sessionListKey) {
      const saved = readWorkspaceState(sessionListKey, { width: -1 });
      writeWorkspaceState(
        sessionListKey,
        validListWidth(saved.width) ? { collapsed, width: saved.width } : { collapsed },
      );
    } else {
      defaultListCollapsed.set(collapsed);
    }
  }
  function setSessionListWidth(width: number) {
    const next = clampListWidth(width);
    sessionListWidth.value = next;
    if (sessionListKey) {
      const whenTrue = readWorkspaceState<{ collapsed: boolean }>(sessionListKey, { collapsed: true }).collapsed;
      const whenFalse = readWorkspaceState<{ collapsed: boolean }>(sessionListKey, { collapsed: false }).collapsed;
      writeWorkspaceState(
        sessionListKey,
        whenTrue === whenFalse ? { collapsed: whenTrue, width: next } : { width: next },
      );
    } else {
      defaultListWidth = next;
      platform('storage').set(LIST_WIDTH, String(next));
    }
  }
  // Text size on this device, as a share of its standard size (phones read a step larger).
  const TEXT_SIZE = 'pref.textSize';
  const textSize = shallowRef(1);
  const loaded = shallowRef(false);
  function setRightSidebarWidth(width: number) {
    const next = normalizeRightWidth(width);
    rightSidebarWidth.value = next;
    if (rightSidebarKey) {
      const saved = readWorkspaceState(rightSidebarKey, { expanded: false });
      writeWorkspaceState(rightSidebarKey, { width: next, expanded: saved.expanded });
    } else {
      defaultRightSidebarWidth = next;
      platform('storage').set(RIGHT_SIDEBAR_WIDTH, String(next));
    }
  }
  function setRightSidebarExpanded(expanded: boolean) {
    rightSidebarExpanded.value = expanded;
    if (rightSidebarKey) {
      const saved = readWorkspaceState(rightSidebarKey, { width: -1 });
      writeWorkspaceState(rightSidebarKey, saved.width >= 0 ? { width: saved.width, expanded } : { expanded });
    }
  }

  function load() {
    shortcuts.load();
    gestures.load();
    const engine = platform('storage').get('pref.terminalEngine');
    terminalEngine.value = engine === 'xterm' || engine === 'wraith' ? engine : 'restty';
    const savedList = Number(platform('storage').get(LIST_WIDTH));
    defaultListWidth = validListWidth(savedList) ? clampListWidth(savedList) : cfg.design.sessionListWidth;
    const savedRight = Number(platform('storage').get(RIGHT_SIDEBAR_WIDTH));
    defaultRightSidebarWidth = normalizeRightWidth(savedRight);
    for (const pref of [sendOnEnter, keepAwake, notifyOnFailure, defaultListCollapsed, originalImages, sourceWrap])
      pref.load();
    restoreSessionLayout();
    const size = Number(platform('storage').get(TEXT_SIZE));
    textSize.value = size >= 0.8 && size <= 1.4 ? size : 1;
    loaded.value = true;
  }

  return {
    terminalEngine,
    setTerminalEngine,
    rightSidebarWidth,
    setRightSidebarWidth,
    rightSidebarExpanded,
    setRightSidebarExpanded,
    originalImages: originalImages.value,
    setOriginalImages: originalImages.set,
    sourceWrap: sourceWrap.value,
    setSourceWrap: sourceWrap.set,
    sendOnEnter: sendOnEnter.value,
    keepAwake: keepAwake.value,
    notifyOnFailure: notifyOnFailure.value,
    sessionListCollapsed,
    sessionListWidth,
    textSize,
    loaded,
    load,
    setSendOnEnter: sendOnEnter.set,
    setKeepAwake: keepAwake.set,
    setNotifyOnFailure: notifyOnFailure.set,
    setSessionListCollapsed,
    setSessionListWidth,
    setSessionListOwner,
    setTextSize(v: number) {
      textSize.value = Number.isFinite(v) ? Math.max(0.8, Math.min(1.4, v)) : 1;
      platform('storage').set(TEXT_SIZE, String(textSize.value));
    },
  };
})();
export type PrefsApi = typeof prefs;
