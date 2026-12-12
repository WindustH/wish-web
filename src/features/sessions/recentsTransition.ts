// Recent conversations are ordered by time across folders; the full list has folders,
// pinned entries and section headings. Crossfade the two views instead of matching rows.
const LIFT = 24;
const INTERACTIVE_OPACITY = 0.6;

export function paintRecentsTransition(
  pane: HTMLElement,
  page: HTMLElement,
  progress: number,
  moving: boolean,
  destination?: 0 | 1,
) {
  const value = Math.max(0, Math.min(1, progress));
  const opened = value === 1;
  pane.style.visibility = !moving && !opened ? 'hidden' : 'visible';
  // A committed departure relinquishes hits immediately. Until the destination
  // is clear enough to tap, the parent can still catch a reversing swipe.
  pane.inert = destination === 0 || value < INTERACTIVE_OPACITY;
  pane.style.willChange = moving ? 'transform, opacity' : '';
  pane.style.opacity = moving ? String(value) : '';
  pane.style.transform = moving ? `translateY(${(1 - value) * LIFT}px)` : '';
  page.style.visibility = !moving && opened ? 'hidden' : 'visible';
  page.inert = destination === 1 || value > 1 - INTERACTIVE_OPACITY;
  page.style.willChange = moving ? 'opacity' : '';
  page.style.opacity = moving ? String(1 - value) : '';
}

export function clearRecentsTransition(pane: HTMLElement | null, page: HTMLElement | null) {
  for (const node of [pane, page]) {
    if (!node) continue;
    node.style.visibility = node.style.opacity = node.style.transform = node.style.willChange = '';
    node.inert = false;
  }
}
