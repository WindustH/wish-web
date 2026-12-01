// The compact rail drawer: the conversation is a panel with the rail hidden under its left edge;
// a rightward drag slides the whole panel aside - on a transform, so not one line of it reflows -
// and the words' far right is simply clipped away while it is open. Letting go settles the slide
// at closed (0) or open (44). A vertical drag is the browser's to scroll: the gesture yields the
// moment it sees one, and any surprise (a pointercancel, a second finger, the window losing
// focus) puts everything back exactly as it was, so the drawer can never lock up.
//
// What it touches: pointer listeners on .chatlog-wrap (never the scroll container itself), the
// classes rail-gesture / rail-settling on .chatlog, rail-out / rail-settling on .chatlog-wrap,
// and the content panel transform. No inherited custom property is changed during a drag,
// so the browser need not invalidate styles for every message descendant.
import { onScopeDispose, ref, watch, type Ref } from 'vue';
import { useReducedMotion } from '../../ui/motion/reducedMotion.ts';

export const RAIL_DRAWER_WIDTH = 44; // px the panel slides aside when the drawer stands open
const LANE = RAIL_DRAWER_WIDTH;
const LOCK = 10; // px of travel before the gesture owns the drag
const BIAS = 1.5; // horizontal must beat vertical by this much to lock
const FLICK = 0.3; // px/ms that settles the drawer on its own
const SETTLE = 200; // ms the settle animation runs

