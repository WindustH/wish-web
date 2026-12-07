import { ref, computed, watch, nextTick, type Ref } from 'vue';
import { cfg } from '../../core/config.ts';
import type { ChatApi } from '../../core/state/chatSlice.ts';
import { glideToEnd } from './glide.ts';

const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r(null)));

// The viewport consumes a narrow history port. It does not own the session singleton,
// transport, or delivery lifecycle; callers can supply an isolated conversation.
export type ScrollHistory = Pick<
  ChatApi,
  | 'entries'
  | 'hasMoreBefore'
  | 'hasMoreAfter'
  | 'loadingInitial'
  | 'loadingOlder'
  | 'loadingNewer'
  | 'loadOlder'
  | 'fetchNewer'
  | 'jumpToLatest'
  | 'sentRun'
>;

export interface UseChatScrollOptions {
  history: ScrollHistory;
  scrollEl: Ref<HTMLElement | null>;
  groups: Ref<any[]>;
  sessionId: Ref<string>;
  pageActive: Ref<boolean>;
  running: Ref<boolean | undefined>;
  streamState: Ref<any>;
  owns: (gen: number) => boolean;
  getEpoch: () => number;
  captureOlderAnchor?: (ownsAnchor: () => boolean) => { restore(): void; release(): void } | undefined;
}

