import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultGestures, readGestures } from '@wish-web/src/core/gestures.ts';

test('touch gesture defaults map two-finger swipe down to command palette and up to quick switch', () => {
  const defaults = defaultGestures();
  assert.equal(defaults.enabled, true);
  assert.equal(defaults.bindings.twoFingerSwipeDown, 'commandPalette');
  assert.equal(defaults.bindings.twoFingerSwipeUp, 'quickSwitchSessions');
});

test('readGestures validates stored preferences and falls back safely on invalid entries', () => {
  assert.deepEqual(readGestures(null), defaultGestures());
  assert.deepEqual(
    readGestures({
      enabled: false,
      bindings: {
        twoFingerSwipeDown: 'newSession',
        twoFingerSwipeUp: 'not-a-valid-action',
      },
    }),
    {
      version: 1,
      enabled: false,
      bindings: {
        twoFingerSwipeDown: 'newSession',
        twoFingerSwipeUp: 'quickSwitchSessions',
      },
    },
  );
  assert.deepEqual(
    readGestures({
      bindings: {
        twoFingerSwipeDown: 'none',
        twoFingerSwipeUp: 'quickSwitchFiles',
      },
    }),
    {
      version: 1,
      enabled: true,
      bindings: {
        twoFingerSwipeDown: 'none',
        twoFingerSwipeUp: 'quickSwitchFiles',
      },
    },
  );
});
