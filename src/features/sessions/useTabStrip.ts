import { nextTick, onBeforeUnmount, ref, watch, type Ref } from 'vue';
import { prefersReducedMotion } from './sidebarTabAnimations.ts';

const DRAG_THRESHOLD = 5;
const TOUCH_HOLD_MS = 240;
const TOUCH_CANCEL_DIST = 8;
const EDGE_ZONE = 36;
const REORDER_EASE = 'cubic-bezier(0.2, 0.8, 0.2, 1)';

export interface TabStripOptions {
  stripRef: Ref<HTMLElement | undefined>;
  barRef?: Ref<HTMLElement | undefined>;
  itemCount: () => number;
  watchKey: () => string;
  onMove: (tabId: string, toIndex: number) => void;
  onActivate?: (tabId: string) => void;
}

/**
 * Manages horizontal tab strip overflow fade masks and Chrome-style pointer drag-to-reorder
 * with live FLIP sibling sliding, edge auto-scroll, and gentle settle animation.
 */
export function useTabStrip(options: TabStripOptions) {
  const fadeLeft = ref(false);
  const fadeRight = ref(false);
  const draggingId = ref<string | null>(null);
  const dragOffsetX = ref(0);
  const isReordering = ref(false);

  let resizeObserver: ResizeObserver | undefined;
  let suppressClick = false;
  let suppressTimer: ReturnType<typeof setTimeout> | undefined;
  let scrollRaf = 0;

  interface DragState {
    pointerId: number;
    pointerType: string;
    tabId: string;
    el: HTMLElement;
    startClientX: number;
    startClientY: number;
    startScrollLeft: number;
    lastClientX: number;
    grabOffset: number;
    active: boolean;
    swapping: boolean;
    holdTimer?: ReturnType<typeof setTimeout>;
  }

  let drag: DragState | null = null;

  function updateOverflow() {
    const el = options.stripRef.value;
    const last = el?.lastElementChild;
    if (!el || !(last instanceof HTMLElement) || options.itemCount() < 2) {
      fadeLeft.value = false;
      fadeRight.value = false;
      return;
    }
    // FLIP translations temporarily inflate scrollWidth without a resize when
    // they finish. Only fade for tabs actually outside the layout viewport.
    const maxScroll = last.offsetLeft + last.offsetWidth - el.clientWidth;
    fadeLeft.value = maxScroll > 1 && el.scrollLeft > 1;
    fadeRight.value = el.scrollLeft < maxScroll - 1;
  }

  function observeStrip() {
    resizeObserver?.disconnect();
    resizeObserver = undefined;
    const strip = options.stripRef.value;
    if (!strip) {
      fadeLeft.value = false;
      fadeRight.value = false;
      return;
    }
    resizeObserver = new ResizeObserver(() => updateOverflow());
    resizeObserver.observe(strip);
    if (options.barRef?.value && options.barRef.value !== strip) {
      resizeObserver.observe(options.barRef.value);
    }
    void nextTick(updateOverflow);
  }

  watch([options.stripRef, () => options.barRef?.value], () => observeStrip(), { immediate: true, flush: 'post' });

  watch(
    options.watchKey,
    () => {
      void nextTick(updateOverflow);
    },
    { flush: 'post' },
  );

  function getTabNodes(): HTMLElement[] {
    const strip = options.stripRef.value;
    if (!strip) return [];
    return [...strip.querySelectorAll<HTMLElement>(':scope > [data-tab-id]')];
  }

  function desiredLeftFor(state: DragState): number {
    const strip = options.stripRef.value;
    if (!strip) return 0;
    const stripRect = strip.getBoundingClientRect();
    const pointerContentX = state.lastClientX - stripRect.left + strip.scrollLeft;
    const raw = pointerContentX - state.grabOffset;
    const maxLeft = Math.max(0, strip.scrollWidth - state.el.offsetWidth);
    return Math.max(0, Math.min(maxLeft, raw));
  }

  function updateDragVisualAndSwap() {
    if (!drag || !drag.active) return;
    const strip = options.stripRef.value;
    if (!strip) return;
    const desiredLeft = desiredLeftFor(drag);
    dragOffsetX.value = desiredLeft - drag.el.offsetLeft;

    if (drag.swapping) return;
    const nodes = getTabNodes();
    const curIdx = nodes.indexOf(drag.el);
    if (curIdx < 0) return;

    const desiredCenter = desiredLeft + drag.el.offsetWidth / 2;
    let targetIdx = curIdx;

    if (curIdx < nodes.length - 1) {
      for (let i = curIdx + 1; i < nodes.length; i++) {
        const sibling = nodes[i]!;
        if (desiredCenter > sibling.offsetLeft + sibling.offsetWidth / 2) targetIdx = i;
        else break;
      }
    }
    if (targetIdx === curIdx && curIdx > 0) {
      for (let i = curIdx - 1; i >= 0; i--) {
        const sibling = nodes[i]!;
        if (desiredCenter < sibling.offsetLeft + sibling.offsetWidth / 2) targetIdx = i;
        else break;
      }
    }

    if (targetIdx === curIdx) return;

    const oldRects = new Map<string, number>();
    for (const node of nodes) {
      const id = node.dataset.tabId;
      if (id && id !== drag.tabId) oldRects.set(id, node.getBoundingClientRect().left);
    }

    drag.swapping = true;
    isReordering.value = true;
    const movedTabId = drag.tabId;
    options.onMove(movedTabId, targetIdx);

    void nextTick(() => {
      isReordering.value = false;
      if (drag && drag.tabId === movedTabId) {
        drag.swapping = false;
        // Re-lock visual position to cursor immediately after slot changes.
        dragOffsetX.value = desiredLeftFor(drag) - drag.el.offsetLeft;
      }
      if (!prefersReducedMotion()) {
        for (const node of getTabNodes()) {
          const id = node.dataset.tabId;
          if (!id || id === movedTabId) continue;
          const oldLeft = oldRects.get(id);
          if (oldLeft === undefined) continue;
          const dx = oldLeft - node.getBoundingClientRect().left;
          if (Math.abs(dx) > 0.5) {
            node.animate([{ transform: `translateX(${dx}px)` }, { transform: 'translateX(0)' }], {
              duration: 180,
              easing: REORDER_EASE,
            });
          }
        }
      }
      updateOverflow();
    });
  }

  function stepEdgeScroll() {
    scrollRaf = 0;
    if (!drag || !drag.active) return;
    const strip = options.stripRef.value;
    if (!strip) return;
    const rect = strip.getBoundingClientRect();
    const maxScroll = strip.scrollWidth - strip.clientWidth;
    if (maxScroll <= 1) return;

    let delta = 0;
    const distLeft = drag.lastClientX - rect.left;
    const distRight = rect.right - drag.lastClientX;
    if (distLeft < EDGE_ZONE && strip.scrollLeft > 0) {
      const ratio = Math.max(0, Math.min(1, (EDGE_ZONE - distLeft) / EDGE_ZONE));
      delta = -(2 + ratio * 10);
    } else if (distRight < EDGE_ZONE && strip.scrollLeft < maxScroll) {
      const ratio = Math.max(0, Math.min(1, (EDGE_ZONE - distRight) / EDGE_ZONE));
      delta = 2 + ratio * 10;
    }

    if (delta !== 0) {
      strip.scrollLeft = Math.max(0, Math.min(maxScroll, strip.scrollLeft + delta));
      updateOverflow();
      updateDragVisualAndSwap();
      scrollRaf = requestAnimationFrame(stepEdgeScroll);
    }
  }

  function ensureEdgeScroll() {
    if (!scrollRaf && drag?.active) {
      scrollRaf = requestAnimationFrame(stepEdgeScroll);
    }
  }

  function activateDrag(state: DragState) {
    if (state.active) return;
    const strip = options.stripRef.value;
    if (!strip) return;
    const stripRect = strip.getBoundingClientRect();
    const pointerContentX = state.startClientX - stripRect.left + state.startScrollLeft;
    state.grabOffset = pointerContentX - state.el.offsetLeft;
    state.active = true;
    draggingId.value = state.tabId;
    dragOffsetX.value = 0;
    document.documentElement.classList.add('wish-tab-dragging');
    options.onActivate?.(state.tabId);
    updateDragVisualAndSwap();
  }

  function cleanupListeners() {
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerup', onPointerEnd);
    window.removeEventListener('pointercancel', onPointerEnd);
    window.removeEventListener('touchmove', onTouchMove);
    if (scrollRaf) {
      cancelAnimationFrame(scrollRaf);
      scrollRaf = 0;
    }
    if (drag?.holdTimer) {
      clearTimeout(drag.holdTimer);
      drag.holdTimer = undefined;
    }
    document.documentElement.classList.remove('wish-tab-dragging');
  }

  function onTouchMove(event: TouchEvent) {
    if (drag?.active) event.preventDefault();
  }

  function onPointerMove(event: PointerEvent) {
    if (!drag || event.pointerId !== drag.pointerId) return;
    drag.lastClientX = event.clientX;
    if (!drag.active) {
      const dx = event.clientX - drag.startClientX;
      const dy = event.clientY - drag.startClientY;
      if (drag.pointerType === 'touch') {
        if (Math.hypot(dx, dy) > TOUCH_CANCEL_DIST) {
          cleanupListeners();
          drag = null;
        }
        return;
      }
      if (Math.abs(dx) < DRAG_THRESHOLD) return;
      activateDrag(drag);
    }
    event.preventDefault();
    updateDragVisualAndSwap();
    ensureEdgeScroll();
  }

  function onPointerEnd(event: PointerEvent) {
    if (!drag || event.pointerId !== drag.pointerId) return;
    const finished = drag;
    const residual = dragOffsetX.value;
    cleanupListeners();
    drag = null;

    if (finished.active) {
      draggingId.value = null;
      dragOffsetX.value = 0;
      suppressClick = true;
      clearTimeout(suppressTimer);
      suppressTimer = setTimeout(() => {
        suppressClick = false;
      }, 60);

      if (Math.abs(residual) > 0.5 && !prefersReducedMotion()) {
        finished.el.animate([{ transform: `translateX(${residual}px)` }, { transform: 'translateX(0)' }], {
          duration: 160,
          easing: REORDER_EASE,
        });
      }
      updateOverflow();
    }
  }

  function onTabPointerDown(event: PointerEvent, tabId: string) {
    if (!event.isPrimary || event.button !== 0 || options.itemCount() <= 1) return;
    const target = event.target as HTMLElement | null;
    if (target?.closest('button')) return;
    const el = event.currentTarget as HTMLElement | null;
    if (!el) return;

    cleanupListeners();
    const state: DragState = {
      pointerId: event.pointerId,
      pointerType: event.pointerType,
      tabId,
      el,
      startClientX: event.clientX,
      startClientY: event.clientY,
      startScrollLeft: options.stripRef.value?.scrollLeft ?? 0,
      lastClientX: event.clientX,
      grabOffset: 0,
      active: false,
      swapping: false,
    };
    drag = state;

    if (event.pointerType === 'touch') {
      state.holdTimer = setTimeout(() => {
        if (drag === state && !state.active) {
          activateDrag(state);
        }
      }, TOUCH_HOLD_MS);
      window.addEventListener('touchmove', onTouchMove, { passive: false });
    }

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerEnd);
    window.addEventListener('pointercancel', onPointerEnd);
  }

  function shouldIgnoreClick(): boolean {
    if (!suppressClick) return false;
    suppressClick = false;
    clearTimeout(suppressTimer);
    return true;
  }

  function tabStyle(tabId: string): Record<string, string> | undefined {
    if (draggingId.value !== tabId) return undefined;
    return {
      transform: `translateX(${dragOffsetX.value}px)`,
    };
  }

  onBeforeUnmount(() => {
    cleanupListeners();
    drag = null;
    resizeObserver?.disconnect();
    clearTimeout(suppressTimer);
  });

  return {
    fadeLeft,
    fadeRight,
    draggingId,
    isReordering,
    updateOverflow,
    onTabPointerDown,
    shouldIgnoreClick,
    tabStyle,
  };
}

