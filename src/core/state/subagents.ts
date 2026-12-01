import { shallowRef } from 'vue';
import { sessionChildren, type SessionsListParams } from '../api/endpoints.ts';
import { getConnectionScope } from '../api/client.ts';
import type { SessionView } from '../api/projections.ts';
import { bus } from '../bus.ts';
import { cfg } from '../config.ts';
import { createBoundedCache } from '../util/boundedCache.ts';
import { readWorkspaceState, writeWorkspaceState } from '../util/workspaceState.ts';

export function childRow(s: SessionView) {
  const state = s.pending_questions?.length ? 'question' : s.running ? 'running' : s.last_error ? 'failed' : s.phase;
  return {
    id: s.id,
    name: s.name,
    parent_id: s.parent_id,
    model: s.model,
    running: s.running,
    state,
    updated_at: s.updated_at,
    children: s.children,
    running_since: s.running_since,
  };
}
export type ChildRow = ReturnType<typeof childRow>;
const key = (parent: string) => JSON.stringify([getConnectionScope(), 'subagents', parent]);
type Cursor = SessionsListParams['cursor'];
type Page = { rows: ChildRow[]; next: Cursor };
const blank = (): Page => ({ rows: [], next: null });
// Only the visible list is reactive. Inactive parent windows are bounded in both count and bytes.
export function createChildLists(read = sessionChildren) {
  let cache = createBoundedCache(12, 1_000_000);
  let active = '',
    controller: AbortController | undefined;
  const page = shallowRef(blank()),
    loading = shallowRef(false),
    error = shallowRef<unknown>();
  let dirtyCursor = false;
  let edits: Map<string, ChildRow | null> | undefined;
  function detach() {
    controller?.abort();
    controller = undefined;
    edits = undefined;
    if (active) cache.set(key(active), JSON.stringify(page.value));
    active = '';
    loading.value = false;
    error.value = null;
    page.value = blank();
  }
  async function load(more = false) {
    if (!active || (more && (loading.value || page.value.next == null))) return;
    controller?.abort();
    const own = (controller = new AbortController());
    const changes = (edits = new Map<string, ChildRow | null>());
    error.value = null;
    loading.value = true;
    try {
      const append = more && !dirtyCursor;
      const target = more ? page.value.rows.length + cfg.sessions.pageSize : cfg.sessions.pageSize;
      const rows = new Map((append ? page.value.rows : []).map((row) => [row.id, row]));
      let cursor: Cursor = append ? page.value.next : 0;
      let loaded = append ? page.value.rows.length : 0;
      do {
        const p = await read(active, { start: cursor, limit: cfg.sessions.pageSize }, { signal: own.signal });
        if (own.signal.aborted) return;
        for (const s of p.items) rows.set(s.id, childRow(s));
        loaded += p.items.length;
        if (p.next_cursor === cursor) throw new Error('Unchanged session cursor');
        cursor = p.next_cursor;
      } while (cursor != null && loaded < target);
      dirtyCursor = changes.size > 0;
      for (const [id, row] of changes)
        if (row) rows.set(id, row);
        else rows.delete(id);
      page.value = { rows: sorted(rows.values()), next: cursor };
    } catch (e) {
      if (!own.signal.aborted) error.value = e;
    } finally {
      if (controller === own) {
        loading.value = false;
        edits = undefined;
      }
    }
  }
  function attach(id: string) {
    detach();
    active = id;
    const saved = cache.get(key(id));
    if (saved) page.value = JSON.parse(saved);
    void load();
  }
  function sorted(rows: Iterable<ChildRow>) {
    return [...rows].sort((a, b) => b.updated_at - a.updated_at || (b.id > a.id ? 1 : b.id < a.id ? -1 : 0));
  }
  function patch(parent: string | undefined | null, id: string, row: ChildRow | null) {
    if (!parent) return;
    const live = parent === active;
    // Only update previously visited parents; do not allocate windows for the whole server.
    if (!live) {
      const saved = cache.get(key(parent));
      if (saved) {
        const window = JSON.parse(saved) as Page;
        const rows = window.rows.filter((r) => r.id !== id);
        if (row) rows.push(row);
        cache.set(key(parent), JSON.stringify({ rows: sorted(rows), next: window.next }));
      }
      return;
    }
    edits?.set(id, row);
    const old = page.value,
      rows = old.rows.filter((r) => r.id !== id);
    if (row) rows.push(row);
    // A moved row can shift an offset even when it lies beyond the loaded page. Rebase before paging.
    const next = old.next;
    if (old.next != null) dirtyCursor = true;
    page.value = { rows: sorted(rows), next };
  }
  function reset() {
    cache = createBoundedCache(12, 1_000_000);
    if (active) void load();
  }
  return { page, loading, error, attach, detach, load, patch, reset };
}
export const childLists = createChildLists();
bus.on('session.relationship', (e) => {
  if (e.previous_parent_id && e.previous_parent_id !== e.parent_id) {
    childLists.patch(e.previous_parent_id, e.id, null);
    childRead.forget(e.previous_parent_id, e.id);
  }
});
bus.on('tombstone.session', (e) => childLists.patch(e.parent_id, e.id, null));
bus.on('upsert.session', ({ body }) => {
  if (body.parent_id) childLists.patch(body.parent_id, body.id, childRow(body));
});
bus.on('sync.snapshot', childLists.reset);

// Outstanding completions are the complement of the parent's read set. Initial idle snapshots never add dots.
export function createChildReadState() {
  const working = new Set<string>();
  const revision = shallowRef(0);
  function read(parent: string): string[] {
    try {
      const ids = JSON.parse(readWorkspaceState(key(parent), { unread: '[]' }).unread);
      return Array.isArray(ids) ? ids : [];
    } catch {
      return [];
    }
  }
  function set(parent: string, id: string, unread: boolean) {
    const ids = new Set(read(parent));
    if (ids.has(id) === unread) return;
    if (unread) ids.add(id);
    else ids.delete(id);
    writeWorkspaceState(key(parent), { unread: JSON.stringify([...ids]) });
    revision.value++;
  }
  function observe(row: ChildRow, viewed: boolean) {
    if (!row.parent_id) return;
    const token = JSON.stringify([row.parent_id, row.id]);
    const was = working.has(token);
    if (row.state === 'running') working.add(token);
    else working.delete(token);
    if (was && ['question', 'idle', 'failed'].includes(row.state)) set(row.parent_id, row.id, !viewed);
  }
  return {
    revision,
    read,
    observe,
    seen: (p: string, id: string) => set(p, id, false),
    forget: (p: string, id: string) => {
      working.delete(JSON.stringify([p, id]));
      set(p, id, false);
    },
    reset: () => working.clear(),
  };
}
export const childRead = createChildReadState();
