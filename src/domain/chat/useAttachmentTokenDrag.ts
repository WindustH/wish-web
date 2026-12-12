import { onBeforeUnmount, type Ref } from 'vue';
import { caretAt } from '../../ui/textAtPoint.ts';

type Slot = { node: Node; offset: number; left: number; box: DOMRect };
type Gesture = {
  pointer: number;
  source: HTMLElement;
  touch: boolean;
  startX: number;
  startY: number;
  x: number;
  y: number;
  caret?: HTMLElement;
  ownsTouch?: boolean;
  scrolling?: boolean;
  scrollTop: number;
};

// Hit-test the original editable DOM. Never split characters into spans or move a gap:
// both change line breaking and invalidate the user's target under their pointer.
function insertion(editor: HTMLElement, x: number, y: number): Slot | undefined {
  const bounds = editor.getBoundingClientRect();
  x = Math.max(bounds.left + 2, Math.min(bounds.left + editor.clientWidth - 2, x));
  y = Math.max(bounds.top + 2, Math.min(bounds.bottom - 2, y));
  const hit = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-attachment-token]');
  function edge(chip: HTMLElement) {
    const box = chip.getBoundingClientRect();
    const after = x >= box.left + box.width / 2;
    const node = chip.parentNode!;
    return {
      node,
      offset: Array.prototype.indexOf.call(node.childNodes, chip) + Number(after),
      left: after ? box.right : box.left,
      box,
    };
  }
  if (hit && editor.contains(hit)) return edge(hit);
  const point = caretAt(x, y);
  if (!point || !editor.contains(point.node)) return;
  const { node, offset } = point;
  const chip = node.parentElement?.closest<HTMLElement>('[data-attachment-token]');
  if (chip) return edge(chip);
  const range = document.createRange();
  range.setStart(node, offset);
  range.collapse(true);
  // A soft wrap can give one offset two visual positions.
  const nearest = (boxes: DOMRect[]) =>
    boxes.sort((a, b) => Math.abs(a.top + a.height / 2 - y) - Math.abs(b.top + b.height / 2 - y))[0];
  const box = nearest([...range.getClientRects()].filter((b) => b.height));
  if (box) return { node, offset, left: box.left, box };
  // Element boundaries (notably adjacent non-editable tokens) have no collapsed rect.
  const candidates: Slot[] = [];
  for (const next of [true, false]) {
    const child = node.childNodes[offset - Number(!next)];
    if (!child) continue;
    range.selectNodeContents(child);
    const rects = [...range.getClientRects()];
    const box = child instanceof HTMLElement ? child.getBoundingClientRect() : rects.at(next ? 0 : -1);
    if (box?.height) candidates.push({ node, offset, left: next ? box.left : box.right, box });
  }
  const distance = (s: Slot) => Math.abs(s.left - x) + Math.abs(s.box.top + s.box.height / 2 - y) * 4;
  return candidates.sort((a, b) => distance(a) - distance(b))[0];
}

