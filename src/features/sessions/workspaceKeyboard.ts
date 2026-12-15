import { nextTick } from 'vue';
import {
  hasPrimaryModifier,
  isSidebarCycle,
  keyBinding,
  navigationAction,
  shortcutAction,
} from '../../core/shortcuts.ts';
import { shortcuts } from '../../core/state/shortcutsSlice.ts';
import { getConnectionScope } from '../../core/api/client.ts';
import { readWorkspaceState, writeWorkspaceState } from '../../core/util/workspaceState.ts';
import { topSurface, scrollContainer } from '../../ui/keyboardNavigation.ts';
import { findSingleFocusInput } from '../../ui/textInputExit.ts';

export type WorkspaceRegion = 'list' | 'chat' | 'side';
type Region = WorkspaceRegion;
const rememberedRegions = new Map<string, Region>();
function regionKey(owner: string) {
  return JSON.stringify([getConnectionScope(), 'focus-region', owner]);
}
export function readWorkspaceRegion(owner: string): Region {
  const key = regionKey(owner);
  const cached = rememberedRegions.get(key);
  if (cached) return cached;
  const saved = readWorkspaceState(key, { region: 'chat' }).region;
  const region: Region = saved === 'list' || saved === 'side' ? saved : 'chat';
  rememberedRegions.set(key, region);
  return region;
}
export function saveWorkspaceRegion(owner: string, region: Region) {
  const key = regionKey(owner);
  if (rememberedRegions.get(key) === region) return;
  rememberedRegions.set(key, region);
  writeWorkspaceState(key, { region });
}
// Navigation rows opt in explicitly. A focusable button, a tab stop or a CSS
// class by itself does not make an element a workspace navigation destination.
const items = '[data-workspace-item]';
// Selectable, focusable text hosts must also opt in: redirecting their focus
// during mousedown aborts native selection before the browser fires selectstart.
const stops = [
  items,
  '[data-workspace-region]',
  '[data-workspace-focus]',
  'input:not([type=button],[type=submit],[type=reset],[type=file],[type=image],[type=hidden])',
  'textarea',
  'select',
  '[role=textbox]',
  'audio[controls]',
  'video[controls]',
].join(',');
const localScope =
  '[data-keyboard-boundary],[data-terminal-input],[data-navigation-ignore],[role=dialog]:not(.island-sidebar),[role=alertdialog],[role=menu],[role=listbox]';
const visible = (el: HTMLElement) =>
  el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden' && !el.closest('[inert]');
function regionOf(element: Element | null): Region | undefined {
  return element?.closest<HTMLElement>('[data-workspace-region]')?.dataset.workspaceRegion as Region | undefined;
}
// Leave deliberate browser Tab traversal available for keyboard-only access to
// auxiliary actions. A bound (consumed) Tab is a pane command, not traversal.
let nativeTab: KeyboardEvent | undefined;
export function rememberWorkspaceFocus(event: FocusEvent) {
  const root = event.currentTarget as HTMLElement;
  const target = event.target;
  if (!(target instanceof HTMLElement)) return;
  const region = regionOf(target);
  if (root.hasAttribute('data-chat-navigation') && shortcuts.value.value.navigation.enabled) {
    if (nativeTab && !nativeTab.defaultPrevented) nativeTab = undefined;
    else if (!target.matches(stops) && !target.isContentEditable && !target.closest(localScope)) {
      // Let the click, drag or popup take effect. Never move a newer focus,
      // activate an item, scroll the transcript or bring up a touch keyboard.
      queueMicrotask(() => {
        if (document.activeElement !== target || !root.contains(target)) return;
        const pane = region && panel(root, region);
        if (pane && visible(pane)) pane.focus({ preventScroll: true });
        else target.blur();
      });
      return;
    }
  }
  if (!region) return;
  const owner = root.dataset.focusOwner;
  // Clicking another session row switches away from the current session without
  // overwriting the outgoing session's remembered focus panel.
  if (region === 'list' && owner) {
    const rowId = target.closest<HTMLElement>('[data-session-id]')?.dataset.sessionId;
    if (rowId && rowId !== owner) return;
  }
  root.dataset.focusRegion = region;
  if (owner) saveWorkspaceRegion(owner, region);
}
function panel(root: HTMLElement, region: Region) {
  return root.querySelector<HTMLElement>(
    `[data-workspace-region="${region}"]:not(.is-collapsed,.sheet-closed,[data-state="closed"])`,
  );
}
export function focusRegion(
  root: HTMLElement,
  region: Region,
  options?: { save?: boolean; noKeyboard?: boolean },
): boolean {
  const target = panel(root, region);
  if (!target || !visible(target)) return false;
  root.dataset.focusRegion = region;
  if (options?.save !== false && root.dataset.focusOwner) saveWorkspaceRegion(root.dataset.focusOwner, region);
  const terminal = !options?.noKeyboard ? target.querySelector<HTMLElement>('[data-terminal-input]') : null;
  if (terminal && visible(terminal)) {
    terminal.focus({ preventScroll: true });
    terminal.dispatchEvent(new Event('workspace-focus'));
  } else {
    const rows = region === 'chat' ? [] : itemList(target);
    const item = rows.find((row) => row.closest('.sl-item.active')) ?? rows[0];
    (item ?? target).focus({ preventScroll: true });
    item?.scrollIntoView({ block: 'nearest' });
  }
  return true;
}
function itemList(region: HTMLElement) {
  return [...region.querySelectorAll<HTMLElement>(items)].filter(
    (el) => el.tabIndex >= 0 && !el.matches(':disabled,[aria-disabled=true]') && visible(el),
  );
}
const protectedFocus =
  'input,textarea,select,[contenteditable]:not([contenteditable=false]),[role=textbox],[role=combobox],[data-terminal-input],[data-keyboard-boundary]';
