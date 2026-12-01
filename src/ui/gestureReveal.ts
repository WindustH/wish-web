import { shallowRef } from 'vue';
import { animate, motionValue, type AnimationPlaybackControls } from 'motion-v';
import { prefersReducedMotion } from './motion/reducedMotion.ts';

export type GestureRevealTarget = 'commandPalette' | 'quickSwitchSessions' | 'quickSwitchFiles';
export type GestureRevealDirection = 'down' | 'up';

export interface GestureRevealState {
  target: GestureRevealTarget;
  direction: GestureRevealDirection;
  progress: number;
  dragging: boolean;
  settling: 'open' | 'cancel' | null;
}

const SPRING = { type: 'spring', bounce: 0, visualDuration: 0.24 } as const;

export const gestureReveal = shallowRef<GestureRevealState | null>(null);
export const lastGestureCommit = shallowRef<{ target: GestureRevealTarget; token: number } | null>(null);
let commitToken = 0;
const skippedExitTarget = shallowRef<GestureRevealTarget | null>(null);

const progressValue = motionValue(0);
let activeStop: (() => void) | undefined;

function stopSpring() {
  activeStop?.();
  activeStop = undefined;
}

export function consumeSkipGestureExit(target: GestureRevealTarget): boolean {
  if (skippedExitTarget.value !== target) return false;
  skippedExitTarget.value = null;
  return true;
}

export function beginGestureReveal(target: GestureRevealTarget, direction: GestureRevealDirection) {
  stopSpring();
  skippedExitTarget.value = null;
  progressValue.jump(0);
  gestureReveal.value = { target, direction, progress: 0, dragging: true, settling: null };
}

export function updateGestureReveal(progress: number) {
  const current = gestureReveal.value;
  if (!current || !current.dragging) return;
  const clamped = Math.max(0, Math.min(1.25, progress));
  progressValue.set(clamped);
  gestureReveal.value = { ...current, progress: clamped };
}

/** Catch an in-flight open or retract spring mid-air so the user can reverse or continue it. */
export function catchGestureReveal(): GestureRevealState | null {
  const current = gestureReveal.value;
  if (!current) return null;
  stopSpring();
  skippedExitTarget.value = null;
  const next: GestureRevealState = { ...current, dragging: true, settling: null };
  gestureReveal.value = next;
  return next;
}

export function settleGestureReveal(commit: boolean, velocity: number, onSettled: (committed: boolean) => void) {
  const current = gestureReveal.value;
  if (!current) return;
  stopSpring();
  const target = current.target;
  const direction = current.direction;
  const to = commit ? 1 : 0;

  const finish = () => {
    activeStop = undefined;
    if (!commit) skippedExitTarget.value = target;
    else lastGestureCommit.value = { target, token: ++commitToken };
    gestureReveal.value = null;
    onSettled(commit);
    if (!commit) {
      queueMicrotask(() => {
        if (skippedExitTarget.value === target) skippedExitTarget.value = null;
      });
    }
  };

  if (prefersReducedMotion() || Math.abs(current.progress - to) < 0.005) {
    progressValue.jump(to);
    finish();
    return;
  }

  let finished = false;
  let controls: AnimationPlaybackControls | undefined;
  const done = () => {
    if (finished) return;
    finished = true;
    unwatch();
    controls?.stop();
    progressValue.jump(to);
    finish();
  };

  gestureReveal.value = {
    target,
    direction,
    progress: current.progress,
    dragging: false,
    settling: commit ? 'open' : 'cancel',
  };
  const unwatch = progressValue.on('change', (value) => {
    if (finished) return;
    const clamped = Math.max(0, Math.min(1.25, value));
    gestureReveal.value = {
      target,
      direction,
      progress: clamped,
      dragging: false,
      settling: commit ? 'open' : 'cancel',
    };
    if (
      (!commit && clamped <= 0.004) ||
      (commit && Math.abs(clamped - 1) <= 0.003 && Math.abs(progressValue.getVelocity()) < 0.15)
    ) {
      done();
    }
  });
  controls = animate(progressValue, to, { ...SPRING, velocity, onComplete: done });
  activeStop = () => {
    if (finished) return;
    finished = true;
    unwatch();
    controls?.stop();
  };
}

export function cancelGestureRevealImmediately() {
  stopSpring();
  skippedExitTarget.value = null;
  gestureReveal.value = null;
}
