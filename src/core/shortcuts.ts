import type { DeepReadonly } from 'vue';

/** Shortcut modifiers are literal: Control and Meta are separate keys. */
export const defaultBindings = {
  toggleRightSidebar: { key: 'Tab' },
  focusRegionLeft: { key: 'h' },
  focusRegionRight: { key: 'l' },
  toggleLeftSidebar: { key: 'Tab', shift: true },
  searchSessions: null,
  searchSidebarTabs: { key: 'a', ctrl: true, shift: true },
  openSettings: { key: ',', ctrl: true },
  openHelp: { key: 'F1' },
  newSession: { key: 'o', ctrl: true, shift: true },
  quickSwitchSessions: { key: ';' },
  quickSwitchFiles: { key: "'" },
  interruptReply: { key: 'p', ctrl: true },
  leaveTerminal: { key: 'd', ctrl: true, shift: true },
} satisfies Record<string, KeyBinding | null>;
export type ShortcutId = keyof typeof defaultBindings;
export interface KeyBinding {
  key: string;
  ctrl?: boolean;
  meta?: boolean;
  alt?: boolean;
  shift?: boolean;
}
export type NavigationKey = string | KeyBinding;
export type Bindings = Record<ShortcutId, KeyBinding | null>;
export const shortcutIds = Object.keys(defaultBindings) as ShortcutId[];
export type BrowserShortcut =
  'find' | 'print' | 'save' | 'devTools' | 'caretBrowsing' | 'closeTab' | 'newTab' | 'reopenTab' | 'privateWindow';
export const browserShortcutKeys: Record<BrowserShortcut, string> = {
  find: 'f',
  print: 'p',
  save: 's',
  devTools: 'F12',
  caretBrowsing: 'F7',
  closeTab: 'w',
  newTab: 't',
  reopenTab: 't',
  privateWindow: 'n',
};
export const navigationDefaults = {
  focus: 'i',
  exit: 'Escape',
  down: 'j',
  up: 'k',
  nextMessage: 'J',
  previousMessage: 'K',
  command: ' ',
  back: 'q',
  openItem: 'o',
  previousSidebar: '[',
  nextSidebar: ']',
};
export type NavigationAction = keyof typeof navigationDefaults;
export const isSidebarCycle = (action: NavigationAction | undefined | false) =>
  action === 'previousSidebar' || action === 'nextSidebar';
export interface NavigationPreferences {
  enabled: boolean;
  indicator: boolean;
  alternates: { action: NavigationAction; key: NavigationKey }[];
  keys: Record<NavigationAction, NavigationKey>;
  exitSequence: string;
  sequenceTimeout: number;
}
export const defaultNavigation = (): NavigationPreferences => ({
  enabled: true,
  indicator: false,
  alternates: [
    { action: 'command', key: ':' },
    { action: 'openItem', key: 'Enter' },
    { action: 'previousSidebar', key: 'c' },
    { action: 'nextSidebar', key: 'v' },
  ],
  keys: { ...navigationDefaults },
  exitSequence: '',
  sequenceTimeout: 300,
});
export const hasPrimaryModifier = (binding: DeepReadonly<KeyBinding>) =>
  Boolean(binding.ctrl || binding.meta || binding.alt);
const isSymbolKey = (key: string) => key.length === 1 && key !== ' ' && key.toLowerCase() === key.toUpperCase();
const isNamedKey = (key: string) =>
  /^(Tab|Enter|Escape|F(?:[1-9]|1[0-2])|ArrowUp|ArrowDown|ArrowLeft|ArrowRight|Home|End|PageUp|PageDown)$/.test(key);
const validKeyName = (key: string) => /^[!-~]$/.test(key) || key === ' ' || isNamedKey(key);
const effectiveShift = (binding: DeepReadonly<KeyBinding>) =>
  !hasPrimaryModifier(binding) && isSymbolKey(binding.key) ? false : Boolean(binding.shift);

