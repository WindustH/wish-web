import { nextTick, onBeforeUnmount, onMounted, watch, type WatchSource } from 'vue';
import { cfg } from '../../core/config.ts';

// After a soft wrap, the browser has already increased scrollHeight by a
// line. Testing whether the old scrollTop is still at the bottom is too late.
// Use the actual insertion point instead. Never change selection or scroll
// an ancestor (scrollIntoView would also move the conversation/keyboard).
function revealCaret(el: HTMLElement, line: number) {
  if (!el.isContentEditable || el.ownerDocument.activeElement !== el) return;
  const selection = el.ownerDocument.getSelection();
  if (!selection?.isCollapsed || !selection.rangeCount || !el.contains(selection.focusNode)) return;
  const range = selection.getRangeAt(0);
  const node = range.endContainer;
  // A trailing newline has a synthetic BR and may have no caret rectangle.
  const last = el.lastChild;
  if (
    (node === last || (node.nextSibling === last && last instanceof HTMLBRElement)) &&
    node.nodeType === Node.TEXT_NODE &&
    range.endOffset === node.textContent?.length
  ) {
    el.scrollTop = el.scrollHeight;
    return;
  }
  const caret = range.getClientRects()[0];
  if (!caret?.height) return;
  const box = el.getBoundingClientRect();
  const gap = Math.max(0, (line - caret.height) / 2) + 2;
  if (caret.bottom + gap > box.bottom) el.scrollTop += Math.ceil(caret.bottom + gap - box.bottom);
  else if (caret.top - gap < box.top) el.scrollTop -= Math.ceil(box.top - caret.top + gap);
}

/**
 * In a conversation the message field starts one line tall and grows with its text, up to a
 * number of lines and a share of the window; then it scrolls. With `fixed` true (the start page's
 * larger field on a desktop) it keeps its own height.
 */
export function useAutoGrow(
  element: () => HTMLElement | null | undefined,
  sources: WatchSource[],
  options: { mobile: () => boolean; fixed: () => boolean },
) {
  function measure(edit = false) {
    const el = element();
    if (!el?.isConnected || !el.getClientRects().length) return;
    if (options.fixed()) {
      el.style.height = '';
      el.style.overflowY = 'auto';
      return;
    }
    // `height: auto` collapses the field for a moment, which is enough for the browser to scroll
    // it back to its first line. Keep the writer's place across the measurement.
    const top = el.scrollTop;
    const atEnd = top + el.clientHeight >= el.scrollHeight - 1;
    el.style.height = 'auto';
    const style = getComputedStyle(el);
    const lineH = parseFloat(style.lineHeight);
    const padding = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
    const maxPx = Math.min(
      lineH * (options.mobile() ? cfg.composer.mobileMaxRows : cfg.composer.desktopMaxRows) + padding,
      (window.visualViewport?.height ?? window.innerHeight) * cfg.composer.maxHeightVh,
    );
    const limit = el.scrollHeight > maxPx;
    el.style.height = Math.min(el.scrollHeight, maxPx) + 'px';
    el.style.overflowY = limit ? 'auto' : 'hidden';
    el.scrollTop = atEnd ? el.scrollHeight : top;
    if (limit && edit && options.mobile()) revealCaret(el, lineH);
  }
  watch(sources, async () => {
    await nextTick();
    measure(true);
  });
  let frame = 0;
  function resized() {
    if (!frame)
      frame = requestAnimationFrame(() => {
        frame = 0;
        measure();
      });
  }
  onMounted(() => {
    window.visualViewport?.addEventListener('resize', resized);
    window.addEventListener('resize', resized);
  });
  onBeforeUnmount(() => {
    cancelAnimationFrame(frame);
    window.visualViewport?.removeEventListener('resize', resized);
    window.removeEventListener('resize', resized);
  });
}
