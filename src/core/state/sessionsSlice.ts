// The list a user browses - folders and sessions - one folder at a time, the way a file
// manager shows a directory: opening a folder replaces the list with what it holds, and the path
// to it leads back up. Looking for words or a tag lists every match, flat, wherever it is.
// Authoritative data always comes from GET /conversations; sync frames are invalidation signals,
// never a data source for lists.
//
// Lifecycle (one implementation, review round-2):
//  · bump() is the SINGLE invalidation point: it flips the request
//    generation and resets every loading flag, so a stale in-flight
//    response (old folder, old query, old filter, pre-reset) can neither
//    write back nor wedge `loadingMore` for the next view. Collection
//    identity changes (folder/query/filter) invalidate IMMEDIATELY;
//    network debounce only delays the fetch, never the invalidation.
//  · The cursor is an opaque server token bound to the current
//    folder+filter+sort (contract): any identity change reloads from page one.
//  · Full navigability: loadMore() appends without a resident cap — DOM
//    size is bounded by the chunked Vlist, data is never unreachable.
//  · rebuild() is the AUTHORITATIVE path (sync.snapshot resets, upserts,
//    moves, metadata writes): it refetches up to the current navigation
//    depth and REPLACES membership, order and cursor. It never merges —
//    rows deleted while disconnected disappear.
//  · Errors are surfaced (signal `error`), never swallowed into an empty
//    or partial "success" list.
import { getConnectionScope } from '../connectionScope.ts';
import { cfg } from '../config.ts';
import { bus } from '../bus.ts';
import { shallowRef, computed, watch } from 'vue';
import { debounce } from '../util/fmt.ts';
import * as api from '../api/endpoints.ts';
import type { CreateSessionBody, FolderView, Placement, SessionsListParams } from '../api/endpoints.ts';
import type { SessionView } from '../api/projections.ts';
import type { SessionUpsert, SessionTombstone } from './syncSlice.ts';
import { platform } from '../../platform/index.ts';
import { createOptimisticRows } from './optimisticRows.ts';
import { requestId } from '../util/requestId.ts';
import { runAttention } from './runAttention.ts';
import {
  evictFolderListRows,
  folderTrail,
  readFolderList,
  reconcileFolderListPaths,
  rememberFolderList,
} from './folderListCache.ts';

// One list row: the list-facing fields of a session snapshot or a folder, with where it
// is. A hydrated row may be a display-only projection, not a full session snapshot.
export type SessionRow = { kind: 'session' } & Placement &
  Pick<
    SessionView,
    | 'id'
    | 'name'
    | 'phase'
    | 'updated_at'
    | 'revision'
    | 'metadata'
    | 'children'
    | 'last_run'
    | 'unseen_completion'
    | 'parent_id'
    | 'parent_name'
  > &
  Partial<Pick<SessionView, 'pending_questions' | 'background_tools'>>;
export type FolderRow = { kind: 'folder'; pending?: boolean } & FolderView;
export type ListRow = SessionRow | FolderRow;
/** Only folders and root sessions have independent list placement. */
export const canArrangeRow = (row: ListRow) => (row.kind === 'folder' ? !row.pending : !row.parent_id);
// Opaque server pagination token, bound to the current folder, filter and sort.
type SessionsCursor = NonNullable<SessionsListParams['cursor']>;
export interface SessionCreateInput {
  name?: string;
  provider: string;
  model: string;
  reasoningEffort?: string;
  agentCustom?: string;
  cwd?: string;
  folder?: string | null;
}
// The metadata-bearing part of a session that updateMeta() needs.
export interface SessionMetaTarget {
  id: string;
  revision?: number | null;
  metadata?: unknown;
}

// Where the list was, kept for the next visit.
const folderKey = (scope: string) => (scope === cfg.api.baseUrl ? 'list.folder' : 'list.folder.' + scope);

// metadata accessors — the defined keys only; everything else is the
// user's own JSON, carried untouched (decision-json-metadata).
const metaOf = (row: { metadata?: unknown } | null | undefined): Record<string, unknown> =>
  row?.metadata && typeof row.metadata === 'object' && !Array.isArray(row.metadata)
    ? (row.metadata as Record<string, unknown>)
    : {};

