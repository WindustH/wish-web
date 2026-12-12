import { computed, nextTick, onScopeDispose, ref, shallowRef, watch, type Ref } from 'vue';
import { cfg } from '../../core/config.ts';

// Chunks are logical groups of siblings, not wrappers: moving a boundary never
// reparents a mounted message (or its selection). The only synthetic DOM nodes
// are spacers for runs of previously measured, distant messages.
type Row = { key: string; live?: boolean };
type Position = { key: string; index: number; start: number; height: number };
type Tile = { key: string; index: number; spacer?: number };
const BATCH = cfg.history.pageSize;
// Soft resident budgets. Never evict a visible row or native selection just
// to meet a quota; a single complex message can exceed either budget.
const ROW_BUDGET = 56;
const NODE_BUDGET = 1600;
const MAX_CHUNK_ROWS = 8;
const CHUNK_NODES = 220;

export function useConversationDocument(options: {
  rows: Readonly<Ref<readonly Row[]>>;
  view: Ref<HTMLElement | null>;
  inner: Ref<HTMLElement | null>;
  active: Readonly<Ref<boolean>>;
  session: Readonly<Ref<string>>;
  following: Ref<boolean>;
  held: Ref<boolean>;
  intent: Readonly<Ref<number>>;
  locating: () => boolean;
  changed: () => void;
}) {
  const { rows, view, inner, active, session, following, held, intent } = options;
  const sizes = new Map<string, number>();
  const weights = new Map<string, number>();
  const positions = shallowRef<Position[]>([]);
  const total = ref(0);
  const asleep = shallowRef(new Set<string>());
  const start = ref(0);
  // Exclusive end of a local search window; undefined means the live tail.
  const boundary = ref<number>();
  const end = computed(() => Math.min(boundary.value ?? rows.value.length, rows.value.length));
  const hasLocalTail = computed(() => end.value < rows.value.length);
  let observed = new Set<HTMLElement>();
  let observer: ResizeObserver | undefined;
  let frame = 0;
  let pinned: string | undefined;
  let owner = '';
  let origin = 0;

  let layoutRows: readonly Row[] = [];
  let lastWindow = Number.NEGATIVE_INFINITY;
  let viewportHeight = 0;
  let chunks: { first: number; end: number; top: number; bottom: number }[] = [];
  let large = false;
  let touching = false;
  let owed = 0;
  let resumeFrame = 0;
  const ios =
    /iP(ad|hone|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  function clearHold() {
    if (!owed) return;
    const stage = inner.value?.closest<HTMLElement>('.chatlog-stage');
    if (stage) stage.style.removeProperty('translate');
    owed = 0;
  }
  // A restored in-memory history may be far larger than one HTTP page. Stage
  // its older pages locally too: never guess space for unvisited content.
  watch(
    [session, rows],
    ([id, next], old) => {
      const before = old?.[1];
      const keys = new Set(next.map((r) => r.key));
      // Retain page boundaries by identity across both HTTP prepend and append.
      const first = before?.[start.value]?.key;
      const at = first === undefined ? -1 : next.findIndex((r) => r.key === first);
      const lastKey = boundary.value === undefined ? undefined : before?.[boundary.value - 1]?.key;
      const last = lastKey === undefined ? -1 : next.findIndex((r) => r.key === lastKey);
      if (owner !== id || !next.length || (at < 0 && !positions.value.some((r) => r && keys.has(r.key)))) {
        owner = id;
        boundary.value = undefined;
        start.value = next.length > BATCH * 2 ? next.length - BATCH : 0;
        sizes.clear();
        weights.clear();
        asleep.value = new Set();
        positions.value = [];

        chunks = [];
        large = false;
        pinned = undefined;
        clearHold();
      } else {
        if (start.value) start.value = at >= 0 ? at : Math.max(0, next.length - BATCH);
        if (boundary.value !== undefined)
          boundary.value = last >= start.value && last + 1 < next.length ? last + 1 : undefined;
      }
      for (const key of sizes.keys())
        if (!keys.has(key)) {
          sizes.delete(key);
          weights.delete(key);
        }
    },
    { immediate: true },
  );

  const tiles = computed(() => {
    const list: Tile[] = [];
    let spacer: Tile | undefined;
    for (let i = start.value; i < end.value; i++) {
      const row = rows.value[i]!;
      const height = asleep.value.has(row.key) && !row.live ? sizes.get(row.key) : undefined;
      if (height !== undefined) {
        if (!spacer) {
          spacer = { key: `space:${row.key}`, index: i, spacer: 0 };
          list.push(spacer);
        }
        spacer.spacer! += height;
      } else {
        spacer = undefined;
        list.push({ key: row.key, index: i });
      }
    }
    return list;
  });
  function write(top: number) {
    const el = view.value;
    if (!el || !el.isConnected || !active.value || held.value) return;
    clearHold();
    if (Math.abs(el.scrollTop - top) > 0.5) el.scrollTop = top;
  }
  function adjust(delta: number) {
    const el = view.value;
    if (!el || !delta || held.value) return;
    // A scrollTop write during an iOS drag stops the native gesture. Carry
    // only the layout delta across the gesture, never an absolute target.
    if (ios && touching) {
      owed += delta;
      const stage = inner.value?.closest<HTMLElement>('.chatlog-stage');
      if (stage) stage.style.translate = owed ? `0 ${-owed}px` : '';
      return;
    }
    write(el.scrollTop + delta);
  }
  function touchStart() {
    cancelAnimationFrame(resumeFrame);
    touching = true;
  }
  function touchEnd() {
    if (!ios) {
      touching = false;
      return;
    }
    resumeFrame = requestAnimationFrame(() => {
      touching = false;
      const delta = owed;
      clearHold();
      adjust(delta);
    });
  }
  function pageBack() {
    if (!start.value || held.value) return false;
    start.value = Math.max(0, start.value - BATCH);
    return true;
  }
  function pageForward() {
    if (!hasLocalTail.value || held.value) return false;
    const next = end.value + BATCH;
    boundary.value = next < rows.value.length ? next : undefined;
    return true;
  }
  function latest() {
    if (hasLocalTail.value) {
      start.value = Math.max(0, rows.value.length - BATCH);
      boundary.value = undefined;
    }
  }
  function schedule() {
    if (!active.value || frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      windowChunks();
    });
  }
  function onScroll() {
    const el = view.value;
    if (!el) return;

    if (start.value === 0 && !large && !hasLocalTail.value) return;
    // The near buffer is 1.5 screens. Ordinary pixel scrolls do no row work.
    if (
      Math.abs(el.scrollTop - lastWindow) > el.clientHeight * 0.3 ||
      el.scrollTop === 0 ||
      el.scrollTop + el.clientHeight >= el.scrollHeight - 1
    )
      windowChunks();
  }
  function windowChunks() {
    const el = view.value;
    if (!el || !el.clientHeight || !active.value || !inner.value) return;
    if (
      !held.value &&
      start.value &&
      el.scrollTop < el.clientHeight &&
      !following.value &&
      !options.locating() &&
      !pinned
    ) {
      pageBack();
      return;
    }
    if (
      !held.value &&
      hasLocalTail.value &&
      el.scrollHeight - el.scrollTop < 2 * el.clientHeight &&
      !options.locating() &&
      !pinned
    ) {
      pageForward();
      return;
    }
    lastWindow = el.scrollTop;
    if (!large && !asleep.value.size) return;
    const selection = el.ownerDocument.getSelection();
    const protect = new Set<string>();
    for (const node of observed) {
      if (
        node.contains(el.ownerDocument.activeElement) ||
        (selection && !selection.isCollapsed && selection.containsNode(node, true))
      )
        protect.add(node.dataset.flowKey!);
    }
    const top = el.scrollTop - origin + owed,
      h = el.clientHeight;
    const next = new Set<string>();
    for (const c of chunks) {
      // Hysteresis: wake before the edge; do not churn at the threshold.
      const distance = Math.max(top - c.bottom, c.top - top - h);
      if (!large || distance < h * 1.5) continue;
      for (let i = c.first; i < c.end; i++) {
        const r = rows.value[i];
        if (!r || r.live || r.key === pinned || protect.has(r.key) || !sizes.has(r.key)) continue;
        if (distance > h * 3 || asleep.value.has(r.key)) next.add(r.key);
      }
    }
    if (next.size !== asleep.value.size || [...next].some((key) => !asleep.value.has(key))) asleep.value = next;
  }
  // One layout pass reads only real DOM. Old starts and heights are retained
  // for frozen blocks. Native flow, not the snapshot, places visible rows.
  function measure() {
    const el = view.value,
      host = inner.value;
    if (!el || !host || !active.value || !host.isConnected || !el.clientHeight || !host.clientWidth) return;
    const previous = positions.value;
    const top = el.scrollTop;
    const nextOrigin = host.getBoundingClientRect().top - el.getBoundingClientRect().top + top + owed;
    const anchor =
      !following.value && !held.value && !options.locating() && !pinned
        ? previous.find((p) => p && p.start + p.height > top + owed - origin + 0.5)
        : undefined;
    let changed =
      layoutRows !== rows.value ||
      previous.length !== end.value ||
      nextOrigin !== origin ||
      el.clientHeight !== viewportHeight ||
      previous[start.value]?.key !== rows.value[start.value]?.key;
    for (const node of observed) {
      const key = node.dataset.flowKey!;
      const height = node.getBoundingClientRect().height;
      if (sizes.get(key) !== height || !weights.has(key)) {
        sizes.set(key, height);
        weights.set(key, node.getElementsByTagName('*').length + 1);
        changed = true;
      }
    }
    if (!changed) return;
    layoutRows = rows.value;
    viewportHeight = el.clientHeight;
    const next: Position[] = [];
    chunks = [];
    let y = 0,
      cost = 0,
      index = start.value,
      budget = 0,
      edge = 0;
    let correction = 0;
    for (let i = start.value; i < end.value; i++) {
      const key = rows.value[i]!.key,
        height = sizes.get(key) ?? 0;
      const weight = weights.get(key) ?? 0;
      if (
        i > index &&
        (i - index >= MAX_CHUNK_ROWS || y - edge + height > viewportHeight * 1.5 || budget + weight > CHUNK_NODES)
      ) {
        chunks.push({ first: index, end: i, top: edge, bottom: y });
        index = i;
        budget = 0;
        edge = y;
      }
      if (anchor?.key === key) correction = nextOrigin + y - origin - anchor.start;
      next[i] = { key, index: i, start: y, height };
      y += height;
      cost += weight;
      budget += weight;
    }
    if (end.value > index) chunks.push({ first: index, end: end.value, top: edge, bottom: y });
    origin = nextOrigin;
    total.value = y;
    positions.value = next;

    large = cost > NODE_BUDGET || end.value - start.value > ROW_BUDGET || y > el.clientHeight * 16;
    if (following.value && !options.locating() && !pinned) write(el.scrollHeight);
    else adjust(correction);

    options.changed();
    schedule();
  }
  function bind() {
    const host = inner.value;
    if (!host || !active.value) {
      clearHold();
      touching = false;
      observer?.disconnect();
      observed.clear();
      return;
    }
    observer ??= new ResizeObserver(measure);
    const nodes = new Set(host.querySelectorAll<HTMLElement>(':scope > [data-flow-key]'));
    for (const node of observed) if (!nodes.has(node)) observer.unobserve(node);
    for (const node of nodes) if (!observed.has(node)) observer.observe(node);
    observed = nodes;
    measure();
    schedule();
  }
  watch([inner, view, tiles, active], bind, { flush: 'post', immediate: true });
  watch(held, (busy) => {
    if (!busy) schedule();
  });
  watch(
    intent,
    () => {
      pinned = undefined;
    },
    { flush: 'sync' },
  );
  onScopeDispose(() => {
    observer?.disconnect();
    cancelAnimationFrame(frame);
    cancelAnimationFrame(resumeFrame);
  });
  async function reveal(index: number, align: 'start' | 'center' = 'start', inset = 0) {
    const key = rows.value[index]?.key,
      el = view.value;
    if (!key || !el || !active.value) return;
    const mark = intent.value,
      id = session.value;
    pinned = key;
    // Jump straight to a distant cold page. Never mount the intervening
    // thousands of replies merely to navigate to one search result.
    if (index < start.value || index >= end.value) {
      start.value = Math.max(0, index - BATCH);
      boundary.value = index + BATCH < rows.value.length ? index + BATCH : undefined;
    }
    if (asleep.value.has(key)) {
      const next = new Set(asleep.value);
      next.delete(key);
      asleep.value = next;
    }
    await nextTick();
    if (mark !== intent.value || id !== session.value || view.value !== el || pinned !== key) return;
    const row = positions.value[index];
    if (row?.key === key)
      write(row.start - inset - (align === 'center' ? Math.max(0, (el.clientHeight - row.height) / 2) : 0));
    windowChunks();
    pinned = undefined;
    schedule();
  }
  return {
    tiles,
    positions,
    total,
    measure,
    write,
    reveal,
    onScroll,
    touchStart,
    touchEnd,
    pageBack,
    pageForward,
    latest,
    hasLocalTail,
  };
}