export function validNavigationKey(key: unknown, action?: NavigationAction): key is NavigationKey {
  if (action === 'command' && key === ' ') return true;
  if (typeof key === 'string') return key === '' || (key !== ' ' && validKeyName(key));
  return validBinding(key);
}
export interface ShortcutPreferences {
  version: 6;
  navigation: NavigationPreferences;
  bindings: Bindings;
  alternates: { action: ShortcutId; binding: KeyBinding }[];
  blockedBrowser: Record<BrowserShortcut, boolean>;
}
export const defaultShortcuts = (): ShortcutPreferences => ({
  version: 6,
  navigation: defaultNavigation(),
  alternates: [],
  bindings: Object.fromEntries(
    shortcutIds.map((id) => [id, defaultBindings[id] && { ...defaultBindings[id] }]),
  ) as Bindings,
  blockedBrowser: {
    find: true,
    print: true,
    save: true,
    devTools: true,
    caretBrowsing: true,
    closeTab: true,
    newTab: true,
    reopenTab: true,
    privateWindow: true,
  },
});
export function browserShortcut(
  event: Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey'>,
): BrowserShortcut | undefined {
  // An IME may replace key with Process/Unidentified while leaving the physical
  // key available. Blocking browser actions must still work during composition.
  const key = ['Process', 'Unidentified', ''].includes(event.key) ? event.code.replace(/^Key/, '') : event.key;
  if (!event.ctrlKey && !event.metaKey && !event.altKey) {
    if (key === 'F3') return 'find'; // Shift reverses the search direction.
    if (!event.shiftKey) {
      if (key === 'F7') return 'caretBrowsing';
      if (key === 'F12') return 'devTools';
    }
  }
  const letter = key.toLowerCase();
  if (letter === 'w' || letter === 't' || letter === 'n') {
    if (!event.ctrlKey || event.metaKey || event.altKey) return;
    if (letter === 't') return event.shiftKey ? 'reopenTab' : 'newTab';
    if (letter === 'n') return event.shiftKey ? 'privateWindow' : undefined;
    return event.shiftKey ? undefined : 'closeTab';
  }
  const devToolsModifier =
    (event.ctrlKey && event.shiftKey && !event.metaKey && !event.altKey) ||
    (event.metaKey && event.altKey && !event.ctrlKey && !event.shiftKey);
  if (devToolsModifier && ['i', 'j', 'c'].includes(letter)) return 'devTools';
  if ((event.ctrlKey || event.metaKey) && !event.altKey && letter === 'g') return 'find';
  if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return;
  return (Object.keys(browserShortcutKeys) as BrowserShortcut[]).find((id) => browserShortcutKeys[id] === letter);
}
export function keyBinding(
  event: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey'>,
): KeyBinding {
  const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
  const modified = Boolean(event.ctrlKey || event.metaKey || event.altKey);
  const upperLetter = !modified && event.key.length === 1 && event.key >= 'A' && event.key <= 'Z';
  return {
    key,
    ctrl: event.ctrlKey,
    meta: event.metaKey,
    alt: event.altKey,
    shift: !modified && isSymbolKey(key) ? false : Boolean(event.shiftKey || upperLetter),
  };
}
export function sameBinding(a: DeepReadonly<KeyBinding> | null, b: DeepReadonly<KeyBinding> | null): boolean {
  return (
    a === b ||
    (!!a &&
      !!b &&
      a.key === b.key &&
      !!a.ctrl === !!b.ctrl &&
      !!a.meta === !!b.meta &&
      !!a.alt === !!b.alt &&
      effectiveShift(a) === effectiveShift(b))
  );
}
export function validBinding(value: unknown, _action?: ShortcutId): value is KeyBinding {
  if (!value || typeof value !== 'object') return false;
  const binding = value as KeyBinding;
  if (
    typeof binding.key !== 'string' ||
    'mod' in binding ||
    ![binding.ctrl, binding.meta, binding.alt, binding.shift].every((v) => v === undefined || typeof v === 'boolean')
  )
    return false;
  if (!validKeyName(binding.key)) return false;
  if (binding.key === ' ' && !hasPrimaryModifier(binding)) return false;
  return true;
}
export function shortcutLabel(binding: DeepReadonly<KeyBinding>): string {
  if (!hasPrimaryModifier(binding)) {
    if (binding.key.length === 1 && !isSymbolKey(binding.key) && binding.key !== ' ') {
      return binding.shift ? binding.key.toUpperCase() : binding.key.toLowerCase();
    }
    if (isSymbolKey(binding.key)) return binding.key;
    return [binding.shift && 'Shift', binding.key === ' ' ? 'Space' : binding.key].filter(Boolean).join(' + ');
  }
  return [
    binding.ctrl && 'Ctrl',
    binding.meta && '⌘',
    binding.alt && 'Alt',
    binding.shift && 'Shift',
    binding.key.length === 1 ? (binding.key === ' ' ? 'Space' : binding.key.toUpperCase()) : binding.key,
  ]
    .filter(Boolean)
    .join(' + ');
}
export function navigationKeyLabel(key: DeepReadonly<NavigationKey>): string {
  if (key === ' ') return 'Space';
  return typeof key === 'string' ? key : shortcutLabel(key);
}
export function navigationBinding(key: DeepReadonly<NavigationKey>): KeyBinding {
  if (typeof key !== 'string') return { ...key };
  if (isSymbolKey(key)) return { key };
  return { key: key.length === 1 ? key.toLowerCase() : key, shift: key.length === 1 && key.toLowerCase() !== key };
}
export function compactNavigationKey(binding: DeepReadonly<KeyBinding>): NavigationKey {
  if (!hasPrimaryModifier(binding)) {
    if (binding.key.length === 1 && binding.key !== ' ') {
      if (isSymbolKey(binding.key)) return binding.key;
      return binding.shift ? binding.key.toUpperCase() : binding.key.toLowerCase();
    }
    if (!binding.shift && (binding.key === ' ' || isNamedKey(binding.key))) return binding.key;
  }
  return { ...binding };
}
export function navigationAction(
  nav: DeepReadonly<NavigationPreferences>,
  key: DeepReadonly<NavigationKey>,
): NavigationAction | undefined {
  if (!key) return;
  const target = navigationBinding(key);
  return (
    (Object.keys(nav.keys) as NavigationAction[]).find((id) => {
      const bound = nav.keys[id];
      return Boolean(bound) && sameBinding(navigationBinding(bound), target);
    }) ?? nav.alternates.find((row) => Boolean(row.key) && sameBinding(navigationBinding(row.key), target))?.action
  );
}
export function shortcutAction(
  prefs: DeepReadonly<ShortcutPreferences>,
  binding: DeepReadonly<KeyBinding>,
): ShortcutId | undefined {
  return (
    shortcutIds.find((id) => sameBinding(prefs.bindings[id], binding)) ??
    prefs.alternates.find((row) => sameBinding(row.binding, binding))?.action
  );
}
export function readShortcuts(value: unknown): ShortcutPreferences {
  const result = defaultShortcuts();
  if (!value || typeof value !== 'object') return result;
  const stored = value as Partial<Omit<ShortcutPreferences, 'version'>> & { version?: number };
  // Older keymaps may already use F1, including as an alternate or a navigation key.
  const addHelp = stored.bindings?.openHelp === undefined;
  if (addHelp) result.bindings.openHelp = null;
  for (const id of shortcutIds) {
    let binding: unknown = stored.bindings?.[id];
    // Older preferences merged Control and Meta into `mod` and cannot recover
    // which physical key was recorded. Migrate that legacy modifier to Control;
    // explicit bindings in the new format always retain their own modifiers.
    if (binding && typeof binding === 'object' && 'mod' in binding) {
      const { mod, ...rest } = binding as Record<string, unknown>;
      if (typeof mod !== 'boolean') continue;
      binding = 'ctrl' in rest || 'meta' in rest ? rest : { ...rest, ctrl: mod };
    }
    if (binding === null || validBinding(binding, id)) {
      // Legacy versions saved the entire defaults table, even for untouched actions.
      const oldSearch = id === 'searchSessions' ? { key: 'k', ctrl: true } : null;
      const oldRegion =
        id === 'focusRegionLeft'
          ? { key: 'h', ctrl: true, shift: true }
          : id === 'focusRegionRight'
            ? { key: 'l', ctrl: true, shift: true }
            : null;
      const version = typeof stored.version === 'number' ? stored.version : 1;
      if (version < 2 && oldSearch && sameBinding(binding, oldSearch)) {
        result.bindings[id] = null;
      } else if (version < 3 && oldRegion && sameBinding(binding, oldRegion)) {
        result.bindings[id] = { ...defaultBindings[id]! };
      } else if (version < 5 && id === 'quickSwitchSessions' && sameBinding(binding, { key: 'F4' })) {
        result.bindings[id] = { ...defaultBindings.quickSwitchSessions };
      } else {
        result.bindings[id] = binding ? { ...binding } : null;
      }
    }
  }
  // A malformed or manually edited value must not give two commands the same key.
  const used: KeyBinding[] = [];
  const priority = shortcutIds
    .slice()
    .sort((a, b) => Number(stored.bindings?.[b] !== undefined) - Number(stored.bindings?.[a] !== undefined));
  for (const id of priority) {
    const binding = result.bindings[id];
    if (!binding) continue;
    if (used.some((other) => sameBinding(other, binding))) result.bindings[id] = null;
    else used.push(binding);
  }
  if (Array.isArray(stored.alternates)) {
    for (const row of stored.alternates) {
      if (
        row &&
        shortcutIds.includes(row.action) &&
        validBinding(row.binding, row.action) &&
        !shortcutAction(result, row.binding)
      )
        result.alternates.push({ action: row.action, binding: { ...row.binding } });
    }
  }
  for (const id of Object.keys(browserShortcutKeys) as BrowserShortcut[]) {
    const blocked = stored.blockedBrowser?.[id];
    if (typeof blocked === 'boolean') result.blockedBrowser[id] = blocked;
  }
  const nav = stored.navigation;
  const previousCommand = (stored.version ?? 1) < 6 && nav?.keys?.command === ':';
  if (nav && typeof nav === 'object') {
    if (typeof nav.enabled === 'boolean') result.navigation.enabled = nav.enabled;
    if (typeof nav.indicator === 'boolean') result.navigation.indicator = nav.indicator;
    const seen: KeyBinding[] = [];
    for (const id of Object.keys(navigationDefaults) as NavigationAction[]) {
      const key = nav.keys?.[id];
      if (id === 'command' && previousCommand) continue;
      if (validNavigationKey(key, id)) result.navigation.keys[id] = typeof key === 'string' ? key : { ...key };
      else if (
        isSidebarCycle(id) &&
        Array.isArray(nav.alternates) &&
        nav.alternates.some(
          (row) =>
            row?.key &&
            validNavigationKey(row.key) &&
            sameBinding(navigationBinding(row.key), navigationBinding(navigationDefaults[id])) &&
            Object.hasOwn(navigationDefaults, row.action),
        )
      )
        result.navigation.keys[id] = '';
      const next = result.navigation.keys[id];
      if (next) {
        const nextBinding = navigationBinding(next);
        if (seen.some((other) => sameBinding(other, nextBinding))) result.navigation.keys[id] = '';
        else seen.push(nextBinding);
      }
    }
    if (typeof nav.exitSequence === 'string' && (nav.exitSequence === '' || /^[!-~]{2,6}$/.test(nav.exitSequence)))
      result.navigation.exitSequence = nav.exitSequence;
    if (typeof nav.sequenceTimeout === 'number' && Number.isFinite(nav.sequenceTimeout))
      result.navigation.sequenceTimeout = Math.max(100, Math.min(2000, Math.round(nav.sequenceTimeout)));
  }
  for (const id of Object.keys(navigationDefaults) as NavigationAction[]) {
    const key = result.navigation.keys[id];
    if (key && shortcutAction(result, navigationBinding(key))) result.navigation.keys[id] = '';
  }
  const version = typeof stored.version === 'number' ? stored.version : 1;
  const aliases = Array.isArray(nav?.alternates) ? [...nav.alternates] : result.navigation.alternates;
  if (previousCommand) aliases.push({ action: 'command', key: ':' });
  const migratedAliases =
    version < 4 && Array.isArray(nav?.alternates)
      ? [...aliases, { action: 'previousSidebar' as const, key: 'c' }, { action: 'nextSidebar' as const, key: 'v' }]
      : aliases;
  result.navigation.alternates = [];
  for (const row of migratedAliases) {
    if (
      row &&
      Object.hasOwn(navigationDefaults, row.action) &&
      row.key &&
      validNavigationKey(row.key, row.action) &&
      !navigationAction(result.navigation, row.key) &&
      !shortcutAction(result, navigationBinding(row.key))
    )
      result.navigation.alternates.push({
        action: row.action,
        key: typeof row.key === 'string' ? row.key : { ...row.key },
      });
  }
  const helpKey = defaultBindings.openHelp;
  if (addHelp && !shortcutAction(result, helpKey) && !navigationAction(result.navigation, helpKey))
    result.bindings.openHelp = { ...helpKey };
  return result;
}

/** Tracks only contiguous native typing; moving the caret, IME or other edits invalidate it. */
export class ExitSequence {
  private prefix = '';
  private expected = '';
  private caret = -1;
  private last = 0;
  private configured = '';
  reset() {
    this.prefix = '';
    this.caret = -1;
  }
  press(
    key: string,
    text: string,
    start: number,
    end: number,
    sequence: string,
    interval: number,
    now: number,
  ): number {
    if (!sequence || key.length !== 1 || start !== end) {
      this.reset();
      return 0;
    }
    if (this.configured !== sequence || now - this.last > interval || text !== this.expected || start !== this.caret)
      this.reset();
    this.configured = sequence;
    this.prefix += key;
    while (this.prefix && !sequence.startsWith(this.prefix)) this.prefix = this.prefix.slice(1);
    if (!this.prefix) {
      this.reset();
      return 0;
    }
    if (this.prefix === sequence) {
      const count = this.prefix.length - 1;
      this.reset();
      return count;
    }
    this.expected = text.slice(0, start) + key + text.slice(end);
    this.caret = start + key.length;
    this.last = now;
    return 0;
  }
}
