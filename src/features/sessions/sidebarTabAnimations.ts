// Shared WAAPI animations for desktop tab strip add/remove FLIP,
// mobile tab switcher list reflow, and mobile page <-> tab-card hero zoom morphs.

const EASE_STD = 'cubic-bezier(0.2, 0.8, 0.2, 1)';
const EASE_HERO = 'cubic-bezier(0.22, 1, 0.36, 1)';

export function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export interface TabStripSnapshot {
  rects: Map<string, DOMRect>;
  leaving: HTMLElement[];
  plusRect?: DOMRect;
  prevIds: Set<string>;
}

export function captureTabStripSnapshot(
  barEl: HTMLElement | undefined,
  stripEl: HTMLElement | undefined,
  prevIds: string[],
  nextIds: string[],
  plusEl?: HTMLElement,
): TabStripSnapshot | null {
  if (!barEl || !stripEl || prefersReducedMotion()) return null;
  const nextSet = new Set(nextIds);
  const barRect = barEl.getBoundingClientRect();
  const rects = new Map<string, DOMRect>();
  const leaving: HTMLElement[] = [];

  for (const node of stripEl.querySelectorAll<HTMLElement>('[data-tab-id]')) {
    const id = node.dataset.tabId;
    if (!id) continue;
    const rect = node.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) continue;
    rects.set(id, rect);
    if (!nextSet.has(id) && leaving.length < 8) {
      const clone = node.cloneNode(true) as HTMLElement;
      clone.removeAttribute('data-tab-id');
      clone.classList.add('sp-tab-leaving-ghost');
      clone.style.position = 'absolute';
      clone.style.left = `${rect.left - barRect.left}px`;
      clone.style.top = `${rect.top - barRect.top}px`;
      clone.style.width = `${rect.width}px`;
      clone.style.height = `${rect.height}px`;
      clone.style.pointerEvents = 'none';
      clone.style.zIndex = '2';
      clone.style.margin = '0';
      leaving.push(clone);
    }
  }

  return {
    rects,
    leaving,
    plusRect: plusEl?.getBoundingClientRect(),
    prevIds: new Set(prevIds),
  };
}

export function playTabStripDiff(
  barEl: HTMLElement | undefined,
  stripEl: HTMLElement | undefined,
  snap: TabStripSnapshot | null,
  plusEl?: HTMLElement,
) {
  if (!snap || !barEl || !stripEl) return;

  for (const clone of snap.leaving) {
    barEl.append(clone);
    const anim = clone.animate(
      [
        { opacity: 0.9, transform: 'scale(1) translateY(0)' },
        { opacity: 0, transform: 'scale(0.84) translateY(-2px)' },
      ],
      { duration: 170, easing: EASE_STD, fill: 'forwards' },
    );
    anim.onfinish = () => clone.remove();
    anim.oncancel = () => clone.remove();
  }

  for (const node of stripEl.querySelectorAll<HTMLElement>('[data-tab-id]')) {
    const id = node.dataset.tabId;
    if (!id) continue;
    const old = snap.rects.get(id);
    if (old) {
      const now = node.getBoundingClientRect();
      const dx = old.left - now.left;
      if (Math.abs(dx) > 0.5) {
        node.animate([{ transform: `translateX(${dx}px)` }, { transform: 'translateX(0)' }], {
          duration: 220,
          easing: EASE_STD,
        });
      }
    } else if (!snap.prevIds.has(id)) {
      node.animate(
        [
          { opacity: 0, transform: 'scale(0.86) translateY(3px)' },
          { opacity: 1, transform: 'scale(1) translateY(0)' },
        ],
        { duration: 220, easing: EASE_HERO },
      );
    }
  }

  if (plusEl && snap.plusRect) {
    const now = plusEl.getBoundingClientRect();
    const dx = snap.plusRect.left - now.left;
    if (Math.abs(dx) > 0.5) {
      plusEl.animate([{ transform: `translateX(${dx}px)` }, { transform: 'translateX(0)' }], {
        duration: 220,
        easing: EASE_STD,
      });
    }
  }
}

export interface SwitcherListSnapshot {
  rects: Map<string, DOMRect>;
  leaving: HTMLElement[];
  prevIds: Set<string>;
  addTop?: number;
}

export function captureSwitcherListSnapshot(
  listEl: HTMLElement | undefined,
  prevIds: string[],
  nextIds: string[],
): SwitcherListSnapshot | null {
  if (!listEl || prefersReducedMotion()) return null;
  const nextSet = new Set(nextIds);
  const listRect = listEl.getBoundingClientRect();
  const rects = new Map<string, DOMRect>();
  const leaving: HTMLElement[] = [];

  for (const node of listEl.querySelectorAll<HTMLElement>('[data-tab-id]')) {
    const id = node.dataset.tabId;
    if (!id) continue;
    const rect = node.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) continue;
    rects.set(id, rect);
    if (!nextSet.has(id) && leaving.length < 10) {
      const clone = node.cloneNode(true) as HTMLElement;
      clone.removeAttribute('data-tab-id');
      clone.style.position = 'absolute';
      // The measured left already includes the finger's displacement.
      clone.style.translate = '';
      clone.inert = true;
      clone.style.left = `${rect.left - listRect.left + listEl.scrollLeft}px`;
      clone.style.top = `${rect.top - listRect.top + listEl.scrollTop}px`;
      clone.style.width = `${rect.width}px`;
      clone.style.height = `${rect.height}px`;
      clone.style.pointerEvents = 'none';
      clone.style.zIndex = '2';
      clone.style.margin = '0';
      leaving.push(clone);
    }
  }

  const addTop = listEl.querySelector('.tab-switcher-add')?.getBoundingClientRect().top;
  return { rects, leaving, prevIds: new Set(prevIds), addTop };
}

