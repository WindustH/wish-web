// Touch gesture definitions and validation. Pure TypeScript, independent of the DOM.
export type TouchGestureId = 'twoFingerSwipeDown' | 'twoFingerSwipeUp';
export type TouchGestureAction = 'none' | 'commandPalette' | 'quickSwitchSessions' | 'quickSwitchFiles' | 'newSession';

export interface GesturePreferences {
  version: 1;
  enabled: boolean;
  bindings: Record<TouchGestureId, TouchGestureAction>;
}

export const gestureIds: readonly TouchGestureId[] = ['twoFingerSwipeDown', 'twoFingerSwipeUp'];
export const gestureActions: readonly TouchGestureAction[] = [
  'none',
  'commandPalette',
  'quickSwitchSessions',
  'quickSwitchFiles',
  'newSession',
];

export const defaultGestureBindings: Readonly<Record<TouchGestureId, TouchGestureAction>> = {
  twoFingerSwipeDown: 'commandPalette',
  twoFingerSwipeUp: 'quickSwitchSessions',
};

export function defaultGestures(): GesturePreferences {
  return {
    version: 1,
    enabled: true,
    bindings: { ...defaultGestureBindings },
  };
}

function isGestureAction(value: unknown): value is TouchGestureAction {
  return typeof value === 'string' && (gestureActions as readonly string[]).includes(value);
}

export function readGestures(raw: unknown): GesturePreferences {
  const defaults = defaultGestures();
  if (!raw || typeof raw !== 'object') return defaults;
  const record = raw as Record<string, unknown>;
  const enabled = typeof record.enabled === 'boolean' ? record.enabled : defaults.enabled;
  const source =
    record.bindings && typeof record.bindings === 'object' ? (record.bindings as Record<string, unknown>) : {};
  const bindings = { ...defaults.bindings };
  for (const id of gestureIds) {
    if (isGestureAction(source[id])) bindings[id] = source[id];
  }
  return { version: 1, enabled, bindings };
}
