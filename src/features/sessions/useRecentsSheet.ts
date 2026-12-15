import { isIosTraversal } from '../shell/iosNavigation.ts';
import { onBeforeUnmount, watch, type Ref } from 'vue';
import { useRouter, type Router } from 'vue-router';
import { animate, motionValue, type AnimationPlaybackControls, type MotionValue } from 'motion-v';
import { useIsMobile } from '../../ui/composables/useMedia.ts';
import { noteSwallowedClick, noteTouchAction } from '../../ui/interactionSignals.ts';
import { clearRecentsTransition, paintRecentsTransition } from './recentsTransition.ts';
import { REDUCED_FADE_MS, REDUCED_MOTION_QUERY } from '../../ui/motion/reducedMotion.ts';

// On a phone the full session list is a sheet over the home page. Its two resting places are the
// two routes - closed on /sessions, open on /sessions/all - and between them it follows a finger or
// a spring (Motion's, which carries the finger's speed on and can be caught mid-way). The home
// view crossfades to the folder-aware full list, which rises a little as a whole. These lists do
// not share an ordering, so no individual rows are matched or moved between them. A swipe up on the
// recent rows opens it, a pull down at the top of the list closes it; a touch while it moves takes
// hold of it where it is. A pull down on the recent rows only stretches them. Taps, links and the
// back button move it along the same path. Motion stops at the end it heads for, never past it.
// A tap can catch the spring without changing its destination. Only the clear incoming view accepts it.
const FLING = 350; // px/s of release that decides the way on its own
const SLOP = 6; // px a finger moves before it drags rather than taps
const MAX_STRETCH = 96; // px the recent rows stretch at most
const SPRING = { type: 'spring', bounce: 0, visualDuration: 0.24 } as const;

const restOf = (name: unknown) =>
  name === 'all-sessions' ? 1 : name === 'sessions' || name === 'new-chat' ? 0 : undefined;

/** Back to the home page: back through history when that is where the list was opened from. */
export function goHome(router: Router) {
  if (window.history.state?.back === '/sessions') router.back();
  else void router.push('/sessions');
}

// How far a pull of `distance` px stretches: less and less, never past MAX_STRETCH.
const stretchOf = (distance: number) => MAX_STRETCH * (1 - 1 / (1 + Math.max(0, distance) / (MAX_STRETCH * 2)));
const pullOf = (offset: number) => MAX_STRETCH * 2 * (1 / (1 - Math.min(offset, MAX_STRETCH - 1) / MAX_STRETCH) - 1);

// Springs `value` to `to` and stops it there the moment it gets there, rather than letting it
// swing past and back. Stopped before then, it lets go of the value entirely: a spring stopped
// mid-way must not later snap the value to where it was heading.
function settleAt(value: MotionValue<number>, to: number, done: () => void): { stop: () => void } {
  let finished = false;
  let controls: AnimationPlaybackControls | undefined;
  const finish = () => {
    if (finished) return;
    finished = true;
    unwatch();
    controls?.stop();
    value.jump(to);
    done();
  };
  const from = value.get();
  const unwatch = value.on('change', (current) => {
    if ((current - to) * (from - to) <= 0) finish();
  });
  controls = animate(value, to, { ...SPRING, velocity: value.getVelocity(), onComplete: finish });
  return {
    stop: () => {
      finished = true;
      unwatch();
      controls?.stop();
    },
  };
}

