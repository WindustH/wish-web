// Only the five row summaries used on Home. Never persist conversations, question
// text, shell settings or completion tokens in this first-paint snapshot.
import { getConnectionScope } from '../../core/connectionScope.ts';
import { bus } from '../../core/bus.ts';
import type { SessionRow } from '../../core/state/sessionsSlice.ts';
import { tryPlatform } from '../../platform/index.ts';

export const RECENT_LIMIT = 5;
const key = (scope: string) => `home.recent-roots.v1:${scope}`;
export function savedRecents(scope: string): SessionRow[] | null {
  try {
    const text = tryPlatform('storage')?.get(key(scope));
    if (!text) return null;
    const rows: unknown = JSON.parse(text);
    return Array.isArray(rows) &&
      rows.length <= RECENT_LIMIT &&
      rows.every(
        (row) =>
          row?.kind === 'session' && !row.parent_id && typeof row.id === 'string' && typeof row.name === 'string',
      )
      ? rows
      : null;
  } catch {
    return null;
  }
}
export function saveRecents(scope: string, rows: SessionRow[]) {
  const summaries = rows
    .slice(0, RECENT_LIMIT)
    .map(({ id, name, updated_at, revision, phase, children, metadata }) => ({
      kind: 'session',
      id,
      name: (name ?? '').slice(0, 1024),
      updated_at,
      revision,
      phase,
      children,
      parent_id: null,
      parent: null,
      pinned: false,
      metadata: {
        tags: Array.isArray(metadata?.tags)
          ? metadata.tags
              .slice(0, 16)
              .filter((s: unknown) => typeof s === 'string')
              .map((s: string) => s.slice(0, 128))
          : [],
      },
    }));
  try {
    tryPlatform('storage')?.set(key(scope), JSON.stringify(summaries));
  } catch {
    /* A full or unavailable store must not affect the live list. */
  }
}
// Membership can change while Home is unmounted. Never rehydrate a known child
// or deleted session from the old snapshot on the next visit.
function evict(ids: string[] | null) {
  const scope = getConnectionScope();
  if (!ids) {
    tryPlatform('storage')?.remove(key(scope));
    return;
  }
  const rows = savedRecents(scope);
  if (!rows) return;
  const remaining = rows.filter((row) => !ids.includes(row.id));
  if (remaining.length !== rows.length) saveRecents(scope, remaining);
}
bus.on('session.relationship', ({ id, parent_id }) => {
  if (parent_id) evict([id]);
});
bus.on('upsert.session', ({ id, body }) => {
  if (body.parent_id) evict([id]);
});
bus.on('tombstone.session', ({ id }) => evict([id]));
bus.on('session.lifecycles', ({ ids }) => evict(ids));