const inProtected = (active: HTMLElement | null, event: KeyboardEvent) =>
  Boolean(
    active?.closest(protectedFocus) ||
    event.composedPath().some((node) => node instanceof Element && node.matches(protectedFocus)),
  );
export function navigateWorkspace(event: KeyboardEvent) {
  if (event.defaultPrevented || event.isComposing || event.keyCode === 229) return false;
  if (event.key === 'Tab' && event.isTrusted) {
    nativeTab = event;
    setTimeout(() => {
      if (nativeTab === event) nativeTab = undefined;
    }, 0);
  }
  const prefs = shortcuts.value.value;
  const binding = keyBinding(event);
  const app = shortcutAction(prefs, binding);
  const switchPane = app === 'focusRegionLeft' || app === 'focusRegionRight';
  const searchTabs = app === 'searchSidebarTabs';
  const leaveTerm = app === 'leaveTerminal';
  const nav = prefs.navigation;
  const action = nav.enabled && navigationAction(nav, binding);
  if (!switchPane && !searchTabs && !leaveTerm && (!action || action === 'command' || action === 'exit')) return false;
  const consume = () => {
    event.preventDefault();
    event.stopImmediatePropagation();
    return true;
  };
  const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const root = document.querySelector<HTMLElement>('.sessions-split[data-chat-navigation]');
  if (leaveTerm) {
    const inTerminal = Boolean(
      active?.closest('[data-terminal-input]') ||
      event.composedPath().some((node) => node instanceof Element && node.hasAttribute('data-terminal-input')),
    );
    if (!inTerminal) return false;
    if (!event.repeat) {
      const container =
        (root && visible(root) ? panel(root, 'side') : null) ??
        active?.closest<HTMLElement>('[data-workspace-region], .island-sidebar') ??
        event
          .composedPath()
          .find(
            (node): node is HTMLElement =>
              node instanceof HTMLElement && node.matches('[data-workspace-region], .island-sidebar'),
          ) ??
        null;
      if (active && active !== container) active.blur();
      if (container) {
        if (root && root.contains(container)) {
          root.dataset.focusRegion = 'side';
          if (root.dataset.focusOwner) saveWorkspaceRegion(root.dataset.focusOwner, 'side');
        }
        container.focus({ preventScroll: true });
      }
    }
    return consume();
  }
  if (!root || !visible(root)) return false;
  const surface = topSurface();
  if (surface && !surface.matches('.island-sheet,.island-drawer')) return false;
  if (event.target instanceof Element && event.target.closest('[data-navigation-ignore]')) return false;
  if (searchTabs) {
    if (
      active?.closest('[data-terminal-input],[data-keyboard-boundary]') ||
      (!hasPrimaryModifier(binding) && inProtected(active, event))
    )
      return false;
    const button = panel(root, 'side')?.querySelector<HTMLButtonElement>('.tab-search-toggle');
    if (!button || !visible(button)) return false;
    if (!event.repeat) button.click();
    return consume();
  }
  const remembered = root.dataset.focusRegion as Region;
  const focused = regionOf(active);
  const here = surface?.matches('.island-sheet,.island-drawer')
    ? 'side'
    : focused && panel(root, focused)
      ? focused
      : remembered && panel(root, remembered)
        ? remembered
        : 'chat';
  const current = panel(root, here);
  if (isSidebarCycle(action)) {
    if (here !== 'side' || inProtected(active, event)) return false;
    const workspace = root.querySelector<HTMLElement>('.chat-workspace');
    if (!workspace) return false;
    if (!event.repeat)
      workspace.dispatchEvent(new CustomEvent('cycle-sidebar', { detail: action === 'nextSidebar' ? 1 : -1 }));
    return consume();
  }
  if (switchPane) {
    if (!hasPrimaryModifier(binding) && inProtected(active, event)) return false;
    const order: Region[] = ['list', 'chat', 'side'];
    const next = order[order.indexOf(here) + (app === 'focusRegionLeft' ? -1 : 1)];
    if (!next) return consume();
    if (!event.repeat) {
      // Moving focus never opts into a hidden panel. Only explicit toggles open one.
      if (next !== 'chat' && !panel(root, next)) return consume();
      if (next === 'chat' && !panel(root, 'chat')) {
        root.dispatchEvent(new Event('workspace-return-chat'));
        return consume();
      }
      if (next === 'chat' && current?.matches('.island-drawer,.island-sheet'))
        root.querySelector<HTMLButtonElement>('[data-sidebar-toggle]')?.click();
      void nextTick(() => focusRegion(root, next));
    }
    return consume();
  }
  if (
    !current ||
    here === 'chat' ||
    !action ||
    active?.isContentEditable ||
    active?.closest(
      'input,textarea,select,[role="textbox"],[role="combobox"],[data-keyboard-boundary],[data-terminal-input]',
    )
  )
    return false;
  if (action === 'back') {
    if (!event.repeat) {
      if (here === 'side') current.dispatchEvent(new Event('workspace-back'));
      else {
        const up =
          current.querySelector<HTMLButtonElement>('.sl-select-bar button') ??
          current.querySelector<HTMLButtonElement>('.sl-up');
        if (up) up.click();
        else if (panel(root, 'chat')) focusRegion(root, 'chat');
        else root.dispatchEvent(new Event('workspace-return-chat'));
      }
    }
    return consume();
  }
  if (action === 'focus') {
    const terminal = here === 'side' ? current.querySelector<HTMLElement>('[data-terminal-input]') : null;
    if (terminal && visible(terminal)) {
      terminal.focus({ preventScroll: true });
      terminal.dispatchEvent(new Event('workspace-focus'));
      return consume();
    }
    if (!event.repeat) findSingleFocusInput(current)?.focus({ preventScroll: true });
    return consume();
  }
  const rows = itemList(current);
  const index = active ? rows.indexOf(active) : -1;
  if (action === 'openItem') {
    if (active && current.contains(active) && index < 0 && active.closest('button,a,[role="tab"]')) return false;
    if (index < 0) return false;
    if (!event.repeat) rows[index].click();
  } else {
    const down = action === 'down' || action === 'nextMessage';
    const page = action === 'nextMessage' || action === 'previousMessage';
    if (!page && rows.length) {
      const item = rows[Math.max(0, Math.min(rows.length - 1, index < 0 ? 0 : index + (down ? 1 : -1)))];
      item.focus({ preventScroll: true });
      item.scrollIntoView({ block: 'nearest' });
    } else {
      const scroller = scrollContainer(current);
      if (scroller)
        scroller.scrollBy({ top: (down ? 1 : -1) * (page ? scroller.clientHeight * 0.85 : 64), behavior: 'instant' });
    }
  }
  return consume();
}
