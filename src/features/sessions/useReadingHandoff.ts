import { nextTick, onScopeDispose, watch, type Ref } from 'vue';

// A rendered source block and a character offset within that block. Unlike a
// row top, this still locates the same line when an image above it gains height.
// Markdown source offsets disambiguate repeated prose; text validation also
// keeps us from mistaking different final formatting for the same character.
type Point = { part: number; source: string | null; offset: number; text: string; top: number };
type Anchor = Point & { seq: number };
const blocks = '.markdown-block[data-source-start]';
const plain = '[data-selectable-text]:not(.markdown)';
const isContent = (node: Text) =>
  !!node.length && !node.parentElement?.closest('button, [aria-hidden=true], script, style');

function textNodes(element: HTMLElement): Text[] {
  const walker = element.ownerDocument.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  const out: Text[] = [];
  while (walker.nextNode()) {
    const node = walker.currentNode as Text;
    if (isContent(node)) out.push(node);
  }
  return out;
}
function fragments(root: HTMLElement) {
  return [...root.querySelectorAll<HTMLElement>('.markdown, ' + plain)].filter(
    (node) => !node.parentElement?.closest(plain),
  );
}
function charRect(text: Text, at: number) {
  if (at >= text.length || !text.data[at]?.trim()) return null;
  const range = text.ownerDocument.createRange();
  range.setStart(text, at);
  range.setEnd(text, at + 1);
  const rect = range.getBoundingClientRect();
  return rect.width && rect.height ? rect : null;
}
function locateText(root: HTMLElement, node: Text, at: number, top: number): Point | undefined {
  const fragment = node.parentElement?.closest<HTMLElement>('.markdown, ' + plain);
  if (!fragment) return;
  const part = fragments(root).indexOf(fragment);
  if (part < 0) return;
  const block = node.parentElement?.closest<HTMLElement>(blocks);
  const nodes = textNodes(block ?? fragment);
  const index = nodes.indexOf(node);
  if (index < 0) return;
  return {
    part,
    source: block?.dataset.sourceStart ?? null,
    offset: nodes.slice(0, index).reduce((n, text) => n + text.length, at),
    text: nodes.map((node) => node.data).join(''),
    top,
  };
}
function characterTop(root: HTMLElement, point: Point) {
  const fragment = fragments(root)[point.part];
  if (!fragment) return;
  const block =
    point.source === null
      ? fragment
      : fragment.querySelector<HTMLElement>(`${blocks}[data-source-start="${point.source}"]`);
  if (!block) return;
  const nodes = textNodes(block);
  if (nodes.map((node) => node.data).join('') !== point.text) return;
  let at = point.offset;
  for (const node of nodes) {
    if (at < node.length) return charRect(node, at)?.top;
    at -= node.length;
  }
}

function caret(doc: Document, x: number, y: number) {
  if (doc.caretPositionFromPoint) return doc.caretPositionFromPoint(x, y);
  const range = doc.caretRangeFromPoint?.(x, y);
  return range ? { offsetNode: range.startContainer, offset: range.startOffset } : null;
}

function capture(view: HTMLElement, live: HTMLElement | null, finalSeq: number | undefined): Anchor | undefined {
  const box = view.getBoundingClientRect();
  const column = view.querySelector('.chatlog-content')?.getBoundingClientRect() ?? box;
  const candidate = (node: Node | null, offset: number) => {
    if (!(node instanceof Text) || !view.contains(node) || !isContent(node)) return;
    let at = offset;
    let rect = charRect(node, at);
    if (!rect && at > 0) rect = charRect(node, --at);
    if (!rect || rect.top < box.top || rect.bottom > box.bottom) return;
    const isLive = live?.contains(node);
    const parent = isLive ? live : node.parentElement?.closest<HTMLElement>('.entry-anchor[data-seq]');
    const seq = isLive ? finalSeq : Number(parent?.dataset.seq);
    if (!parent || seq == null || !Number.isSafeInteger(seq)) return;
    const point = locateText(parent, node, at, rect.top);
    return point ? { ...point, seq } : undefined;
  };
  const doc = view.ownerDocument;
  const selection = doc.getSelection();
  if (selection && !selection.isCollapsed) {
    const point = candidate(selection.anchorNode, selection.anchorOffset);
    if (point) return point;
  }
  // Read the real caret nearest the middle of the visible text column. Ignore
  // the overscan rows and a streaming row whose text is outside this viewport.
  for (const dy of [0, -18, 18, -36, 36, -65, 65, -105, 105]) {
    const y = box.top + box.height * 0.48 + dy;
    if (y <= box.top || y >= box.bottom) continue;
    for (const fx of [0.28, 0.5, 0.16, 0.66, 0.84]) {
      const x = column.left + column.width * fx;
      const pos = caret(doc, x, y);
      if (!pos) continue;
      const point = candidate(pos.offsetNode, pos.offset);
      if (point && Math.abs(y - point.top) < 30) return point;
    }
  }
}