export function useRecentsSheet(split: Ref<HTMLElement | null>) {
  const router = useRouter();
  // This page can be cached with a frozen injected route. Animation ownership follows
  // the actual router, including navigation away while a spring is still running.
  const route = router.currentRoute;
  const phone = useIsMobile();
  const reduced = matchMedia(REDUCED_MOTION_QUERY);

  const progress = motionValue(restOf(route.value.name) ?? 0); // 0 closed, 1 open
  const stretch = motionValue(0);
  let settling: { stop: () => void; commit: boolean } | undefined;
  let lastRest: 0 | 1 | undefined;
  let fade: Animation | undefined;
  let target: 0 | 1 = progress.get() ? 1 : 0;
  let shift = 120; // px of finger travel between closed and open
  let quietUntil = 0; // a click before this time (performance.now) ends a drag, not opens anything
  let stretching: { stop: () => void } | undefined;
  type Drag = { kind: 'open' | 'close' | 'hold'; mode?: 'sheet' | 'stretch'; x: number; y: number; from: number };
  let drag: Drag | undefined;
  let navigating = false;
  let pendingNavigation: object | undefined;

  const sheet = () => split.value?.querySelector<HTMLElement>(':scope > #session-list') ?? null;
  const home = () => split.value?.querySelector<HTMLElement>(':scope > .content-pane') ?? null;
  const recents = () => home()?.querySelector<HTMLElement>('.recent-sessions') ?? null;
  const moving = () => !!settling || drag?.mode === 'sheet' || (progress.get() > 0 && progress.get() < 1);

  // Gesture distance depends on the viewport, never on which rows a folder happens to show.
  function measure() {
    shift = Math.max(120, Math.min(320, (split.value?.clientHeight ?? 0) * 0.35));
  }

  // The two whole views crossfade; the full list also makes a small upward move.
  function paint() {
    const rest = restOf(route.value.name);
    if (!phone.value || rest === undefined) return;
    const pane = sheet(),
      page = home();
    if (!pane || !page) return;
    if (reduced.matches) {
      // Only a committed route change affects the visible sheet; finger progress is just input.
      if (drag?.mode === 'sheet') return;
      paintRecentsTransition(pane, page, rest, false);
      if (lastRest !== undefined && lastRest !== rest) {
        fade?.cancel();
        fade = (rest ? pane : page).animate([{ opacity: 0 }, { opacity: 1 }], REDUCED_FADE_MS);
      }
    } else {
      const inFlight = moving();
      paintRecentsTransition(
        pane,
        page,
        progress.get(),
        inFlight,
        inFlight && drag?.mode !== 'sheet' ? target : undefined,
      );
    }
    lastRest = rest;
  }
  progress.on('change', paint);
  stretch.on('change', (offset) => {
    const node = recents();
    if (node) node.style.translate = offset > 0.1 ? `0 ${offset}px` : '';
  });

  function clear() {
    fade?.cancel();
    fade = undefined;
    lastRest = undefined;
    settling?.stop();
    settling = undefined;
    stretching?.stop();
    stretching = undefined;
    stretch.jump(0);
    drag = undefined;
    clearRecentsTransition(sheet(), home());
  }

  // Once at rest, the route follows where the sheet came to rest.
  function arrive(commit: boolean) {
    settling = undefined;
    paint();
    if (!commit || navigating || restOf(route.value.name) === undefined) return;
    const rest = restOf(route.value.name);
    if (progress.get() === 1 && rest !== 1) void router.push('/sessions/all');
    else if (progress.get() === 0 && rest !== 0) goHome(router);
  }

  function settle(to: 0 | 1, commit = false) {
    target = to;
    settling?.stop();
    if (reduced.matches || progress.get() === to) {
      settling = undefined;
      progress.jump(to);
      arrive(commit);
      return;
    }
    // Install ownership before starting: even a synchronous completion must clear it.
    const owner = { stop: () => {}, commit };
    settling = owner;
    owner.stop = settleAt(progress, to, () => {
      if (settling === owner) arrive(commit);
    }).stop;
    paint();
  }

  function onTouchStart(event: TouchEvent) {
    drag = undefined;
    // Whatever the last touch was, this one is new; only its own drag may keep its click.
    quietUntil = 0;
    const touch = event.touches[0];
    if (navigating || !phone.value || restOf(route.value.name) === undefined || event.touches.length !== 1 || !touch)
      return;
    const at = event.target as Element;
    const name = route.value.name;
    let kind: Drag['kind'] | undefined;
    if (moving()) kind = 'hold';
    else if (restOf(name) === 0 && !progress.get() && at.closest('.recent-sessions')) kind = 'open';
    else if (name === 'all-sessions' && progress.get() === 1 && at.closest('#session-list')) {
      const list = sheet()?.querySelector<HTMLElement>('.sl-scroll');
      if (!at.closest('.sl-scroll') || !list || list.scrollTop <= 0) kind = 'close';
    }
    if (!kind) return;
    // Taking hold stops it where it is.
    if (kind === 'hold') {
      // An inert surface hits the split itself. Do not let a delayed compatibility
      // click land on a row that becomes interactive after the finger lifts.
      if (at === split.value) quietUntil = performance.now() + 400;
      settling?.stop();
      settling = undefined;
    }
    stretching?.stop();
    stretching = undefined;
    drag = { kind, x: touch.clientX, y: touch.clientY, from: 0 };
  }

  function onTouchMove(event: TouchEvent) {
    // Inner regions get the movement first and may consume their own gesture.
    if (event.defaultPrevented) {
      const interrupted = drag;
      drag = undefined;
      // A child selecting rows/text can take over after we caught the spring.
      // Release ownership and finish the visual transition instead of stranding it.
      if (interrupted && moving()) settle(restOf(route.value.name) ?? target);
      return;
    }
    const touch = event.touches[0];
    if (!drag || !touch) return;
    if (!drag.mode) {
      const dx = touch.clientX - drag.x,
        dy = touch.clientY - drag.y;
      // A finger that only trembles is still tapping: its click stays its own.
      if (Math.hypot(dx, dy) < SLOP) return;
      if (drag.kind === 'hold') drag.mode = 'sheet';
      else if (Math.abs(dx) > Math.abs(dy)) {
        drag = undefined;
        return;
      } else if (drag.kind === 'close') {
        if (dy < 0) {
          drag = undefined;
          return;
        } // scrolling the list
        measure();
        drag.mode = 'sheet';
      } else {
        // On the home page: up opens, down stretches, unless the page itself scrolls that way first.
        const page = home()?.querySelector<HTMLElement>('.start-chat');
        if (page && (dy < 0 ? page.scrollTop + page.clientHeight < page.scrollHeight - 1 : page.scrollTop > 0)) {
          drag = undefined;
          return;
        }
        if (dy < 0) {
          const list = sheet()?.querySelector<HTMLElement>('.sl-scroll');
          if (list) list.scrollTop = 0;
          measure();
          drag.mode = 'sheet';
        } else if (reduced.matches) {
          drag = undefined;
          return;
        } else drag.mode = 'stretch';
      }
      // Moves count from here, so the content does not jump by what it took to decide.
      drag.y = touch.clientY;
      drag.from = drag.mode === 'sheet' ? progress.get() : pullOf(stretch.get());
    }
    event.preventDefault();
    event.stopPropagation();
    const moved = touch.clientY - drag.y;
    if (drag.mode === 'sheet') progress.set(Math.min(1, Math.max(0, drag.from - moved / shift)));
    else stretch.set(stretchOf(drag.from + moved));
  }

  function onTouchEnd(event: TouchEvent) {
    const ended = drag;
    drag = undefined;
    if (!ended) return;
    if (ended.mode) quietUntil = performance.now() + 400;
    if (ended.mode === 'stretch') {
      noteTouchAction('recents stretch', () => stretch.get() === 0);
      stretching = settleAt(stretch, 0, () => {
        stretching = undefined;
      });
      return;
    }
    if (ended.mode !== 'sheet') {
      // A tap during the first half of Back must not reopen the departing list.
      if (ended.kind === 'hold') settle(target, true);
      return;
    }
    const value = progress.get();
    const speed = -progress.getVelocity() * shift; // px/s, down
    let to: 0 | 1;
    if (event.type === 'touchcancel')
      to = reduced.matches ? (restOf(route.value.name) ?? target) : value >= 0.5 ? 1 : 0;
    else if (Math.abs(speed) > FLING) to = speed < 0 ? 1 : 0;
    // A third of the way either way commits.
    else if (ended.kind === 'open') to = value > 1 / 3 ? 1 : 0;
    else if (ended.kind === 'close') to = value < 2 / 3 ? 0 : 1;
    else to = value >= 0.5 ? 1 : 0;
    noteTouchAction('recents sheet', () => !moving() && progress.get() === to && restOf(route.value.name) === to);
    settle(to, true);
  }

  // Inner regions may stop the terminal event as well as movement. Capture only
  // schedules cleanup; their handlers still get to finish before ownership is released.
  function onTouchFinished() {
    const owned = drag;
    setTimeout(() => {
      if (!owned || drag !== owned || navigating) return;
      drag = undefined;
      if (owned.mode === 'stretch') stretch.jump(0);
      else if (moving()) settle(restOf(route.value.name) ?? target);
    }, 0);
  }

  function onClick(event: MouseEvent) {
    if (performance.now() >= quietUntil) return;
    quietUntil = 0;
    event.preventDefault();
    event.stopPropagation();
    noteSwallowedClick('recents sheet: the touch dragged it');
  }

  watch(
    [split, phone, () => restOf(route.value.name) !== undefined],
    ([element, mobile, sheetRoute], _, cleanup) => {
      if (!element || !mobile || !sheetRoute) return;
      element.addEventListener('touchstart', onTouchStart, { passive: true });
      element.addEventListener('touchmove', onTouchMove, { passive: false });
      element.addEventListener('touchend', onTouchFinished, true);
      element.addEventListener('touchcancel', onTouchFinished, true);
      element.addEventListener('touchend', onTouchEnd);
      element.addEventListener('touchcancel', onTouchEnd);
      element.addEventListener('click', onClick, true);
      cleanup(() => {
        element.removeEventListener('touchstart', onTouchStart);
        element.removeEventListener('touchmove', onTouchMove);
        element.removeEventListener('touchend', onTouchFinished, true);
        element.removeEventListener('touchcancel', onTouchFinished, true);
        element.removeEventListener('touchend', onTouchEnd);
        element.removeEventListener('touchcancel', onTouchEnd);
        element.removeEventListener('click', onClick, true);
      });
    },
    { immediate: true },
  );

  function followRoute() {
    if (navigating) return;
    const rest = restOf(route.value.name);
    if (!phone.value || rest === undefined) {
      clear();
      progress.jump(rest ?? 0);
      target = rest ?? 0;
      return;
    }
    if (drag?.mode === 'sheet') return;
    if (!settling && progress.get() === rest) {
      paint();
      return;
    }
    if (!moving()) measure();
    // Route changes only animate; they never initiate another navigation on completion.
    settle(rest);
  }
  const stopBeforeNavigation = router.beforeEach((to) => {
    pendingNavigation = to;
    navigating = true;
    settling?.stop();
    settling = undefined;
    stretching?.stop();
    stretching = undefined;
    stretch.jump(0);
    drag = undefined;
    quietUntil = 0;
  });
  const stopAfterNavigation = router.afterEach((to, from, failure) => {
    if (pendingNavigation && pendingNavigation !== to) return;
    pendingNavigation = undefined;
    navigating = false;
    // Only animate between the two sheet routes. Returning from a conversation
    // restores an already-open list; painting it closed first reveals Home.
    const rest = restOf(to.name);
    // New chat uses the home layout but is a separate visit. Reveal it immediately
    // so its input isn't inert when the tap that opened it requests the IME.
    if (
      !failure &&
      rest !== undefined &&
      (isIosTraversal(to) || restOf(from.name) === undefined || to.name === 'new-chat' || from.name === 'new-chat')
    ) {
      target = rest;
      progress.jump(rest);
    }
    followRoute();
  });
  const stopNavigationError = router.onError((_error, to) => {
    if (pendingNavigation && pendingNavigation !== to) return;
    pendingNavigation = undefined;
    navigating = false;
    followRoute();
  });
  watch([() => route.value.name, phone, split], followRoute, { immediate: true, flush: 'post' });

  function onMotionChange() {
    fade?.cancel();
    fade = undefined;
    if (!reduced.matches) return;
    stretching?.stop();
    stretching = undefined;
    stretch.jump(0);
    drag = undefined;
    const rest = restOf(route.value.name);
    if (rest !== undefined && phone.value) settle(settling ? target : rest, settling?.commit);
  }
  reduced.addEventListener('change', onMotionChange);
  onBeforeUnmount(() => {
    reduced.removeEventListener('change', onMotionChange);
    stopBeforeNavigation();
    stopAfterNavigation();
    stopNavigationError();
    clear();
    progress.destroy();
    stretch.destroy();
  });
}
