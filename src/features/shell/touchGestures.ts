import { gestures } from '../../core/state/gesturesSlice.ts';
import type { TouchGestureAction, TouchGestureId } from '../../core/gestures.ts';
import { observeReducedMotion, prefersReducedMotion } from '../../ui/motion/reducedMotion.ts';
import {
  beginGestureReveal,
  cancelGestureRevealImmediately,
  catchGestureReveal,
  gestureReveal,
  settleGestureReveal,
  updateGestureReveal,
  type GestureRevealDirection,
  type GestureRevealTarget,
} from '../../ui/gestureReveal.ts';

export type TouchGestureHandlers = {
  canTrigger?: () => boolean;
  canRun?: (action: Exclude<TouchGestureAction, 'none'>) => boolean;
  preview: (target: GestureRevealTarget) => void;
  cancel: (target: GestureRevealTarget) => void;
  trigger: (action: Exclude<TouchGestureAction, 'none'>) => void;
};

const OVERLAY_SELECTOR =
  '[role="dialog"]:not(.island-sidebar),.island-sheet,[role="alertdialog"],[role="menu"],[role="listbox"]';
const BLOCKED_TARGET = `${OVERLAY_SELECTOR},[data-gesture-ignore]`;

const STAGGER_MS = 240;
const STAGGER_DRIFT = 24;
const LOCK_FINGER_DY = 10;
const LOCK_CENTER_DY = 14;
const VERTICAL_RATIO = 1.35;
const MAX_PINCH_BASE = 32;
const MAX_PINCH_RATIO = 0.5;
const REVEAL_DISTANCE = 110;
const COMMIT_PROGRESS = 0.68;
const INSTANT_ACTION_DY = 56;
const FLING_OPEN_VELOCITY = 420; // px/s in opening direction
const FLING_CANCEL_VELOCITY = -240; // px/s in closing direction
const CLICK_QUIET_MS = 350;

type Point = { id: number; x: number; y: number };
type Pair = { a: Point; b: Point; centerX: number; centerY: number; distance: number };
type VelocitySample = { y: number; at: number };

function isRevealTarget(action: TouchGestureAction): action is GestureRevealTarget {
  return action === 'commandPalette' || action === 'quickSwitchSessions' || action === 'quickSwitchFiles';
}

function blockedTarget(target: EventTarget | null) {
  return target instanceof Element && Boolean(target.closest(BLOCKED_TARGET));
}

function hasVisibleOverlay() {
  return [...document.querySelectorAll<HTMLElement>(OVERLAY_SELECTOR)].some(
    (element) => element.getClientRects().length > 0 && getComputedStyle(element).visibility !== 'hidden',
  );
}

function samplePair(touches: TouchList): Pair | undefined {
  if (touches.length !== 2) return undefined;
  const first = touches[0]!;
  const second = touches[1]!;
  const [a, b] = first.identifier <= second.identifier ? [first, second] : [second, first];
  return {
    a: { id: a.identifier, x: a.clientX, y: a.clientY },
    b: { id: b.identifier, x: b.clientX, y: b.clientY },
    centerX: (a.clientX + b.clientX) / 2,
    centerY: (a.clientY + b.clientY) / 2,
    distance: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY),
  };
}

function rubberBand(raw: number): number {
  if (raw <= 0) return 0;
  if (raw <= 1) return raw;
  return Math.min(1.25, 1 + (raw - 1) * 0.25);
}

/**
 * Recognizes parallel two-finger vertical swipes with interruptible spring-driven modal previews.
 * Stays completely passive during one-finger scrolling and yields to pinch-zoom, terminals, and dialogs.
 */