export function useReadingHandoff(options: {
  viewport: Ref<HTMLElement | null>;
  write: (top: number) => void;
  content: Ref<HTMLElement | null>;
  following: Ref<boolean>;
  active: Readonly<Ref<boolean>>;
  intent: Readonly<Ref<number>>;
  session: Readonly<Ref<string>>;
}) {
  const { viewport, content, following, active, intent, session } = options;
  let held: Anchor | undefined;
  let settle: ReturnType<typeof setTimeout> | undefined;
  let ro: ResizeObserver | undefined;
  let observed: HTMLElement | null = null;
  let fonts: FontFaceSet | undefined;
  function cancel() {
    clearTimeout(settle);
    fonts?.removeEventListener('loading', watchLoadingFonts);
    fonts = undefined;
    held = undefined;
    ro?.disconnect();
    ro = undefined;
    observed = null;
  }
  function reconcile() {
    const view = viewport.value;
    if (!view || !held) return;
    if (!active.value || following.value) return cancel();
    const target = view.querySelector<HTMLElement>(`.entry-anchor[data-seq="${held.seq}"]`);
    if (!target) return;
    if (observed !== target) {
      if (observed) ro?.unobserve(observed);
      ro?.observe(target);
      observed = target;
    }
    const top = characterTop(target, held);
    if (top === undefined) return;
    const dy = top - held.top;
    if (Math.abs(dy) > 0.75) options.write(view.scrollTop + dy);
  }
  function watchLoadingFonts() {
    // A font can change line geometry before FontFaceSet's `loadingdone`
    // event or the first ResizeObserver delivery. Listen to the face itself.
    const anchor = held;
    fonts?.forEach((face) => {
      if (face.status !== 'loading') return;
      void face.loaded.then(
        () => {
          if (held === anchor) reconcile();
        },
        () => {
          if (held === anchor) reconcile();
        },
      );
    });
  }
  function begin(finalSeq?: number, resting = false) {
    cancel();
    const view = viewport.value;
    const text = view?.querySelector<HTMLElement>('.live-text');
    // A hand, wheel or keyboard move immediately before the merge wins too;
    // never chase the old position while the reader is already moving.
    if (!view || (!text && !resting) || !active.value || following.value || performance.now() - intent.value < 100)
      return;
    held = capture(view, text ?? null, finalSeq);
    if (!held) return;
    ro = new ResizeObserver(reconcile);
    fonts = view.ownerDocument.fonts;
    fonts?.addEventListener('loading', watchLoadingFonts);
    watchLoadingFonts();
    if (!resting && content.value) ro.observe(content.value);
    void nextTick(reconcile);
  }
  watch([active, following, intent, session, viewport], cancel, { flush: 'sync' });
  onScopeDispose(cancel);
  // Keep an intra-message anchor for reflow (rotation, fonts or late media).
  // Sample only at rest. Never do caret hit testing on the scroll path.
  function onScroll() {
    clearTimeout(settle);
    if (!active.value || following.value) return;
    settle = setTimeout(() => begin(undefined, true), 180);
  }
  return { begin, cancel, reconcile, onScroll };
}
