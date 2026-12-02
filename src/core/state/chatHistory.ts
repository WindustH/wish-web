// Paged history owns its request generation independently of live execution.
// Replacing the window invalidates both response writes and loading finalizers.
import { shallowRef, type ShallowRef } from 'vue';
import { mergeHistory } from './mergeHistory.ts';
import { createAbortScope } from '../util/abortScope.ts';
import { cfg } from '../config.ts';

export interface HistoryRequestOptions {
  signal?: AbortSignal;
}
export interface HistoryPageParams {
  before?: number | null;
  after?: number;
  limit: number;
  order: 'asc' | 'desc';
}
export interface FetchNewerResult {
  ok: boolean;
  drained: boolean;
  added: number;
}
export interface HistoryMergeOptions {
  reportError?: boolean;
  beforeMerge?: () => void | Promise<void>;
  onMerged?: (result: { drained: boolean; added: number }) => void;
}

export interface ChatHistoryDeps<E> {
  sessionId: ShallowRef<string | null>;
  onError?: (cause: unknown) => void;
  options: () => HistoryRequestOptions;
  open: (id: string) => Promise<void>;
  readPage: (
    id: string,
    params: HistoryPageParams,
    opts: HistoryRequestOptions,
  ) => Promise<{ items: E[]; has_more: boolean }>;
}

