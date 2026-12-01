import { platform } from '../../platform/index.ts';
import { getConnectionScope } from '../../core/api/client.ts';

export interface RecentFileRecord {
  id: string;
  visitedAt: number;
  name: string;
  mime_type: string;
  byte_count: number;
  local_path?: string | null;
  folder?: string | null;
  folder_label?: string | null;
  linked_folder?: string | null;
  linked_path?: string | null;
  visible?: boolean;
  linked?: boolean;
  pinned?: boolean;
}

const storageKey = (session: string) => `library.visits.${getConnectionScope()}.${session}`;

export function shortLocalDir(localPath: string | null | undefined): string {
  if (!localPath) return '';
  const normalized = localPath.replace(/\\/g, '/').replace(/\/+$/, '');
  const parts = normalized.split('/').filter(Boolean);
  if (parts.length <= 1) return '';
  return parts.slice(Math.max(0, parts.length - 3), parts.length - 1).join(' / ');
}

export function recentFiles(session: string): Record<string, RecentFileRecord> {
  if (!session) return {};
  try {
    const raw = JSON.parse(platform('storage').get(storageKey(session)) ?? '{}');
    if (!raw || typeof raw !== 'object') return {};
    const out: Record<string, RecentFileRecord> = {};
    for (const [id, entry] of Object.entries(raw as Record<string, unknown>)) {
      if (typeof entry === 'number' && Number.isFinite(entry)) {
        out[id] = { id, visitedAt: entry, name: '', mime_type: 'application/octet-stream', byte_count: 0 };
      } else if (
        entry &&
        typeof entry === 'object' &&
        typeof (entry as Partial<RecentFileRecord>).visitedAt === 'number' &&
        Number.isFinite((entry as Partial<RecentFileRecord>).visitedAt)
      ) {
        const rec = entry as Partial<RecentFileRecord>;
        out[id] = {
          id,
          visitedAt: rec.visitedAt!,
          name: typeof rec.name === 'string' ? rec.name : '',
          mime_type: typeof rec.mime_type === 'string' ? rec.mime_type : 'application/octet-stream',
          byte_count: typeof rec.byte_count === 'number' && Number.isFinite(rec.byte_count) ? rec.byte_count : 0,
          local_path: typeof rec.local_path === 'string' ? rec.local_path : null,
          folder: typeof rec.folder === 'string' ? rec.folder : null,
          folder_label: typeof rec.folder_label === 'string' ? rec.folder_label : null,
          linked_folder: typeof rec.linked_folder === 'string' ? rec.linked_folder : null,
          linked_path: typeof rec.linked_path === 'string' ? rec.linked_path : null,
          visible: typeof rec.visible === 'boolean' ? rec.visible : undefined,
          linked: typeof rec.linked === 'boolean' ? rec.linked : undefined,
          pinned: typeof rec.pinned === 'boolean' ? rec.pinned : undefined,
        };
      }
    }
    return out;
  } catch {
    return {};
  }
}

function saveRecentFiles(session: string, map: Record<string, RecentFileRecord>) {
  platform('storage').set(
    storageKey(session),
    JSON.stringify(
      Object.fromEntries(
        Object.entries(map)
          .sort((a, b) => b[1].visitedAt - a[1].visitedAt)
          .slice(0, 300),
      ),
    ),
  );
}

export function rememberFileVisit(
  session: string,
  input: Omit<RecentFileRecord, 'visitedAt'> & { visitedAt?: number },
) {
  if (!session || !input.id) return;
  const map = recentFiles(session);
  const prev = map[input.id];
  map[input.id] = {
    ...prev,
    ...input,
    folder_label: input.folder_label ?? prev?.folder_label ?? null,
    linked_folder: input.linked_folder ?? prev?.linked_folder ?? null,
    linked_path: input.linked_path ?? prev?.linked_path ?? null,
    local_path: input.local_path ?? prev?.local_path ?? null,
    visitedAt: input.visitedAt ?? Date.now(),
  };
  saveRecentFiles(session, map);
}

type RecentFilePatch = Partial<Omit<RecentFileRecord, 'id'>>;

export function updateRecentFiles(session: string, changes: Iterable<readonly [string, RecentFilePatch | null]>) {
  const files = recentFiles(session);
  let changed = false;
  for (const [id, patch] of changes) {
    if (!files[id]) continue;
    if (patch) files[id] = { ...files[id], ...patch };
    else delete files[id];
    changed = true;
  }
  if (changed) saveRecentFiles(session, files);
}

export function updateRecentFile(session: string, id: string, patch: RecentFilePatch) {
  updateRecentFiles(session, [[id, patch]]);
}

export function forgetFileVisit(session: string, id: string) {
  updateRecentFiles(session, [[id, null]]);
}
