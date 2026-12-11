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

  return { rects, leaving, prevIds: new Set(prevIds) };
}

export function playSwitcherListDiff(listEl: HTMLElement | undefined, snap: SwitcherListSnapshot | null) {
  if (!snap || !listEl) return;

  for (const clone of snap.leaving) {
    listEl.append(clone);
    const anim = clone.animate(
      [
        { opacity: 0.92, transform: 'translateX(0) scale(1)' },
        { opacity: 0, transform: 'translateX(28px) scale(0.95)' },
      ],
      { duration: 190, easing: EASE_STD, fill: 'forwards' },
    );
    anim.onfinish = () => clone.remove();
    anim.oncancel = () => clone.remove();
  }

  for (const node of listEl.querySelectorAll<HTMLElement>('[data-tab-id]')) {
    const id = node.dataset.tabId;
    if (!id) continue;
    const old = snap.rects.get(id);
    if (old) {
      const now = node.getBoundingClientRect();
      const dy = old.top - now.top;
      if (Math.abs(dy) > 0.5) {
        node.animate([{ transform: `translateY(${dy}px)` }, { transform: 'translateY(0)' }], {
          duration: 230,
          easing: EASE_STD,
        });
      }
    } else if (!snap.prevIds.has(id)) {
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

export interface HeroMorphGeometry {
  origin: string;
  cardClip: string;
  cardScale: number;
}

/**
 * Computes an undistorted uniform-scale + rounded-inset clipPath geometry
 * that maps `stageRect` pixel-for-pixel onto `cardRect`.
 */
export function computeCardMorphGeometry(stageRect: DOMRect, cardRect: DOMRect, radius = 12): HeroMorphGeometry {
  const W = Math.max(1, stageRect.width);
  const H = Math.max(1, stageRect.height);
  const cardL = Math.max(0, Math.min(W - 8, cardRect.left - stageRect.left));
  const cardT = Math.max(0, Math.min(H - 8, cardRect.top - stageRect.top));
  const cardR = Math.max(cardL + 8, Math.min(W, cardRect.right - stageRect.left));
  const cardB = Math.max(cardT + 8, Math.min(H, cardRect.bottom - stageRect.top));
  const cardW = cardR - cardL;
  const cardH = cardB - cardT;
  const cx = cardL + cardW / 2;
  const cy = cardT + cardH / 2;

  // Keep uniform scale <= cardW/W so the pre-scale clipped width never exceeds W.
  const cardScale = Math.max(0.2, Math.min(0.94, cardW / W));
  const hw = cardW / 2 / cardScale;
  const hh = cardH / 2 / cardScale;

  const inTop = Math.max(0, cy - hh);
  const inLeft = Math.max(0, cx - hw);
  const inRight = Math.max(0, W - (cx + hw));
  const inBottom = Math.max(0, H - (cy + hh));
  const inRadius = Math.round(radius / cardScale);

  return {
    origin: `${cx.toFixed(1)}px ${cy.toFixed(1)}px`,
    cardClip: `inset(${inTop.toFixed(1)}px ${inRight.toFixed(1)}px ${inBottom.toFixed(1)}px ${inLeft.toFixed(1)}px round ${inRadius}px)`,
    cardScale,
  };
}

export function runPageToCardMorph(
  pageEl: HTMLElement,
  switcherEl: HTMLElement | undefined,
  stageRect: DOMRect,
  cardRect: DOMRect | null,
): Animation[] {
  const anims: Animation[] = [];

  if (switcherEl) {
    anims.push(
      switcherEl.animate(
        [
          { opacity: 0.3, transform: 'scale(1.04)' },
          { opacity: 1, transform: 'scale(1)' },
        ],
        { duration: 260, easing: EASE_HERO },
      ),
    );
  }

  if (cardRect && cardRect.width > 0 && cardRect.height > 0) {
    const geom = computeCardMorphGeometry(stageRect, cardRect, 12);
    pageEl.style.transformOrigin = geom.origin;
    anims.push(
      pageEl.animate(
        [
          {
            clipPath: 'inset(0px 0px 0px 0px round 0px)',
            transform: 'scale(1)',
            opacity: 1,
            offset: 0,
          },
          {
            clipPath: geom.cardClip,
            transform: `scale(${geom.cardScale.toFixed(4)})`,
            opacity: 0.9,
            offset: 0.72,
          },
          {
            clipPath: geom.cardClip,
            transform: `scale(${geom.cardScale.toFixed(4)})`,
            opacity: 0,
            offset: 1,
          },
        ],
        { duration: 280, easing: EASE_HERO, fill: 'forwards' },
      ),
    );
  } else {
    pageEl.style.transformOrigin = '50% 40%';
    anims.push(
      pageEl.animate(
        [
          { opacity: 1, transform: 'scale(1)' },
          { opacity: 0, transform: 'scale(0.92)' },
        ],
        { duration: 210, easing: EASE_STD, fill: 'forwards' },
      ),
    );
  }

  return anims;
}

export function runCardToPageMorph(
  pageEl: HTMLElement,
  switcherEl: HTMLElement | undefined,
  stageRect: DOMRect,
  cardRect: DOMRect | null,
): Animation[] {
  const anims: Animation[] = [];

  if (switcherEl) {
    anims.push(
      switcherEl.animate(
        [
          { opacity: 1, transform: 'scale(1)' },
          { opacity: 0.3, transform: 'scale(0.96)' },
        ],
        { duration: 240, easing: EASE_HERO, fill: 'forwards' },
      ),
    );
  }

  if (cardRect && cardRect.width > 0 && cardRect.height > 0) {
    const geom = computeCardMorphGeometry(stageRect, cardRect, 12);
    pageEl.style.transformOrigin = geom.origin;
    anims.push(
      pageEl.animate(
        [
          {
            clipPath: geom.cardClip,
            transform: `scale(${geom.cardScale.toFixed(4)})`,
            opacity: 0.2,
            offset: 0,
          },
          {
            opacity: 1,
            offset: 0.25,
          },
          {
            clipPath: 'inset(0px 0px 0px 0px round 0px)',
            transform: 'scale(1)',
            opacity: 1,
            offset: 1,
          },
        ],
        { duration: 290, easing: EASE_HERO },
      ),
    );
  } else {
    pageEl.style.transformOrigin = '50% 50%';
    anims.push(
      pageEl.animate(
        [
          { opacity: 0, transform: 'scale(0.94)' },
          { opacity: 1, transform: 'scale(1)' },
        ],
        { duration: 220, easing: EASE_HERO },
      ),
    );
  }

  return anims;
}
