import type { FolderView } from '../api/endpoints.ts';
import { tryPlatform } from '../../platform/index.ts';
import type { ListRow } from './sessionsSlice.ts';

const KEY = 'list.folder-previews.v1';
const MAX_FOLDERS = 12; // Across all accounts, including their roots.
const MAX_ROWS = 30;
const MAX_TEXT = 160_000; // Serialized UTF-16 characters, including escaping.
const MAX_DEPTH = 64;

type Preview = { scope: string; folder: string | null; path: FolderView[]; rows: ListRow[] };

export function folderTrail(folder: string | null, folders: ReadonlyMap<string, FolderView>): FolderView[] {
  const trail: FolderView[] = [];
  for (let id = folder; id && trail.length < MAX_DEPTH;) {
    const entry = folders.get(id);
    if (!entry || trail.includes(entry)) break;
    trail.unshift(entry);
    id = entry.parent;
  }
  return trail;
}

function summarizeFolder({ id, name, parent, pinned, created_at, items }: FolderView): FolderView {
  return { id, name: (name ?? '').slice(0, 512), parent, pinned, created_at, items };
}
function summarize(row: ListRow): ListRow {
  if (row.kind === 'folder') return { kind: 'folder', ...summarizeFolder(row) };
  const { id, name, phase, updated_at, revision, parent, pinned, children, metadata } = row;
  return {
    kind: 'session',
    id,
    name: (name ?? '').slice(0, 512),
    phase,
    updated_at,
    revision,
    parent,
    pinned,
    parent_id: null,
    children: children && { total: children.total, running: children.running, attention: children.attention },
    metadata: {
      tags: Array.isArray(metadata?.tags)
        ? metadata.tags
            .slice(0, 16)
            .filter((tag: unknown) => typeof tag === 'string')
            .map((tag: string) => tag.slice(0, 128))
        : [],
    },
  };
}

function read(): Preview[] {
  try {
    const text = tryPlatform('storage')?.get(KEY);
    if (!text || text.length > MAX_TEXT) return [];
    const value: unknown = JSON.parse(text);
    if (!Array.isArray(value)) return [];
    return value
      .slice(0, MAX_FOLDERS)
      .filter(
        (entry) =>
          typeof entry?.scope === 'string' &&
          (entry.folder === null || typeof entry.folder === 'string') &&
          Array.isArray(entry.path) &&
          entry.path.length <= MAX_DEPTH &&
          entry.path.every((folder: FolderView) => typeof folder?.id === 'string' && typeof folder.name === 'string') &&
          Array.isArray(entry.rows) &&
          entry.rows.length <= MAX_ROWS &&
          entry.rows.every(
            (row: ListRow) =>
              (row?.kind === 'folder' || row?.kind === 'session') &&
              typeof row.id === 'string' &&
              typeof row.name === 'string',
          ),
      );
  } catch {
    return [];
  }
}
function write(entries: Preview[]) {
  try {
    const storage = tryPlatform('storage');
    if (!storage) return;
    const bounded = entries.slice(0, MAX_FOLDERS);
    while (bounded.length) {
      const text = JSON.stringify(bounded);
      if (text.length <= MAX_TEXT) {
        if (storage.get(KEY) !== text) storage.set(KEY, text);
        return;
      }
      bounded.pop();
    }
    storage.remove(KEY);
  } catch {
    // Storage is not required for browsing.
  }
}

export const readFolderList = (scope: string, folder: string | null) =>
  read().find((entry) => entry.scope === scope && entry.folder === folder);

export function rememberFolderList(scope: string, folder: string | null, rows: ListRow[], path: FolderView[]) {
  try {
    const entries = read().filter((entry) => entry.scope !== scope || entry.folder !== folder);
    entries.unshift({ scope, folder, rows: rows.slice(0, MAX_ROWS).map(summarize), path: path.map(summarizeFolder) });
    write(entries);
  } catch {
    // A failed optional projection must not turn a successful list response into an error.
  }
}

/** Known removals, placement changes and archives must not reappear on the next cached visit. */
export function evictFolderListRows(scope: string, ids: readonly string[] | null) {
  const gone = new Set(ids);
  const entries = read();
  let changed = false;
  const remaining = entries.flatMap((entry) => {
    if (entry.scope !== scope) return [entry];
    if (!ids || (entry.folder && gone.has(entry.folder)) || entry.path.some((folder) => gone.has(folder.id))) {
      changed = true;
      return [];
    }
    const rows = entry.rows.filter((row) => !gone.has(row.id));
    changed ||= rows.length !== entry.rows.length;
    return [{ ...entry, rows }];
  });
  if (changed) write(remaining);
}

/** The complete folder index also settles renamed/moved crumbs and removes missing folder previews. */
export function reconcileFolderListPaths(scope: string, folders: ReadonlyMap<string, FolderView>) {
  const entries = read();
  if (!entries.some((entry) => entry.scope === scope)) return;
  write(
    entries.flatMap((entry) => {
      if (entry.scope !== scope) return [entry];
      if (entry.folder && !folders.has(entry.folder)) return [];
      return [
        {
          ...entry,
          path: folderTrail(entry.folder, folders).map(summarizeFolder),
          rows: entry.rows.flatMap<ListRow>((row) => {
            if (row.kind !== 'folder') return [row];
            const fresh = folders.get(row.id);
            return fresh?.parent === entry.folder
              ? [{ kind: 'folder', ...summarizeFolder({ ...row, ...fresh, items: fresh.items ?? row.items }) }]
              : [];
          }),
        },
      ];
    }),
  );
}