export function useRailSwipe(options: {
  wrap: Ref<HTMLElement | null>;
  scroll: Ref<HTMLElement | null>;
  content: Ref<HTMLElement | null>;
  enabled: Ref<boolean>;
  allowMouse?: Readonly<Ref<boolean>>;
}) {
  /** Whether the drawer stands open. Kept across session switches, a pane-level preference. */
  const open = ref(false);
  const reduced = useReducedMotion();

  type Phase = 'idle' | 'pending' | 'locked';
  let phase: Phase = 'idle';
  let pointerId = -1;
  const pointers = new Set<number>();
  let frame = 0;
  let pendingX = 0;
  let startX = 0;
  let startY = 0;
  let fromOpen = false;
  let samples: { x: number; t: number }[] = [];
  let settling = 0;

  const wrap = () => options.wrap.value;
  const scroll = () => options.scroll.value;

  // The drawer's whole state is one number on one element: the offset the content translates by
  // and the rail slides in to. Nothing here can reflow a line.
  function setX(x: number) {
    const content = options.content.value;
    if (content) content.style.transform = `translate3d(${x}px, 0, 0)`;
    wrap()?.classList.toggle('rail-out', x > 0);
  }
  function cancelFrame() {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
  }
  function scheduleX(x: number) {
    pendingX = x;
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      setX(pendingX);
    });
  }
  function classes(gesture: boolean, settle: boolean) {
    scroll()?.classList.toggle('rail-gesture', gesture);
    scroll()?.classList.toggle('rail-settling', settle);
    wrap()?.classList.toggle('rail-settling', settle);
  }
  // Letting go: the slide settles at closed or open, one 180ms ease - the only change is the
  // transform's value.
  function settle(toOpen: boolean) {
    cancelFrame();
    open.value = toOpen;
    classes(false, !reduced.value);
    setX(toOpen ? LANE : 0);
    clearTimeout(settling);
    if (!reduced.value) settling = window.setTimeout(() => classes(false, false), SETTLE);
  }
  function end() {
    if (phase === 'idle') return;
    try {
      wrap()?.releasePointerCapture(pointerId);
    } catch {
      /* already gone */
    }
    phase = 'idle';
  }
  // The way out of every surprise: settle back to the state that was, no opinion changed.
  function bail() {
    if (phase === 'idle') return;
    end();
    settle(open.value);
  }

  function onDown(event: PointerEvent) {
    if (!options.enabled.value || event.button !== 0) return;
    if (event.pointerType === 'mouse' && options.allowMouse?.value === false) return;
    pointers.add(event.pointerId);
    if (pointers.size > 1) {
      bail();
      return;
    }
    if (!event.isPrimary) return;
    // A block that scrolls sideways scrolls itself; the gesture stays out of its way.
    const hscroll =
      (event.target as HTMLElement | null)?.closest('pre, [data-hscroll]') ??
      (event.target as HTMLElement | null)?.closest('table');
    if (hscroll && hscroll.scrollWidth > hscroll.clientWidth) return;
    phase = 'pending';
    pointerId = event.pointerId;
    startX = event.clientX;
    startY = event.clientY;
    fromOpen = open.value;
    samples = [{ x: event.clientX, t: event.timeStamp }];
  }

  function onMove(event: PointerEvent) {
    if (phase === 'idle' || event.pointerId !== pointerId) return;
    const dx = event.clientX - startX,
      dy = event.clientY - startY;
    if (phase === 'pending') {
      if (Math.abs(dy) > LOCK && Math.abs(dy) > Math.abs(dx)) {
        phase = 'idle';
        return;
      } // the browser is scrolling: let it
      if (Math.abs(dx) <= LOCK || Math.abs(dx) < Math.abs(dy) * BIAS) return;
      phase = 'locked';
      try {
        wrap()?.setPointerCapture(pointerId);
      } catch {
        /* gone: the handlers below reset */
      }
      clearTimeout(settling);
      classes(true, false);
    }
    event.preventDefault();
    const now = event.timeStamp;
    samples.push({ x: event.clientX, t: now });
    while (samples.length > 2 && now - samples[0]!.t > 100) samples.shift();
    if (!reduced.value) scheduleX(Math.max(0, Math.min(LANE, (fromOpen ? LANE : 0) + dx)));
  }

  function onUp(event: PointerEvent) {
    pointers.delete(event.pointerId);
    if (event.pointerId !== pointerId) return;
    if (phase === 'pending') {
      phase = 'idle';
      return;
    } // a tap or an abandoned touch: nothing to settle
    if (phase !== 'locked') return;
    end();
    const reveal = Math.max(0, Math.min(LANE, (fromOpen ? LANE : 0) + (event.clientX - startX)));
    const first = samples[0]!,
      last = samples.at(-1)!;
    const speed = last.t > first.t ? (last.x - first.x) / (last.t - first.t) : 0;
    settle(speed > FLICK ? true : speed < -FLICK ? false : reveal > LANE / 2);
  }

  function onCancel(event: PointerEvent) {
    pointers.delete(event.pointerId);
    if (event.pointerId === pointerId) bail();
  }

  let bound: HTMLElement | null = null;
  function attach(el: HTMLElement | null) {
    if (bound === el) return;
    if (bound) {
      bound.removeEventListener('pointerdown', onDown);
      bound.removeEventListener('pointermove', onMove);
      end();
      pointers.clear();
      cancelFrame();
      clearTimeout(settling);
      classes(false, false);
      setX(0);
      open.value = false;
    }
    bound = el;
    if (el) {
      el.addEventListener('pointerdown', onDown);
      el.addEventListener('pointermove', onMove, { passive: false });
    }
  }
  watch([options.wrap, options.enabled], ([el, on]) => attach(on ? (el as HTMLElement | null) : null), {
    immediate: true,
  });
  watch(reduced, (matches) => {
    if (!matches || !bound) return;
    cancelFrame();
    clearTimeout(settling);
    classes(phase === 'locked', false);
    setX(open.value ? LANE : 0);
  });
  const onBlur = () => {
    pointers.clear();
    bail();
  };
  // A pending gesture has not captured the pointer yet. Its release can be outside
  // the panel; listening only on the panel leaves a phantom finger forever.
  window.addEventListener('pointerup', onUp, true);
  window.addEventListener('pointercancel', onCancel, true);
  window.addEventListener('blur', onBlur);
  onScopeDispose(() => {
    attach(null);
    window.removeEventListener('blur', onBlur);
    window.removeEventListener('pointerup', onUp, true);
    window.removeEventListener('pointercancel', onCancel, true);
    cancelFrame();
    clearTimeout(settling);
  });

  function toggle() {
    if (!options.enabled.value) return;
    end();
    pointers.clear();
    settle(!open.value);
  }

  return { open, toggle };
}