export function installTouchGestures(handlers: TouchGestureHandlers) {
  let firstFinger: { id: number; x: number; y: number; at: number } | undefined;
  let pair: Pair | undefined;
  let activeReveal:
    | {
        target: GestureRevealTarget;
        direction: GestureRevealDirection;
        lockY: number;
        baseProgress: number;
        rawProgress: number;
        previewed: boolean;
      }
    | undefined;
  let instantTriggered = false;
  let tracking = false;
  let quietUntil = 0;
  let samples: VelocitySample[] = [];

  function recordSample(y: number) {
    const now = performance.now();
    samples.push({ y, at: now });
    const cutoff = now - 90;
    while (samples.length > 2 && samples[0]!.at < cutoff) samples.shift();
  }

  function verticalVelocity(): number {
    if (samples.length < 2) return 0;
    const last = samples[samples.length - 1]!;
    if (performance.now() - last.at > 70) return 0;
    const first = samples[0]!;
    const dt = (last.at - first.at) / 1000;
    if (dt < 0.008) return 0;
    return (last.y - first.y) / dt;
  }

  function detachWindowListeners() {
    pair = undefined;
    activeReveal = undefined;
    instantTriggered = false;
    samples = [];
    if (!tracking) return;
    tracking = false;
    window.removeEventListener('touchmove', onTouchMove, true);
    window.removeEventListener('touchend', onTouchEnd, true);
    window.removeEventListener('touchcancel', onTouchCancel, true);
  }

  function attachWindowListeners(initial: Pair) {
    pair = initial;
    instantTriggered = false;
    samples = [{ y: initial.centerY, at: performance.now() }];
    if (tracking) return;
    tracking = true;
    window.addEventListener('touchmove', onTouchMove, { passive: false, capture: true });
    window.addEventListener('touchend', onTouchEnd, true);
    window.addEventListener('touchcancel', onTouchCancel, true);
  }

  function finishReveal(cancelled: boolean) {
    const reveal = activeReveal;
    if (!reveal) return;
    const sign = reveal.direction === 'down' ? 1 : -1;
    const signedVelocity = sign * verticalVelocity();
    const raw = reveal.rawProgress;
    let commit = false;
    if (!cancelled) {
      if (signedVelocity <= FLING_CANCEL_VELOCITY) commit = false;
      else if (signedVelocity >= FLING_OPEN_VELOCITY && raw >= 0.22) commit = true;
      else commit = raw >= COMMIT_PROGRESS;
    }
    quietUntil = performance.now() + CLICK_QUIET_MS;
    const target = reveal.target;
    if (reveal.previewed) {
      settleGestureReveal(commit, signedVelocity / REVEAL_DISTANCE, (committed) => {
        if (!committed) handlers.cancel(target);
      });
    } else if (commit) {
      // Same gesture and thresholds, but no partial modal, position tracking or spring.
      // Mount the destination on release so its usual reduced-motion fade can run.
      handlers.preview(target);
    }
  }

  function onTouchStart(event: TouchEvent) {
    const config = gestures.value.value;
    if (!config.enabled || (handlers.canTrigger && !handlers.canTrigger())) {
      firstFinger = undefined;
      if (activeReveal) finishReveal(true);
      detachWindowListeners();
      return;
    }

    if (event.touches.length === 1) {
      if (activeReveal) finishReveal(true);
      detachWindowListeners();
      const touch = event.touches[0]!;
      // Allow catching an in-flight gesture reveal even while its modal is mounted.
      if (!gestureReveal.value?.settling && (blockedTarget(touch.target) || blockedTarget(event.target))) {
        firstFinger = undefined;
        return;
      }
      firstFinger = { id: touch.identifier, x: touch.clientX, y: touch.clientY, at: performance.now() };
      return;
    }

    if (event.touches.length !== 2) {
      firstFinger = undefined;
      if (activeReveal) finishReveal(true);
      detachWindowListeners();
      return;
    }

    const initial = samplePair(event.touches);
    if (!initial) return;

    // Catch an in-flight opening or retracting spring mid-air for seamless interruption!
    if (gestureReveal.value?.settling) {
      const caught = catchGestureReveal();
      if (caught) {
        firstFinger = undefined;
        attachWindowListeners(initial);
        activeReveal = {
          target: caught.target,
          direction: caught.direction,
          lockY: initial.centerY,
          baseProgress: caught.progress,
          rawProgress: caught.progress,
          previewed: true,
        };
        return;
      }
    }

    const touches = [event.touches[0]!, event.touches[1]!];
    if (
      event.defaultPrevented ||
      touches.some((touch) => blockedTarget(touch.target)) ||
      blockedTarget(event.target) ||
      hasVisibleOverlay()
    ) {
      firstFinger = undefined;
      detachWindowListeners();
      return;
    }

    if (firstFinger) {
      const prior = touches.find((touch) => touch.identifier === firstFinger!.id);
      if (
        prior &&
        (performance.now() - firstFinger.at > STAGGER_MS ||
          Math.hypot(prior.clientX - firstFinger.x, prior.clientY - firstFinger.y) > STAGGER_DRIFT)
      ) {
        firstFinger = undefined;
        detachWindowListeners();
        return;
      }
    }
    firstFinger = undefined;
    attachWindowListeners(initial);
  }

  function onTouchMove(event: TouchEvent) {
    if (!pair) return;
    if (instantTriggered) {
      if (event.cancelable) event.preventDefault();
      return;
    }
    if (event.defaultPrevented || event.touches.length !== 2) {
      if (activeReveal) finishReveal(true);
      detachWindowListeners();
      return;
    }
    const next = samplePair(event.touches);
    if (!next || next.a.id !== pair.a.id || next.b.id !== pair.b.id) {
      if (activeReveal) finishReveal(true);
      detachWindowListeners();
      return;
    }

    recordSample(next.centerY);

    if (activeReveal) {
      if (event.cancelable) event.preventDefault();
      event.stopPropagation();
      const sign = activeReveal.direction === 'down' ? 1 : -1;
      const raw = activeReveal.baseProgress + (sign * (next.centerY - activeReveal.lockY)) / REVEAL_DISTANCE;
      activeReveal.rawProgress = Math.max(0, raw);
      if (activeReveal.previewed) updateGestureReveal(rubberBand(raw));
      return;
    }

    const dyA = next.a.y - pair.a.y;
    const dyB = next.b.y - pair.b.y;
    const dx = next.centerX - pair.centerX;
    const dy = next.centerY - pair.centerY;
    const absDy = Math.abs(dy);
    const absDx = Math.abs(dx);
    const pinchDelta = Math.abs(next.distance - pair.distance);

    if (pinchDelta > Math.max(MAX_PINCH_BASE, absDy * MAX_PINCH_RATIO) && pinchDelta > absDy) {
      detachWindowListeners();
      return;
    }
    if (absDx >= LOCK_CENTER_DY * 2 && absDx > absDy) {
      detachWindowListeners();
      return;
    }

    const parallelVertical =
      dyA * dyB > 0 &&
      Math.min(Math.abs(dyA), Math.abs(dyB)) >= LOCK_FINGER_DY &&
      absDy >= LOCK_CENTER_DY &&
      absDy >= absDx * VERTICAL_RATIO &&
      pinchDelta <= Math.max(MAX_PINCH_BASE, absDy * MAX_PINCH_RATIO);

    if (!parallelVertical) return;

    const gesture: TouchGestureId = dy > 0 ? 'twoFingerSwipeDown' : 'twoFingerSwipeUp';
    const action = gestures.value.value.bindings[gesture];
    if (action === 'none' || (handlers.canRun && !handlers.canRun(action))) {
      detachWindowListeners();
      return;
    }

    if (event.cancelable) event.preventDefault();
    event.stopPropagation();

    if (isRevealTarget(action)) {
      const direction: GestureRevealDirection = dy > 0 ? 'down' : 'up';
      const previewed = !prefersReducedMotion();
      if (previewed) {
        beginGestureReveal(action, direction);
        handlers.preview(action);
      }
      activeReveal = {
        target: action,
        direction,
        lockY: next.centerY,
        baseProgress: 0,
        rawProgress: 0,
        previewed,
      };
      return;
    }

    if (absDy >= INSTANT_ACTION_DY) {
      instantTriggered = true;
      quietUntil = performance.now() + CLICK_QUIET_MS;
      handlers.trigger(action);
    }
  }

  function onTouchEnd(event: TouchEvent) {
    if (event.touches.length < 2) {
      if (activeReveal) finishReveal(false);
      if (event.touches.length === 0) firstFinger = undefined;
      detachWindowListeners();
    }
  }

  function onTouchCancel(event: TouchEvent) {
    if (event.touches.length < 2) {
      if (activeReveal) finishReveal(true);
      firstFinger = undefined;
      detachWindowListeners();
    }
  }

  function onClick(event: MouseEvent) {
    if (performance.now() < quietUntil) {
      event.preventDefault();
      event.stopPropagation();
    }
  }

  const stopObserving = observeReducedMotion((reduced) => {
    const reveal = gestureReveal.value;
    if (!reduced || !reveal) return;
    // The preference may change with a finger down or during a spring. Take the live
    // preview away; if it was already committing, finish the open immediately.
    if (activeReveal) activeReveal.previewed = false;
    settleGestureReveal(reveal.settling === 'open', 0, (committed) => {
      if (!committed) handlers.cancel(reveal.target);
    });
  });
  document.addEventListener('touchstart', onTouchStart, { passive: true, capture: true });
  document.addEventListener('click', onClick, true);
  return () => {
    stopObserving();
    cancelGestureRevealImmediately();
    detachWindowListeners();
    firstFinger = undefined;
    document.removeEventListener('touchstart', onTouchStart, true);
    document.removeEventListener('click', onClick, true);
  };
}