export function createChatHistory<E extends { seq: number }>({
  sessionId,
  onError,
  options,
  open,
  readPage,
}: ChatHistoryDeps<E>) {
  const entries = shallowRef<E[]>([]);
  const oldestSeq = shallowRef<number | null>(null);
  const newestSeq = shallowRef<number | null>(null);
  const historyVersion = shallowRef(0);
  const hasMoreBefore = shallowRef(false);
  const hasMoreAfter = shallowRef(false);
  const pendingSeq = shallowRef<number | null>(null);
  const loadingOlder = shallowRef(false);
  const loadingNewer = shallowRef(false);
  const locating = shallowRef(false);

  let generation = 0;
  let windowController = new AbortController();
  let viewingPast = false;
  let requestScope:
    { parent?: AbortSignal; window: AbortController; scope: ReturnType<typeof createAbortScope> } | undefined;
  const current = (own: number) => own === generation;
  function invalidate() {
    generation++;
    windowController.abort();
    requestScope?.scope.dispose();
    requestScope = undefined;
    windowController = new AbortController();
    loadingOlder.value = false;
    loadingNewer.value = false;
    locating.value = false;
  }
  // Every operation belongs to this history window, not merely to the session.
  // Searching or jumping cancels old context-draining requests immediately.
  function requestOptions(): { signal: AbortSignal } {
    const parent = options().signal;
    if (!requestScope || requestScope.parent !== parent || requestScope.window !== windowController) {
      requestScope?.scope.dispose();
      requestScope = {
        parent,
        window: windowController,
        scope: createAbortScope(parent ? [parent, windowController.signal] : [windowController.signal]),
      };
    }
    return { signal: requestScope.scope.signal };
  }
  async function prepareMerge(signal: AbortSignal, beforeMerge?: () => void | Promise<void>) {
    signal.throwIfAborted();
    if (!beforeMerge) return;
    let abort!: () => void;
    const cancelled = new Promise<never>((_, reject) => {
      abort = () => reject(signal.reason);
      signal.addEventListener('abort', abort, { once: true });
    });
    try {
      await Promise.race([Promise.resolve().then(beforeMerge), cancelled]);
    } finally {
      signal.removeEventListener('abort', abort);
    }
    signal.throwIfAborted();
  }
  function merge(items: E[]) {
    if (!items.length) return;
    entries.value = mergeHistory(entries.value, items);
    bounds();
  }

  function bounds() {
    oldestSeq.value = entries.value[0]?.seq ?? null;
    newestSeq.value = entries.value.at(-1)?.seq ?? null;
    historyVersion.value++;
  }

  async function loadOlder({ beforeMerge, reportError = true }: HistoryMergeOptions = {}): Promise<boolean> {
    if (locating.value || loadingOlder.value || !hasMoreBefore.value || !sessionId.value) return false;

    const own = generation;
    const opts = requestOptions();
    const id = sessionId.value;
    loadingOlder.value = true;

    try {
      const page = await readPage(id, { before: oldestSeq.value, limit: cfg.history.pageSize, order: 'desc' }, opts);
      if (!current(own)) return false;

      await prepareMerge(opts.signal, beforeMerge);
      if (!current(own)) return false;

      if (page.has_more && !page.items.some((item) => oldestSeq.value == null || item.seq < oldestSeq.value)) {
        throw new Error('History pagination did not advance');
      }
      merge(page.items);
      hasMoreBefore.value = page.has_more;
      return true;
    } catch (cause) {
      if (current(own) && reportError) onError?.(cause);
      return false;
    } finally {
      if (current(own)) loadingOlder.value = false;
    }
  }

  async function fetchNewer({
    pages = cfg.history.maxDrainPages,
    beforeMerge,
    onMerged,
    reportError = true,
  }: HistoryMergeOptions & { pages?: number } = {}): Promise<FetchNewerResult> {
    if (!sessionId.value || loadingNewer.value || locating.value) {
      return { ok: false, drained: false, added: 0 };
    }

    const own = generation;
    const opts = requestOptions();
    const id = sessionId.value;
    loadingNewer.value = true;
    let added = 0;

    try {
      for (let n = 0; n < pages; n++) {
        const edge = newestSeq.value ?? 0;
        const page = await readPage(id, { after: edge, limit: cfg.history.pageSize, order: 'asc' }, opts);
        if (!current(own)) return { ok: false, drained: false, added };

        await prepareMerge(opts.signal, beforeMerge);
        if (!current(own)) return { ok: false, drained: false, added };

        if (page.has_more && !page.items.some((item) => item.seq > edge)) {
          throw new Error('History pagination did not advance');
        }
        const before = entries.value.length;
        merge(page.items);
        added += entries.value.length - before;
        hasMoreAfter.value = page.has_more;
        if (!page.has_more) {
          // A located window becomes live again once its newer pages reach the tail.
          // Otherwise polling and turn completion keep skipping history forever.
          viewingPast = false;
          onMerged?.({ drained: true, added });
          return { ok: true, drained: true, added };
        }
      }
      return { ok: true, drained: false, added };
    } catch (cause) {
      if (current(own)) {
        if (!reportError) throw cause;
        onError?.(cause);
      }
      return { ok: false, drained: false, added };
    } finally {
      if (current(own)) loadingNewer.value = false;
    }
  }

  async function locate(id: string, seq: number, highlight = true): Promise<boolean> {
    if (sessionId.value !== id) await open(id);
    if (sessionId.value !== id) return false;

    // Referencing text already on screen must not discard the surrounding history
    // or switch a live conversation into a separate historical window.
    if (entries.value.some((entry) => entry.seq === seq)) {
      invalidate();
      if (highlight) pendingSeq.value = seq;
      return true;
    }

    invalidate();
    const own = generation;
    const opts = requestOptions();
    locating.value = true;

    try {
      const [before, after] = await Promise.all([
        readPage(id, { before: seq, order: 'desc', limit: cfg.history.pageSize }, opts),
        readPage(id, { after: seq - 1, order: 'asc', limit: cfg.history.pageSize }, opts),
      ]);
      if (!current(own)) return false;

      const window = mergeHistory([], [...before.items, ...after.items]);
      if (!window.some((entry) => entry.seq === seq)) return false;
      // Commit browse mode with the replacement, not before the request. A failed
      // search must not silently disable reconciliation of the visible latest window.
      viewingPast = after.has_more;
      entries.value = window;
      bounds();
      hasMoreBefore.value = before.has_more;
      hasMoreAfter.value = after.has_more;
      if (highlight) pendingSeq.value = seq;
      return entries.value.some((e) => e.seq === seq);
    } catch (cause) {
      if (current(own)) onError?.(cause);
      return false;
    } finally {
      if (current(own)) locating.value = false;
    }
  }

  async function jumpToLatest(): Promise<boolean> {
    invalidate();
    const own = generation;
    const opts = requestOptions();
    const id = sessionId.value;
    if (!id) return false;
    locating.value = true;

    try {
      const page = await readPage(id, { order: 'desc', limit: cfg.history.pageSize }, opts);
      if (!current(own)) return false;

      entries.value = page.items.reverse();
      bounds();
      hasMoreBefore.value = page.has_more;
      hasMoreAfter.value = false;
      viewingPast = false;
      pendingSeq.value = null;
      return true;
    } catch (cause) {
      if (current(own)) onError?.(cause);
      return false;
    } finally {
      if (current(own)) locating.value = false;
    }
  }

  function cancelLocate() {
    invalidate();
  }

  function clearPendingSeq() {
    pendingSeq.value = null;
  }

  return {
    entries,
    oldestSeq,
    newestSeq,
    historyVersion,
    hasMoreBefore,
    hasMoreAfter,
    pendingSeq,
    loadingOlder,
    loadingNewer,
    locating,
    bounds,
    loadOlder,
    fetchNewer,
    locate,
    jumpToLatest,
    cancelLocate,
    clearPendingSeq,
    invalidate,
    resume: () => {
      viewingPast = false;
    },
    viewingPast: () => viewingPast,
  };
}