export function useAttachmentTokenDrag(
  root: Ref<HTMLElement | null>,
  commit: (source: HTMLElement, node: Node, offset: number) => void,
) {
  let active: Gesture | undefined;
  let frame = 0,
    timer = 0;
  let suppressClick = false;
  function cancel() {
    const drag = active;
    if (!drag) return;
    active = undefined;
    clearTimeout(timer);
    cancelAnimationFrame(frame);
    frame = 0;
    drag.caret?.remove();
    drag.source.classList.remove('token-drag-source');
    root.value?.classList.remove('dragging-token');
    if (drag.source.hasPointerCapture(drag.pointer)) drag.source.releasePointerCapture(drag.pointer);
    window.removeEventListener('keydown', escape, true);
    window.removeEventListener('blur', cancel);
  }
  function escape(event: KeyboardEvent) {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      cancel();
    }
  }
  function begin() {
    const editor = root.value,
      drag = active;
    if (!drag || !editor?.contains(drag.source)) return cancel();
    suppressClick = true;
    drag.caret = document.createElement('div');
    drag.caret.className = 'token-drop-caret';
    drag.caret.setAttribute('aria-hidden', 'true');
    document.body.append(drag.caret);
    editor.classList.add('dragging-token');
    drag.source.classList.add('token-drag-source');
    tick();
  }
  function tick() {
    frame = 0;
    const drag = active,
      editor = root.value;
    if (!drag?.caret || !editor) return;
    const bounds = editor.getBoundingClientRect();
    const zone = Math.min(18, bounds.height / 4);
    const scroll = drag.y < bounds.top + zone ? -6 : drag.y > bounds.bottom - zone ? 6 : 0;
    if (scroll && Math.abs(drag.y - drag.startY) > 4) {
      const previous = editor.scrollTop;
      editor.scrollTop += scroll;
      if (previous !== editor.scrollTop) frame = requestAnimationFrame(tick);
    }
    const slot = insertion(editor, drag.x, drag.y);
    drag.caret.hidden = !slot;
    if (!slot) return;
    const top = Math.max(bounds.top, slot.box.top);
    drag.caret.style.height = `${Math.max(0, Math.min(bounds.bottom, slot.box.bottom) - top)}px`;
    drag.caret.style.transform = `translate(${slot.left - 1}px,${top}px)`;
  }
  function down(event: PointerEvent) {
    if (active || !event.isPrimary || event.button !== 0) return;
    suppressClick = false;
    if (!(event.target instanceof Element) || event.target.closest('[data-token-remove]')) return;
    const source = event.target.closest<HTMLElement>('[data-attachment-token]');
    if (!source || !root.value?.contains(source)) return;
    const touch = event.pointerType === 'touch';
    event.preventDefault();
    active = {
      pointer: event.pointerId,
      source,
      touch,
      scrollTop: root.value.scrollTop,
      startX: event.clientX,
      startY: event.clientY,
      x: event.clientX,
      y: event.clientY,
    };
    source.setPointerCapture(event.pointerId);
    if (touch) timer = window.setTimeout(begin, 420);
    window.addEventListener('keydown', escape, true);
    window.addEventListener('blur', cancel);
  }
  function touchStart(event: TouchEvent) {
    if (event.touches.length !== 1) return cancel();
    // Android WebView can dismiss the IME on native long-press *before* the
    // contextmenu event. Claim only token touches, never focus/blur the editor.
    if (!active?.touch || !event.cancelable) return;
    event.preventDefault();
    active.ownsTouch = true;
  }
  function move(event: PointerEvent) {
    const drag = active;
    if (!drag || drag.pointer !== event.pointerId) return;
    drag.x = event.clientX;
    drag.y = event.clientY;
    if (drag.caret) {
      if (!frame) frame = requestAnimationFrame(tick);
    } else if (drag.scrolling || Math.hypot(drag.x - drag.startX, drag.y - drag.startY) >= (drag.touch ? 7 : 4)) {
      if (!drag.touch) return begin();
      // A swipe permanently cancels the hold. If we suppressed native long-press,
      // the scroller also needs its motion forwarded for this finger only.
      suppressClick = true;
      if (!drag.ownsTouch || !root.value) return cancel();
      clearTimeout(timer);
      drag.scrolling = true;
      root.value.scrollTop = drag.scrollTop + drag.startY - drag.y;
    }
  }
  function touchMove(event: TouchEvent) {
    if (event.touches.length > 1) return cancel();
    if (active?.caret && event.cancelable) event.preventDefault();
  }
  function up(event: PointerEvent) {
    const drag = active,
      editor = root.value;
    if (!drag || drag.pointer !== event.pointerId) return;
    const slot = drag.caret && editor && insertion(editor, event.clientX, event.clientY);
    cancel();
    if (!editor?.contains(drag.source)) return;
    if (slot) commit(drag.source, slot.node, slot.offset);
    else if (drag.ownsTouch && !suppressClick) drag.source.click();
  }
  onBeforeUnmount(cancel);
  return {
    down,
    move,
    up,
    cancel,
    touchStart,
    touchMove,
    isActive: () => !!active,
    suppressClick: () => suppressClick,
  };
}