export function useChatScroll(options: UseChatScrollOptions) {
  const { history: chat, scrollEl, groups, sessionId, pageActive, running, streamState, owns, getEpoch } = options;
  // A jump to the latest glides; any hand on the list stops it.
  let cancelGlide = () => {};

  let pageAway = false;
  const stick = ref(true);
  const lastScrollIntent = ref(-Infinity);
  const markIntent = () => (lastScrollIntent.value = performance.now());
  let direction: 'history' | 'latest' | undefined;
  const nearTop = ref(false);
  const nearBottom = ref(false);
  const farUp = ref(false);

  function measureScroll() {
    if (!pageActive.value || scrollbarHeld.value) return;
    const el = scrollEl.value;
    if (!el) return;
    const fromTop = el.scrollTop;
    const fromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    // Restore follow only once the user actually reaches the bottom. A wide
    // threshold snapped over persistent error cards during ordinary scrolling.
    if (!stick.value && direction === 'latest' && !chat.hasMoreAfter.value && fromBottom <= 2) {
      stick.value = true;
    }
    nearTop.value = fromTop < cfg.history.prefetchOlderTriggerPx;
    nearBottom.value = fromBottom < cfg.history.fetchNewerTriggerPx;
    farUp.value = fromBottom > cfg.history.jumpLatestDistancePx;
  }

  // Leaving auto-follow alone is not enough to warrant a floating button.
  // When newer history pages remain unloaded, the real latest message is
  // beyond this rendered segment even if its local bottom is close.
  const showJump = computed(() => farUp.value || chat.hasMoreAfter.value);

  function scrollIntent(toward: 'history' | 'latest') {
    markIntent();
    direction = toward;
    if (toward === 'history') {
      stick.value = false;
      pausedFill = null;
      // A folded page may have no scroll range at all. Upward intent must still reach
      // older history: the browser cannot emit a scroll event when scrollTop is already 0.
      if (scrollEl.value?.scrollTop === 0) void loadOlderAnchored(true);
    }
  }

  function onWheel(event: WheelEvent) {
    cancelGlide();
    if (event.deltaY) scrollIntent(event.deltaY < 0 ? 'history' : 'latest');
    const el = scrollEl.value;
    // A wheel over one of the log's own overlays (the activity rail, the jump button) is not
    // inside the scroll container: the browser walks the target's ancestors, finds nothing that
    // may scroll, and moves nothing - the log locks up mid-stream. Carry such a wheel ourselves.
    // Intent first, then the write: the write fires a scroll, and a still-sticking log would be
    // dragged back to its bottom on the next frame.
    if (!el || el.contains(event.target as Node)) return;
    // deltaMode: 0 = pixels (Chrome's wheel, 1:1 as measured), 1 = lines, 2 = pages.
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? el.clientHeight : 1;
    const max = Math.max(0, el.scrollHeight - el.clientHeight);
    el.scrollTop = Math.max(0, Math.min(el.scrollTop + event.deltaY * unit, max));
  }

  let touchY: number | undefined;
  // A finger that came down on an overlay cannot pan the log either: same ancestor walk, same
  // nothing. Pan it by hand for that one gesture - no momentum, a documented trade-off the real
  // fix (the hidden rail taking no hits) mostly makes moot.
  let panFrom: { y: number; top: number } | null = null;
  function onTouchStart(event: TouchEvent) {
    markIntent();
    cancelGlide();
    const point = event.touches[0];
    touchY = point?.clientY;
    const el = scrollEl.value;
    panFrom = el && point && !el.contains(event.target as Node) ? { y: point.clientY, top: el.scrollTop } : null;
  }
  function onTouchMove(event: TouchEvent) {
    const next = event.touches[0]?.clientY;
    if (next != null && touchY != null && next !== touchY) {
      scrollIntent(next > touchY ? 'history' : 'latest');
    }
    touchY = next;
    const el = scrollEl.value;
    if (panFrom && el && next != null) {
      const max = Math.max(0, el.scrollHeight - el.clientHeight);
      el.scrollTop = Math.max(0, Math.min(panFrom.top + (panFrom.y - next), max));
    }
  }

  function onTouchEnd() {
    touchY = undefined;
    panFrom = null;
  }

  function onKeydown(event: KeyboardEvent) {
    cancelGlide();
    if (['ArrowUp', 'PageUp', 'Home'].includes(event.key) || (event.key === ' ' && event.shiftKey)) {
      scrollIntent('history');
    } else if (['ArrowDown', 'PageDown', 'End', ' '].includes(event.key)) {
      scrollIntent('latest');
    }
  }

  // ── Scrollbar Drag & Hold ───────────────────────────────────────────
  const scrollbarHeld = ref(false);
  let releaseMerge: (() => void) | undefined;
  let mergeReady: Promise<void> | undefined;
  let dragOffset = 0;
  let scrollbarReleaseTimer: ReturnType<typeof setTimeout> | undefined;
  // Pointerup may be lost outside the browser. Do not leave pagination and
  // scroll measurement waiting forever on a drag that no longer exists.
  function armScrollbarRelease() {
    clearTimeout(scrollbarReleaseTimer);
    scrollbarReleaseTimer = setTimeout(releaseScrollbar, 3000);
  }

  function beforeHistoryMerge() {
    return mergeReady;
  }

  function onPointerDown(event: PointerEvent) {
    markIntent();
    cancelGlide();
    const el = scrollEl.value;
    if (!el || scrollbarHeld.value || event.button !== 0 || event.pointerType !== 'mouse' || event.target !== el) {
      return;
    }
    const rect = el.getBoundingClientRect();
    const gutter = el.offsetWidth - el.clientWidth;
    if (event.clientX < rect.right - Math.max(gutter, 12)) return;
    scrollbarHeld.value = true;
    armScrollbarRelease();
    stick.value = false;
    direction = undefined;
    dragOffset = el.scrollTop;
    mergeReady = new Promise<void>((resolve) => {
      releaseMerge = resolve;
    });
  }

  function releaseScrollbar() {
    clearTimeout(scrollbarReleaseTimer);
    scrollbarReleaseTimer = undefined;
    if (!scrollbarHeld.value) return;
    scrollbarHeld.value = false;
    releaseMerge?.();
    releaseMerge = undefined;
    mergeReady = undefined;
    nextTick(onScroll);
  }

  function onPointerMove(event: PointerEvent) {
    if (!scrollbarHeld.value) return;
    if (!(event.buttons & 1)) releaseScrollbar();
    else armScrollbarRelease();
  }

  // Native text selection can auto-scroll without wheel/touch input. Release
  // tail-follow before virtual row measurements pull that selection back down.
  watch(scrollEl, (el, _, cleanup) => {
    const doc = el?.ownerDocument;
    if (!doc) return;
    const selectionChanged = () => {
      const selection = doc.getSelection();
      if (!pageActive.value || !selection || selection.isCollapsed || !el.contains(selection.anchorNode)) return;
      cancelGlide();
      scrollIntent('history');
    };
    doc.addEventListener('selectionchange', selectionChanged);
    cleanup(() => doc.removeEventListener('selectionchange', selectionChanged));
  });

  watch(scrollEl, (el, _, cleanup) => {
    if (!el) return;
    window.addEventListener('pointerup', releaseScrollbar, true);
    window.addEventListener('pointercancel', releaseScrollbar, true);
    window.addEventListener('blur', releaseScrollbar);
    window.addEventListener('pointermove', onPointerMove, true);
    cleanup(() => {
      window.removeEventListener('pointerup', releaseScrollbar, true);
      window.removeEventListener('pointercancel', releaseScrollbar, true);
      window.removeEventListener('blur', releaseScrollbar);
      window.removeEventListener('pointermove', onPointerMove, true);
      releaseScrollbar();
    });
  });

  watch(pageActive, (active) => {
    if (!active) {
      pageAway = true;
      releaseScrollbar();
    }
  });
  watch(sessionId, releaseScrollbar);

  // ── History Pagination ──────────────────────────────────────────────
  let loadingOlderBusy = false;
  let chained = 0;
  let pausedFill: { session: string; oldest: number | undefined } | null = null;
  watch(
    chat.loadingInitial,
    (loading) => {
      if (loading) pausedFill = null;
    },
    { flush: 'sync' },
  );

  async function loadOlderAnchored(reportError = false) {
    if (
      loadingOlderBusy ||
      scrollbarHeld.value ||
      !pageActive.value ||
      chat.loadingInitial.value ||
      chat.loadingOlder.value ||
      !chat.hasMoreBefore.value ||
      !scrollEl.value
    )
      return;
    loadingOlderBusy = true;
    const gen = getEpoch();
    const oldest = chat.entries.value[0]?.seq;
    const held: { anchor?: ReturnType<NonNullable<UseChatScrollOptions['captureOlderAnchor']>> } = {};
    const element = scrollEl.value;
    const owner = sessionId.value;
    try {
      const added = await chat.loadOlder({
        reportError,
        beforeMerge: async () => {
          await beforeHistoryMerge();
          const intent = lastScrollIntent.value;
          const ownsAnchor = () =>
            owns(gen) &&
            pageActive.value &&
            owner === sessionId.value &&
            scrollEl.value === element &&
            !scrollbarHeld.value &&
            !stick.value &&
            lastScrollIntent.value === intent;
          if (ownsAnchor()) held.anchor = options.captureOlderAnchor?.(ownsAnchor);
        },
      });
      await nextTick();
      if (!owns(gen) || !pageActive.value) return;
      if (added) held.anchor?.restore();
      measureScroll();
      const el = scrollEl.value;
      const unfilled = el && el.clientHeight > 0 && el.scrollHeight <= el.clientHeight + 1;
      const nextOldest = chat.entries.value[0]?.seq;
      const progressed = nextOldest != null && (oldest == null || nextOldest < oldest);
      pausedFill = added && progressed ? null : { session: sessionId.value, oldest: nextOldest };
      // Tool-only pages collapse to a zero-height chips host. Keep reading until there
      // is something to scroll, up to a bounded burst; another user gesture may resume.
      // A non-advancing page or failure must stop rather than spin on the same cursor.
      if (
        added &&
        progressed &&
        chat.hasMoreBefore.value &&
        !scrollbarHeld.value &&
        chained < (unfilled ? 64 : 12) &&
        (unfilled || nearTop.value)
      ) {
        chained++;
        queueMicrotask(() => {
          if (owns(gen) && pageActive.value) void loadOlderAnchored();
        });
      } else {
        if (chained >= (unfilled ? 64 : 12)) pausedFill = { session: sessionId.value, oldest: nextOldest };
        chained = 0;
      }
    } finally {
      held.anchor?.release();
      if (owns(gen)) loadingOlderBusy = false;
    }
  }

  async function ensureHistoryScrollable() {
    const gen = getEpoch();
    await nextTick();
    if (!owns(gen) || !pageActive.value) return;
    // Unchanged pages must not start
    // an automatic retry loop; a fresh upward gesture explicitly retries this cursor.
    if (pausedFill?.session === sessionId.value && pausedFill.oldest === chat.entries.value[0]?.seq) return;
    const el = scrollEl.value;
    if (el && el.clientHeight > 0 && el.scrollHeight <= el.clientHeight + 1) {
      await loadOlderAnchored();
    }
  }

  // Opening a long-running tool loop can load forty records but no visible text. Do not
  // wait for a scroll event to fetch the older page that would make scrolling possible.
  watch(
    [scrollEl, pageActive, chat.loadingInitial, chat.hasMoreBefore, groups],
    () => {
      void ensureHistoryScrollable();
    },
    { immediate: true, flush: 'post' },
  );

  async function fetchNewerBelow() {
    if (chat.loadingNewer.value || scrollbarHeld.value || !pageActive.value) return;
    const gen = getEpoch();
    await chat.fetchNewer({ beforeMerge: beforeHistoryMerge, reportError: direction === 'latest' }).catch(() => {});
    await nextTick();
    if (owns(gen)) measureScroll();
  }

  function onScroll() {
    if (!pageActive.value) return;
    const el = scrollEl.value;
    if (scrollbarHeld.value && el) {
      if (el.scrollTop !== dragOffset) {
        scrollIntent(el.scrollTop < dragOffset ? 'history' : 'latest');
      }
      dragOffset = el.scrollTop;
      return;
    }
    measureScroll();
    if (!nearTop.value) chained = 0;
    if (nearTop.value && chat.hasMoreBefore.value && !chat.loadingOlder.value) {
      void loadOlderAnchored(direction === 'history');
    }
    if (nearBottom.value && chat.hasMoreAfter.value && !chat.loadingNewer.value) {
      fetchNewerBelow();
    }
  }

  async function jumpLatest() {
    markIntent();
    const gen = getEpoch();
    direction = 'latest';
    if (chat.hasMoreAfter.value && !(await chat.jumpToLatest())) return;
    await nextTick();
    if (!owns(gen) || !pageActive.value || direction !== 'latest') return;
    const el = scrollEl.value;
    if (el) {
      cancelGlide();
      cancelGlide = glideToEnd(el);
    }
    stick.value = true;
    measureScroll();
  }

  watch(chat.sentRun, (event) => {
    if (event?.sessionId === sessionId.value && pageActive.value) void jumpLatest();
  });

  // ── Initial tail landing & streaming follow ─────────────────────────
  let landed = false;
  watch([() => groups.value.length, running, pageActive], async () => {
    const gen = getEpoch();
    await nextTick();
    if (!owns(gen) || !pageActive.value) return;
    const backFromAway = pageAway;
    pageAway = false;
    if (!landed && groups.value.length) {
      landed = true;
      if (direction === 'history') return;
      const userMovedUp = () => direction === 'history';
      let previousHeight = -1;
      let stableFrames = 0;
      for (let i = 0; i < 24; i++) {
        if (!owns(gen) || !pageActive.value || userMovedUp()) return;
        const el = scrollEl.value;
        if (el && el.scrollHeight > el.clientHeight) {
          el.scrollTop = el.scrollHeight;
          stableFrames = el.scrollHeight === previousHeight ? stableFrames + 1 : 0;
          previousHeight = el.scrollHeight;
          if (stableFrames >= 2) break;
        }
        await nextFrame();
      }
      const el = scrollEl.value;
      if (el && el.scrollTop === 0 && el.scrollHeight > el.clientHeight) landed = false;
      measureScroll();
      return;
    }
    if (!stick.value) return;
    const el2 = scrollEl.value;
    if (el2 && (!running.value || backFromAway)) el2.scrollTop = el2.scrollHeight;
  });

  watch(sessionId, () => {
    cancelGlide();
    landed = false;
    direction = undefined;
    stick.value = true;
    farUp.value = false;
    chained = 0;
    loadingOlderBusy = false;
    pausedFill = null;
  });

  watch(streamState, (s) => {
    if (s?.active) {
      const owner = sessionId.value;
      nextTick(() => {
        const el = scrollEl.value;
        if (sessionId.value === owner && pageActive.value && el && stick.value) el.scrollTop = el.scrollHeight;
      });
    }
  });

  return {
    stick,
    scrollbarHeld,
    lastScrollIntent,
    showJump,
    measureScroll,
    ensureHistoryScrollable,
    scrollIntent,
    onWheel,
    onTouchStart,
    onTouchMove,
    onTouchEnd,
    onKeydown,
    onPointerDown,
    onScroll,
    jumpLatest,
  };
}