export function playSwitcherListDiff(listEl: HTMLElement | undefined, snap: SwitcherListSnapshot | null) {
  if (!snap || !listEl) return;

  for (const clone of snap.leaving) {
    listEl.append(clone);
    const swiped = clone.hasAttribute('data-swiping');
    const exit = swiped
      ? `translateX(${Math.max(0, listEl.clientWidth - clone.offsetLeft)}px)`
      : 'translateX(28px) scale(0.95)';
    const anim = clone.animate(
      [
        { opacity: swiped ? Number(clone.style.opacity) : 0.92, transform: 'none' },
        { opacity: 0, transform: exit },
      ],
      { duration: swiped ? 135 : 190, easing: EASE_STD, fill: 'forwards' },
    );
    anim.onfinish = () => clone.remove();
    anim.oncancel = () => clone.remove();
  }

  // Move the add button with the rows, without treating it as a tab in the store or gesture handlers.
  for (const node of listEl.querySelectorAll<HTMLElement>('[data-tab-id], .tab-switcher-add')) {
    const id = node.dataset.tabId;
    const oldTop = id ? snap.rects.get(id)?.top : snap.addTop;
    if (oldTop !== undefined) {
      const dy = oldTop - node.getBoundingClientRect().top;
      if (Math.abs(dy) > 0.5) {
        node.animate([{ transform: `translateY(${dy}px)` }, { transform: 'translateY(0)' }], {
          duration: 230,
          easing: EASE_STD,
        });
      }
    } else if (id && !snap.prevIds.has(id)) {
      node.animate(
        [
          { opacity: 0, transform: 'scale(0.94) translateY(8px)' },
          { opacity: 1, transform: 'scale(1) translateY(0)' },
        ],
        { duration: 220, easing: EASE_HERO },
      );
    }
  }
}

// The real page keeps its layout size. Only the rounded frame changes shape;
// fading that opaque frame last reveals the actual row underneath, in place.
export function animateTabFrame(
  frame: HTMLElement,
  list: HTMLElement,
  card: HTMLElement | undefined,
  opening: boolean,
) {
  const page = frame.firstElementChild as HTMLElement;
  const stage = frame.getBoundingClientRect();
  const target = card?.getBoundingClientRect();
  const direction = opening ? 'normal' : 'reverse';
  const play = (el: HTMLElement, keys: Keyframe[], duration = 200) =>
    el.animate(keys, { duration, direction, fill: 'both' });
  if (
    !card ||
    !target?.width ||
    !target.height ||
    !stage.width ||
    !stage.height ||
    target.bottom <= stage.top ||
    target.top >= stage.bottom
  ) {
    // New tabs and close-all have no existing entry to expand from.
    return [
      play(
        frame,
        [
          { opacity: 1, transform: 'scale(1)' },
          { opacity: 0, transform: 'scale(.96)' },
        ],
        180,
      ),
      play(list, [{ opacity: 0 }, { opacity: 1 }], 180),
    ];
  }
  const css = getComputedStyle(card);
  const color = css.borderTopColor;
  const surface = css.backgroundColor;
  const radius = css.borderTopLeftRadius;
  const base = getComputedStyle(frame).backgroundColor;
  // Start both axes immediately. The sides pull in sooner, while the height
  // and centre move on one uninterrupted curve all the way to the row.
  const sweep = 'cubic-bezier(.36,.12,.29,1)';
  const settle = 'cubic-bezier(.24,.72,.32,1)';
  const landed = 0.78;
  const sides = {
    left: `${target.left - stage.left}px`,
    right: `${stage.right - target.right}px`,
    borderRadius: radius,
  };
  const ends = {
    top: `${target.top - stage.top}px`,
    bottom: `${stage.bottom - target.bottom}px`,
  };
  const size = { width: `${stage.width}px`, height: `${stage.height}px` };
  const zoom = (s: number) => `translate(-50%,-50%) scale(${s})`;
  const shrunk = { ...size, transform: zoom(target.width / stage.width), opacity: 0 };
  return [
    play(frame, [
      { top: '0px', bottom: '0px', offset: 0, easing: sweep },
      { ...ends, offset: landed },
      { ...ends, offset: 1 },
    ]),
    play(frame, [
      { left: '0px', right: '0px', borderRadius: '0px', offset: 0, easing: settle },
      { ...sides, offset: landed },
      { ...sides, offset: 1 },
    ]),
    play(frame, [
      { offset: 0, outlineColor: 'transparent', backgroundColor: base, opacity: 1 },
      // Leave the rim invisible until it has cleared the sheet edges, even
      // for the first and last rows. This never pauses the frame motion.
      { offset: 0.25, outlineColor: 'transparent', backgroundColor: base, easing: 'ease-in-out' },
      { offset: 0.45, outlineColor: color },
      { offset: landed, outlineColor: color, backgroundColor: surface, opacity: 1 },
      { offset: 1, outlineColor: color, backgroundColor: surface, opacity: 0 },
    ]),
    play(page, [
      { ...size, transform: zoom(1), opacity: 1, offset: 0, easing: settle },
      { opacity: 1, offset: 0.2, easing: 'ease-in-out' },
      { opacity: 0, offset: 0.6 },
      { ...shrunk, offset: landed },
      { ...shrunk, offset: 1 },
    ]),
    play(list, [
      { opacity: 0, offset: 0 },
      { opacity: 0, offset: 0.16, easing: 'ease-out' },
      { opacity: 1, offset: 0.74 },
      { opacity: 1, offset: 1 },
    ]),
  ];
}