const compareText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const folderNameKey = (name: string) => name.replace(/[A-Z]/g, (c) => c.toLowerCase());
function placementOrder(a: ListRow, b: ListRow) {
  if (a.kind !== b.kind) return a.kind === 'folder' ? -1 : 1;
  return (
    Number(b.pinned) - Number(a.pinned) ||
    (a.kind === 'folder' && b.kind === 'folder'
      ? compareText(folderNameKey(a.name), folderNameKey(b.name))
      : a.kind === 'session' && b.kind === 'session'
        ? b.updated_at - a.updated_at
        : 0) ||
    compareText(a.id, b.id)
  );
}

// The rows in order, each id once: pages fetched while the list moves can overlap.
function uniqueById(rows: ListRow[]): ListRow[] {
  const seen = new Set<string>();
  return rows.filter((row) => !seen.has(row.id) && seen.add(row.id));
}

/** What an entry is called in lists: its name, or the start of its id. */
export const sessionTitle = (row: { id: string; name?: string | null }) => row.name || row.id.slice(0, 8);

export const sessions = (() => {
  const items = shallowRef<ListRow[]>([]);
  const cursor = shallowRef<SessionsCursor | null>(null);
  const hasMore = shallowRef(false);
  const hasSnapshot = shallowRef(false);
  const loading = shallowRef(false);
  const loadingMore = shallowRef(false);
  const error = shallowRef<any>(null);
  const query = shallowRef('');
  const tagFilter = shallowRef(''); // '' = none; exact tag (contract)
  // The folder shown (null for the root), and every folder, for the path to it and its names.
  const folder = shallowRef<string | null>(null);
  let hydratedScope: string | undefined;
  let accountGeneration = 0;
  let started = false;
  const folders = shallowRef(new Map<string, FolderView>());
  let edits = createOptimisticRows<ListRow>();
  const removing = shallowRef(new Set<string>());
  const pendingFolders = shallowRef<FolderRow[]>([]);

  let gen = 0; // request generation

  const filtered = computed(() => Boolean(query.value || tagFilter.value));
  const list = computed(() => {
    const authoritative = items.value.filter(
      (row) => !removing.value.has(row.id) && (filtered.value || row.kind === 'folder' || !row.parent_id),
    );
    const projected = authoritative.map(edits.project);
    if (tagFilter.value)
      return projected.filter((row, index) => {
        if (row === authoritative[index]) return true;
        const tags = row.kind === 'session' ? metaOf(row).tags : undefined;
        return tags === undefined || (Array.isArray(tags) && tags.includes(tagFilter.value));
      });
    if (filtered.value) return projected;
    const creating = pendingFolders.value.filter((row) => row.parent === folder.value);
    return creating.length || projected.some((row, index) => row !== authoritative[index])
      ? [...projected, ...creating].sort(placementOrder)
      : projected;
  });
  function patchRow(id: string, project: (row: ListRow) => ListRow, reorder = false) {
    const updated = items.value.map((row) => (row.id === id ? project(row) : row));
    items.value = reorder && !filtered.value ? updated.sort(placementOrder) : updated;
  }
  /** The folders from the root down to the one shown. */
  const path = computed(() => folderTrail(folder.value, folders.value));

  function resetCollection() {
    items.value = [];
    hasSnapshot.value = false;
    cursor.value = null;
    hasMore.value = false;
    error.value = null;
  }
  function restorePreview() {
    if (filtered.value) return;
    const preview = readFolderList(getConnectionScope(), folder.value);
    if (!preview) return;
    const known = new Map(folders.value);
    for (const crumb of preview.path) if (!known.has(crumb.id)) known.set(crumb.id, crumb);
    folders.value = known;
    items.value = preview.rows;
    hasSnapshot.value = true;
  }
  function hydrate() {
    const scope = getConnectionScope();
    if (scope === hydratedScope) return;
    hydratedScope = scope;
    accountGeneration++;
    debouncedSearch.cancel();
    debouncedRebuild.cancel();
    bump();
    query.value = '';
    tagFilter.value = '';
    folders.value = new Map();
    edits = createOptimisticRows<ListRow>();
    pendingFolders.value = [];
    removing.value = new Set();
    deletions.clear();
    folder.value = readFolder(scope);
    resetCollection();
    restorePreview();
  }
  function adoptRows(rows: ListRow[], next: SessionsCursor | null, more: boolean) {
    items.value = rows;
    cursor.value = next;
    hasMore.value = more;
    hasSnapshot.value = true;
    if (!filtered.value) rememberFolderList(getConnectionScope(), folder.value, rows, path.value);
  }

  function requestParams() {
    const p: SessionsListParams & { folder?: string } = {
      limit: cfg.sessions.pageSize,
      order: 'desc',
      scope: filtered.value ? 'all' : 'root',
      query: query.value || undefined,
    };
    if (tagFilter.value) p.tag = tagFilter.value;
    if (folder.value && !filtered.value) p.folder = folder.value;
    return p;
  }

  let listController = new AbortController();
  function bump() {
    listController.abort();
    listController = new AbortController();
    gen += 1;
    loading.value = false;
    loadingMore.value = false;
  }

  async function loadFirst(): Promise<void> {
    hydrate();
    started = true;
    debouncedSearch.cancel();
    debouncedRebuild.cancel();
    bump();
    const myGen = gen;
    const accept = runAttention.read();
    loading.value = true;
    loadingMore.value = false;
    error.value = null;
    void loadFolders();
    try {
      const page = await api.conversationsList(requestParams(), { signal: listController.signal });
      if (myGen !== gen) return;
      for (const item of page.items) if (item.kind === 'session') accept(item.id, item);
      adoptRows(page.items, page.next_cursor ?? null, Boolean(page.has_more));
    } catch (err) {
      if (myGen === gen) error.value = err;
    } finally {
      if (myGen === gen) loading.value = false;
    }
  }

  // Authoritative refetch that REPLACES the collection. Preserves how deep
  // the user has navigated by refetching pages up to the current resident
  // count (bounded by rebuildMaxPages), then adopts the server's membership,
  // order and cursor wholesale.
  async function rebuild(): Promise<void> {
    hydrate();
    started = true;
    debouncedSearch.cancel();
    debouncedRebuild.cancel();
    bump();
    const myGen = gen;
    const accept = runAttention.read();
    loading.value = true;
    loadingMore.value = false;
    error.value = null;
    void loadFolders();
    const keep = Math.max(items.value.length, cfg.sessions.pageSize);
    try {
      let rows: ListRow[] = [],
        cur: SessionsCursor | null = null,
        more = true,
        pages = 0;
      while (more && rows.length < keep && pages < cfg.sessions.rebuildMaxPages) {
        const page = await api.conversationsList(
          { ...requestParams(), cursor: cur },
          { signal: listController.signal },
        );
        if (myGen !== gen) return;
        for (const item of page.items) if (item.kind === 'session') accept(item.id, item);
        rows = rows.concat(page.items as ListRow[]);
        cur = page.next_cursor ?? null;
        more = Boolean(page.has_more);
        pages += 1;
      }
      adoptRows(uniqueById(rows), cur, more);
    } catch (err) {
      if (myGen === gen) error.value = err;
    } finally {
      if (myGen === gen) loading.value = false;
    }
  }

  async function loadMore(): Promise<boolean> {
    hydrate();
    if (loading.value || loadingMore.value || !hasMore.value || cursor.value == null) return false;
    const myGen = gen;
    const accept = runAttention.read();
    loadingMore.value = true;
    try {
      const page = await api.conversationsList(
        { ...requestParams(), cursor: cursor.value },
        { signal: listController.signal },
      );
      if (myGen !== gen) return false;
      for (const item of page.items) if (item.kind === 'session') accept(item.id, item);
      items.value = uniqueById([...items.value, ...(page.items as ListRow[])]);
      cursor.value = page.next_cursor ?? null;
      hasMore.value = Boolean(page.has_more);
      return true;
    } catch (err) {
      if (myGen === gen) error.value = err;
      return false;
    } finally {
      if (myGen === gen) loadingMore.value = false;
    }
  }

  // Every folder, for the path and the names; a folder shown that is gone leaves for the root.
  let folderRequest = 0;
  async function loadFolders() {
    const request = ++folderRequest;
    const generation = gen;
    try {
      const incoming = await api.foldersList({ signal: listController.signal });
      if (request !== folderRequest || generation !== gen) return;
      folders.value = new Map(incoming.map((item) => [item.id, item]));
      reconcileFolderListPaths(getConnectionScope(), folders.value);
      if (folder.value && !folders.value.has(folder.value)) open(null);
    } catch {
      /* The path falls back to the folder's id until the next reading. */
    }
  }

  /** Shows a folder's listing in place of the list: null for the root. */
  function open(id: string | null) {
    hydrate();
    if (id === folder.value) return;
    const entry = id && !folders.value.has(id) && items.value.find((row) => row.id === id);
    if (entry && entry.kind === 'folder' && !entry.pending) {
      folders.value = new Map(folders.value).set(entry.id, entry);
    }
    folder.value = id;
    try {
      platform('storage').set(folderKey(getConnectionScope()), id ?? '');
    } catch {
      /* the list opens at the root next time */
    }
    resetCollection();
    restorePreview();
    void loadFirst();
  }

  const debouncedSearch = debounce(() => {
    loadFirst();
  }, cfg.sessions.searchDebounceMs);
  function changeFilter() {
    bump();
    debouncedRebuild.cancel();
    resetCollection();
    restorePreview();
    loading.value = true;
  }
  function setQuery(q: string) {
    hydrate();
    if (q === query.value) return;
    query.value = q;
    changeFilter();
    debouncedSearch();
  }

  function setTagFilter(t: string) {
    hydrate();
    if (t === tagFilter.value) return;
    tagFilter.value = t;
    changeFilter();
    void loadFirst();
  }

  const refresh = loadFirst;
  function reopen() {
    hydrate();
    if (!loading.value) void rebuild();
  }

  async function create({
    name,
    provider,
    model,
    reasoningEffort,
    agentCustom,
    cwd,
    folder: into,
  }: SessionCreateInput): Promise<SessionView> {
    const body: CreateSessionBody = { provider, model, folder: into ?? null };
    if (name) body.name = name;
    if (cwd != null) body.cwd = cwd;
    if (reasoningEffort) body.reasoning_effort = reasoningEffort;
    if (agentCustom != null) body.custom_instructions = agentCustom;
    const account = accountGeneration;
    const snap = await api.sessionCreate(body);
    // The new row's position depends on the active collection (folder, filters,
    // ordering) — the server is the single sorting authority.
    if (account === accountGeneration) await rebuild();
    return snap;
  }

  async function rename(id: string, name: string): Promise<SessionView> {
    return runEdit(
      [id],
      (row) => ({ ...row, name }),
      () => api.sessionRename(id, name),
      (snap) => {
        patchRow(id, (row) => ({ ...row, name: snap.name, revision: snap.revision }));
        debouncedRebuild();
      },
    );
  }

  // Metadata write (decision-json-metadata): `changes` touches only the
  // defined keys (archived/tags); the rest of the object is carried
  // from the row we read, and the PATCH carries If-Match at that revision.
  // A 409 propagates to the caller (conflict toast + refresh) — no blind
  // retry that would overwrite concurrent extension keys.
  async function updateMeta(row: SessionMetaTarget, changes: Record<string, unknown>): Promise<SessionView> {
    if (!row?.id || row.revision == null) throw new Error('metadata update requires a session snapshot and revision');
    const id = row.id;
    const next = { ...metaOf(row), ...changes };
    const account = accountGeneration;
    return runEdit(
      [id],
      (item) => (item.kind === 'session' ? { ...item, metadata: next } : item),
      () => api.sessionUpdateMeta(id, next, row.revision),
      (snap) => {
        patchRow(id, (item) =>
          item.kind === 'session' ? { ...item, metadata: snap.metadata, revision: snap.revision } : item,
        );
        const tags = metaOf(snap).tags;
        if (tagFilter.value && (!Array.isArray(tags) || !tags.includes(tagFilter.value))) removeVisible(id);
        debouncedRebuild();
      },
    ).catch((cause) => {
      if (account === accountGeneration) debouncedRebuild();
      throw cause;
    });
  }

  function runEdit<T>(
    ids: string[],
    project: (row: ListRow) => ListRow,
    write: () => Promise<T>,
    accept: (value: T) => void,
  ) {
    const account = accountGeneration;
    return edits.run(
      ids,
      project,
      () => {
        if (account !== accountGeneration) throw new DOMException('Connection changed', 'AbortError');
        return write();
      },
      (value) => {
        if (account === accountGeneration) accept(value);
      },
    );
  }
  function removeVisible(id: string) {
    items.value = items.value.filter((s) => s.id !== id);
  }
  function discardRows(ids: readonly string[] | null) {
    bump();
    evictFolderListRows(getConnectionScope(), ids);
    const gone = new Set(ids);
    items.value = ids ? items.value.filter((row) => !gone.has(row.id)) : [];
  }
  const dropRow = (id: string) => discardRows([id]);

  const deletions = new Map<string, Promise<unknown>>();
  function removeRow(id: string, write: () => Promise<unknown>) {
    const existing = deletions.get(id);
    if (existing) return existing;
    removing.value = new Set([...removing.value, id]);
    const account = accountGeneration;
    const request = Promise.resolve()
      .then(() => {
        if (account !== accountGeneration) throw new DOMException('Connection changed', 'AbortError');
        return write();
      })
      .then(() => {
        if (account !== accountGeneration) return;
        dropRow(id);
        debouncedRebuild();
      })
      .finally(() => {
        if (account !== accountGeneration) return;
        deletions.delete(id);
        removing.value = new Set([...removing.value].filter((value) => value !== id));
      });
    deletions.set(id, request);
    return request;
  }
  function removeRows<F>(
    ids: string[],
    write: (pendingIds: string[]) => Promise<{ succeeded: string[]; failed: F[] }>,
  ): Promise<{ succeeded: string[]; failed: F[] }> {
    const pendingIds = [...new Set(ids)].filter((id) => !deletions.has(id));
    if (!pendingIds.length) return Promise.resolve({ succeeded: [], failed: [] });
    removing.value = new Set([...removing.value, ...pendingIds]);
    const account = accountGeneration;
    const batch = Promise.resolve()
      .then(() => {
        if (account !== accountGeneration) throw new DOMException('Connection changed', 'AbortError');
        return write(pendingIds);
      })
      .then((result) => {
        if (account === accountGeneration && result.succeeded.length) {
          discardRows(result.succeeded);
          debouncedRebuild();
        }
        return result;
      })
      .finally(() => {
        if (account !== accountGeneration) return;
        const done = new Set(pendingIds);
        for (const id of pendingIds) deletions.delete(id);
        removing.value = new Set([...removing.value].filter((value) => !done.has(value)));
      });
    for (const id of pendingIds) deletions.set(id, batch);
    return batch;
  }
  async function createFolder(name: string, parent: string | null): Promise<FolderView> {
    const account = accountGeneration;
    const draft: FolderRow = {
      kind: 'folder',
      pending: true,
      id: requestId(),
      name,
      parent,
      pinned: false,
      created_at: Date.now(),
    };
    pendingFolders.value = [...pendingFolders.value, draft];
    try {
      const made = await api.folderCreate(name, parent);
      if (account !== accountGeneration) return made;
      const updated = new Map(folders.value);
      updated.set(made.id, made);
      folders.value = updated;
      if (!filtered.value && folder.value === parent)
        items.value = uniqueById([...items.value, { kind: 'folder', ...made }]).sort(placementOrder);
      debouncedRebuild();
      return made;
    } finally {
      if (account === accountGeneration) pendingFolders.value = pendingFolders.value.filter((row) => row !== draft);
    }
  }
  async function renameFolder(id: string, name: string): Promise<FolderView> {
    return runEdit(
      [id],
      (row) => ({ ...row, name }),
      () => api.folderRename(id, name),
      (renamed) => {
        patchRow(id, (row) => ({ ...row, name: renamed.name }), true);
        void loadFolders();
      },
    );
  }
  /** Moves sessions and folders into `into` (null for the root). What leaves the folder
   *  shown leaves the list at once, and the folder it goes into counts it; the server's reading
   *  follows and settles both. */
  async function move(ids: string[], into: string | null): Promise<void> {
    if (!allowsPlacement(ids)) return;
    const account = accountGeneration;
    if (!filtered.value && into !== folder.value) {
      const leaving = new Set(ids);
      items.value = items.value
        .filter((row) => !leaving.has(row.id))
        .map((row) =>
          row.kind === 'folder' && row.id === into ? { ...row, items: (row.items ?? 0) + ids.length } : row,
        );
    }
    try {
      await api.entriesMove(ids, into);
      if (account === accountGeneration) {
        evictFolderListRows(getConnectionScope(), ids);
        if (!filtered.value && into !== folder.value) {
          const leaving = new Set(ids);
          items.value = items.value.filter((row) => !leaving.has(row.id));
        }
      }
    } finally {
      if (account === accountGeneration) await rebuild();
    }
  }
  async function pin(ids: string[], pinned: boolean): Promise<void> {
    if (!allowsPlacement(ids)) return;
    const targets = new Set(ids);
    await runEdit(
      ids,
      (row) => ({ ...row, pinned }),
      () => api.entriesPin(ids, pinned),
      () => {
        const updated = items.value.map((row) =>
          targets.has(row.id) && canArrangeRow(row) ? { ...row, pinned } : row,
        );
        items.value = filtered.value ? updated : updated.sort(placementOrder);
        debouncedRebuild();
      },
    );
  }

  // Live invalidation from the control-plane stream. Every change can move an entry (its name,
  // update time, metadata and place decide order and membership), so the list refetches.
  const debouncedRebuild = debounce(() => {
    rebuild();
  }, cfg.sessions.searchDebounceMs * 2);
  function allowsPlacement(ids: string[]) {
    return ids.length > 0 && !items.value.some((row) => ids.includes(row.id) && !canArrangeRow(row));
  }
  function applyParent(id: string, parent_id: string | null, parent_name?: string | null) {
    if (!parent_id) return; // only a fresh root result may restore folder placement or a pin
    evictFolderListRows(getConnectionScope(), [id]);
    if (!filtered.value) removeVisible(id);
    else
      patchRow(id, (row) =>
        row.kind !== 'session'
          ? row
          : {
              ...row,
              parent_id,
              parent_name: parent_name ?? (row.parent_id === parent_id ? row.parent_name : undefined),
              parent: null,
              pinned: false,
            },
      );
  }
  bus.on('session.relationship', ({ id, parent_id }) => {
    // Abort any page already in flight; its old placement can never undo this event.
    bump();
    applyParent(id, parent_id);
    debouncedRebuild();
  });
  bus.on('upsert.session', (u: SessionUpsert) => {
    if (!u.body?.id) return;
    const parent = u.body.parent_id;
    const resident = (id: string) => items.value.some((row) => row.id === id);
    const affected = Boolean(parent && resident(u.id));
    if (parent) {
      if (affected) {
        bump();
        applyParent(u.id, parent, u.body.parent_name);
      } else evictFolderListRows(getConnectionScope(), [u.id]);
    }
    if (affected || filtered.value || !parent || resident(parent)) debouncedRebuild();
  });
  bus.on('tombstone.session', (t: SessionTombstone) => {
    if (t?.id) dropRow(t.id);
    debouncedRebuild();
  });
  bus.on('list.changed', () => debouncedRebuild());
  bus.on('session.lifecycles', ({ ids }) => {
    discardRows(ids);
    debouncedRebuild();
  });
  // Authoritative snapshot (reconnect / cursor reset): rebuild the
  // collection — membership, order and cursor are all re-derived.
  bus.on('sync.snapshot', () => {
    bump();
    debouncedRebuild();
  });

  watch(
    getConnectionScope,
    () => {
      if (hydratedScope === undefined) return;
      hydrate();
      const generation = gen;
      // api/client commits the base URL and credentials in the same turn as the scope.
      if (started)
        queueMicrotask(() => {
          if (generation === gen) void loadFirst();
        });
    },
    { flush: 'sync' },
  );

  return {
    hydrate,
    reopen,
    items: list,
    hasMore,
    hasSnapshot,
    loading,
    loadingMore,
    error,
    query,
    tagFilter,
    filtered,
    folder,
    path,
    folders,
    loadFirst,
    loadMore,
    open,
    setQuery,
    setTagFilter,
    refresh,
    create,
    rename,
    displayName: (session: SessionView) =>
      edits.project({ ...session, kind: 'session', parent: null, pinned: false }).name,
    updateMeta,
    dropRow,
    createFolder,
    removeRow,
    removeRows,
    removing,
    renameFolder,
    move,
    pin,
  };
})();
export type SessionsApi = typeof sessions;

function readFolder(scope: string): string | null {
  try {
    return platform('storage').get(folderKey(scope)) || null;
  } catch {
    return null;
  }
}