export interface SwitcherReorderOptions {
  listRef: Ref<HTMLElement | undefined>;
  itemCount: () => number;
  canDismiss: () => boolean;
  onDismiss: (tabId: string) => boolean;
  onMove: (tabId: string, toIndex: number) => void;
}

/**
 * Right swipes dismiss a row. A stationary hold reserves the gesture for sorting.
 * Uses a brief long-press on touch so native vertical scrolling stays untouched,
 * and immediate vertical drag after 5px on mouse.
 */
export function useSwitcherReorder(options: SwitcherReorderOptions) {
  const draggingId = ref<string | null>(null);
  const dragOffsetY = ref(0);
  const isReordering = ref(false);

  let suppressClick = false;
  let suppressTimer: ReturnType<typeof setTimeout> | undefined;
  let scrollRaf = 0;

  interface VerticalDrag {
    pointerId: number;
    pointerType: string;
    tabId: string;
    el: HTMLElement;
    startClientX: number;
    startClientY: number;
    startScrollTop: number;
    lastClientY: number;
    grabOffset: number;
    swipe?: { width: number; distance: number; time: number; velocity: number };
    active: boolean;
    swapping: boolean;
    holdTimer?: ReturnType<typeof setTimeout>;
  }

  let drag: VerticalDrag | null = null;

  function getCardNodes(): HTMLElement[] {
    const list = options.listRef.value;
    if (!list) return [];
    return [...list.querySelectorAll<HTMLElement>(':scope > [data-tab-id]')];
  }

  function desiredTopFor(state: VerticalDrag): number {
    const list = options.listRef.value;
    if (!list) return 0;
    const rect = list.getBoundingClientRect();
    const pointerContentY = state.lastClientY - rect.top + list.scrollTop;
    const raw = pointerContentY - state.grabOffset;
    const maxTop = Math.max(0, list.scrollHeight - state.el.offsetHeight);
    return Math.max(0, Math.min(maxTop, raw));
  }

  function updateVisualAndSwap() {
    if (!drag || !drag.active) return;
    const list = options.listRef.value;
    if (!list) return;
    const desiredTop = desiredTopFor(drag);
    dragOffsetY.value = desiredTop - drag.el.offsetTop;

    if (drag.swapping) return;
    const nodes = getCardNodes();
    const curIdx = nodes.indexOf(drag.el);
    if (curIdx < 0) return;

    const desiredCenter = desiredTop + drag.el.offsetHeight / 2;
    let targetIdx = curIdx;

    if (curIdx < nodes.length - 1) {
      for (let i = curIdx + 1; i < nodes.length; i++) {
        const sibling = nodes[i]!;
        if (desiredCenter > sibling.offsetTop + sibling.offsetHeight / 2) targetIdx = i;
        else break;
      }
    }
    if (targetIdx === curIdx && curIdx > 0) {
      for (let i = curIdx - 1; i >= 0; i--) {
        const sibling = nodes[i]!;
        if (desiredCenter < sibling.offsetTop + sibling.offsetHeight / 2) targetIdx = i;
        else break;
      }
    }

    if (targetIdx === curIdx) return;

    const oldTops = new Map<string, number>();
    for (const node of nodes) {
      const id = node.dataset.tabId;
      if (id && id !== drag.tabId) oldTops.set(id, node.getBoundingClientRect().top);
    }

    drag.swapping = true;
    isReordering.value = true;
    const movedTabId = drag.tabId;
    options.onMove(movedTabId, targetIdx);

    void nextTick(() => {
      isReordering.value = false;
      if (drag && drag.tabId === movedTabId) {
        drag.swapping = false;
        dragOffsetY.value = desiredTopFor(drag) - drag.el.offsetTop;
      }
      if (!prefersReducedMotion()) {
        for (const node of getCardNodes()) {
          const id = node.dataset.tabId;
          if (!id || id === movedTabId) continue;
          const oldTop = oldTops.get(id);
          if (oldTop === undefined) continue;
          const dy = oldTop - node.getBoundingClientRect().top;
          if (Math.abs(dy) > 0.5) {
            node.animate([{ transform: `translateY(${dy}px)` }, { transform: 'translateY(0)' }], {
              duration: 180,
              easing: REORDER_EASE,
            });
          }
        }
      }
    });
  }

  function stepEdgeScroll() {
    scrollRaf = 0;
    if (!drag || !drag.active) return;
    const list = options.listRef.value;
    if (!list) return;
    const rect = list.getBoundingClientRect();
    const maxScroll = list.scrollHeight - list.clientHeight;
    if (maxScroll <= 1) return;

    let delta = 0;
    const distTop = drag.lastClientY - rect.top;
    const distBottom = rect.bottom - drag.lastClientY;
    if (distTop < EDGE_ZONE && list.scrollTop > 0) {
      const ratio = Math.max(0, Math.min(1, (EDGE_ZONE - distTop) / EDGE_ZONE));
      delta = -(2 + ratio * 10);
    } else if (distBottom < EDGE_ZONE && list.scrollTop < maxScroll) {
      const ratio = Math.max(0, Math.min(1, (EDGE_ZONE - distBottom) / EDGE_ZONE));
      delta = 2 + ratio * 10;
    }

    if (delta !== 0) {
      list.scrollTop = Math.max(0, Math.min(maxScroll, list.scrollTop + delta));
      updateVisualAndSwap();
      scrollRaf = requestAnimationFrame(stepEdgeScroll);
    }
  }

  function activateDrag(state: VerticalDrag) {
    if (state.active) return;
    const list = options.listRef.value;
    if (!list) return;
    const rect = list.getBoundingClientRect();
    const pointerContentY = state.startClientY - rect.top + state.startScrollTop;
    state.grabOffset = pointerContentY - state.el.offsetTop;
    state.active = true;
    draggingId.value = state.tabId;
    dragOffsetY.value = 0;
    document.documentElement.classList.add('wish-tab-dragging');
    if (state.pointerType === 'touch' && typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      try {
        navigator.vibrate(12);
      } catch {
        // Ignore blocked haptic feedback.
      }
    }
    updateVisualAndSwap();
  }

  function cleanupListeners() {
    window.removeEventListener('blur', abort);
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerup', onPointerEnd);
    window.removeEventListener('pointercancel', onPointerEnd);
    window.removeEventListener('touchmove', onTouchMove);
    if (scrollRaf) {
      cancelAnimationFrame(scrollRaf);
      scrollRaf = 0;
    }
    if (drag?.holdTimer) {
      clearTimeout(drag.holdTimer);
      drag.holdTimer = undefined;
    }
    document.documentElement.classList.remove('wish-tab-dragging');
  }

  function onTouchMove(event: TouchEvent) {
    if (event.touches.length > 1) return abort();
    if ((drag?.active || drag?.swipe) && event.cancelable) event.preventDefault();
  }

  function abort() {
    if (!drag) return;
    cleanupListeners();
    if (drag.swipe) clearSwipe(drag.el);
    drag = null;
    draggingId.value = null;
    dragOffsetY.value = 0;
  }
  watch(options.listRef, abort);

  function clearSwipe(el: HTMLElement) {
    delete el.dataset.swiping;
    el.style.translate = '';
    el.style.opacity = '';
  }

  function onPointerMove(event: PointerEvent) {
    if (!drag || event.pointerId !== drag.pointerId) return;
    drag.lastClientY = event.clientY;
    if (!drag.active) {
      const dx = event.clientX - drag.startClientX;
      const dy = event.clientY - drag.startClientY;
      const touch = drag.pointerType === 'touch';
      if (!drag.swipe) {
        if (Math.hypot(dx, dy) < (touch ? TOUCH_CANCEL_DIST : DRAG_THRESHOLD)) return;
        if (dx > Math.abs(dy) * 1.4 && options.canDismiss()) {
          clearTimeout(drag.holdTimer);
          drag.el.setPointerCapture(event.pointerId);
          drag.el.dataset.swiping = '';
          drag.swipe = { width: drag.el.offsetWidth, distance: 0, time: event.timeStamp, velocity: 0 };
        } else if (touch || Math.abs(dx) > Math.abs(dy) || options.itemCount() < 2) {
          // Once the finger chooses vertical scrolling it cannot become a close.
          abort();
          return;
        } else activateDrag(drag);
      }
      const swipe = drag.swipe;
      if (swipe) {
        const dt = event.timeStamp - swipe.time;
        if (dt > 0) swipe.velocity = (dx - swipe.distance) / dt;
        swipe.time = event.timeStamp;
        swipe.distance = Math.max(0, dx);
        drag.el.style.translate = `${swipe.distance}px 0`;
        drag.el.style.opacity = String(Math.max(0, 1 - swipe.distance / swipe.width));
        return;
      }
    }
    event.preventDefault();
    updateVisualAndSwap();
    if (!scrollRaf) scrollRaf = requestAnimationFrame(stepEdgeScroll);
  }

  function onPointerEnd(event: PointerEvent) {
    if (!drag || event.pointerId !== drag.pointerId) return;
    const finished = drag;
    const residual = dragOffsetY.value;
    cleanupListeners();
    drag = null;
    if (!finished.active && !finished.swipe) return;
    suppressClick = true;
    clearTimeout(suppressTimer);
    suppressTimer = setTimeout(() => {
      suppressClick = false;
    }, 400);
    const { swipe, el } = finished;
    if (swipe) {
      const dx = event.clientX - finished.startClientX;
      const flick = dx >= swipe.width * 0.16 && swipe.velocity > 0.7 && event.timeStamp - swipe.time < 80;
      if (
        event.type === 'pointerup' &&
        (dx >= swipe.width * 0.34 || flick) &&
        el.parentElement === options.listRef.value &&
        options.canDismiss() &&
        options.onDismiss(finished.tabId)
      ) {
        // The list FLIP snapshot picks up this exact position and opacity before removal.
        return;
      }
      const from = { translate: el.style.translate, opacity: el.style.opacity };
      clearSwipe(el);
      if (!prefersReducedMotion())
        el.animate([from, { translate: '0px', opacity: 1 }], { duration: 160, easing: REORDER_EASE });
      return;
    }
    draggingId.value = null;
    dragOffsetY.value = 0;
    if (Math.abs(residual) > 0.5 && !prefersReducedMotion()) {
      el.animate([{ transform: `translateY(${residual}px)` }, { transform: 'translateY(0)' }], {
        duration: 160,
        easing: REORDER_EASE,
      });
    }
  }

  function onCardPointerDown(event: PointerEvent, tabId: string) {
    if (!event.isPrimary || event.button !== 0) return;
    suppressClick = false;
    if (options.itemCount() <= 1 && !options.canDismiss()) return;
    const target = event.target as HTMLElement | null;
    if (target?.closest('button')) return;
    const el = event.currentTarget as HTMLElement | null;
    if (!el) return;

    abort();
    const state: VerticalDrag = {
      pointerId: event.pointerId,
      pointerType: event.pointerType,
      tabId,
      el,
      startClientX: event.clientX,
      startClientY: event.clientY,
      startScrollTop: options.listRef.value?.scrollTop ?? 0,
      lastClientY: event.clientY,
      grabOffset: 0,
      active: false,
      swapping: false,
    };
    drag = state;

    if (event.pointerType === 'touch') {
      if (options.itemCount() > 1)
        state.holdTimer = setTimeout(() => {
          if (drag === state && !state.active) activateDrag(state);
        }, TOUCH_HOLD_MS);
      window.addEventListener('touchmove', onTouchMove, { passive: false });
    }

    window.addEventListener('blur', abort);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerEnd);
    window.addEventListener('pointercancel', onPointerEnd);
  }

  function shouldIgnoreClick(): boolean {
    if (!suppressClick) return false;
    suppressClick = false;
    clearTimeout(suppressTimer);
    return true;
  }

  function cardStyle(tabId: string): Record<string, string> | undefined {
    if (draggingId.value !== tabId) return undefined;
    return {
      transform: `translateY(${dragOffsetY.value}px) scale(1.02)`,
    };
  }

  onBeforeUnmount(() => {
    abort();
    clearTimeout(suppressTimer);
  });

  return {
    draggingId,
    isReordering,
    onCardPointerDown,
    shouldIgnoreClick,
    cardStyle,
  };
}
