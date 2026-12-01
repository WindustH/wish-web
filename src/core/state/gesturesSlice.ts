import { shallowRef } from 'vue';
import { platform } from '../../platform/index.ts';
import {
  defaultGestures,
  readGestures,
  type GesturePreferences,
  type TouchGestureAction,
  type TouchGestureId,
} from '../gestures.ts';

const KEY = 'pref.gestures';

export const gestures = (() => {
  const value = shallowRef<GesturePreferences>(defaultGestures());
  function save(next: GesturePreferences) {
    value.value = next;
    platform('storage').set(KEY, JSON.stringify(next));
  }
  function load() {
    const raw = platform('storage').get(KEY);
    if (!raw) {
      value.value = defaultGestures();
      return;
    }
    try {
      value.value = readGestures(JSON.parse(raw));
    } catch {
      value.value = defaultGestures();
    }
  }
  function setEnabled(enabled: boolean) {
    save({ ...value.value, enabled });
  }
  function setBinding(id: TouchGestureId, action: TouchGestureAction) {
    save({ ...value.value, bindings: { ...value.value.bindings, [id]: action } });
  }
  function reset() {
    save(defaultGestures());
  }
  return { value, load, setEnabled, setBinding, reset };
})();
