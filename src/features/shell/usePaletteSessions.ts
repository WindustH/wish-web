import { computed, shallowRef, onScopeDispose, ref, watch, type Ref } from 'vue';
import { folderPathLabels } from '../../core/util/folderPaths.ts';
import { conversationsList, foldersList } from '../../core/api/endpoints.ts';
import type { ConversationsPage, FolderView } from '../../core/api/types.ts';
import { bus } from '../../core/bus.ts';
import { tr } from '../../core/i18n/tr.ts';
import { i18n } from '../../core/i18n/index.ts';
import { peekCached, writeCached } from '../../core/util/responseCache.ts';
import { sessionVisits } from './quickSwitch.ts';
import { rankQuickSwitchSessions, type SessionRow } from './quickSwitchSearch.ts';

export function usePaletteSessions(query: Ref<string>, open: Readonly<Ref<boolean>>) {
  const rows = shallowRef<SessionRow[]>([]);
  const visits = ref<Record<string, number>>({});
  const loading = ref(false);
  const failed = ref(false);
  const folders = shallowRef<FolderView[]>([]);
  const paths = computed(() => folderPathLabels(folders.value));
  function folderPath(row: SessionRow) {
    return !row.parent_id && row.parent ? (paths.value.get(row.parent) ?? '') : '';
  }
  const names = computed(() => new Map(rows.value.map(({ id, name }) => [id, name])));
  function parentLabel(row: SessionRow) {
    return row.parent_name || (row.parent_id && names.value.get(row.parent_id)) || row.parent_id?.slice(0, 8);
  }
  const matches = computed(() => {
    const candidates = query.value.trim() ? rows.value : rows.value.filter((row) => !row.parent_id);
    return rankQuickSwitchSessions(candidates, query.value, visits.value, folderPath);
  });
  function workState(row: SessionRow) {
    if (row.pending_questions?.length) return 'waiting';
    if (row.phase === 'compacting') return 'compacting';
    if (row.running || row.phase === 'running') return 'running';
    if (row.phase === 'queued') return 'queued';
    if (row.last_error) return 'error';
    return row.phase === 'suspended' ? 'suspended' : 'idle';
  }
  const workIcons = {
    idle: 'chat',
    running: 'loader-circle',
    compacting: 'loader-circle',
    queued: 'queue',
    waiting: 'question',
    suspended: 'pause',
    error: 'triangle-alert',
  };
  function workLabel(row: SessionRow) {
    const state = workState(row);
    return state === 'waiting'
      ? tr('待回复', 'Awaiting reply')
      : state === 'error'
        ? tr('回复失败', 'Reply failed')
        : i18n.t(`phase.${state}`);
  }
  const cacheKey = 'quick-switch:session-hierarchy';
  type QuickSwitchSnapshot = { rows: SessionRow[]; folders: FolderView[] };
  let controller: AbortController | undefined;
  async function load(useCache = true) {
    controller?.abort();
    const request = new AbortController();
    controller = request;
    loading.value = true;
    failed.value = false;
    const cached = useCache ? peekCached<QuickSwitchSnapshot>(cacheKey) : undefined;
    rows.value = cached?.rows ?? [];
    folders.value = cached?.folders ?? [];
    try {
      let cursor: number | string | null = null;
      const [first, directory] = await Promise.all([
        conversationsList({ flat: true, scope: 'all', limit: 1000, order: 'desc' }, { signal: request.signal }),
        foldersList({ signal: request.signal }),
      ]);
      if (request.signal.aborted) return;
      const fresh: SessionRow[] = [];
      const known = new Set<string>();
      if (!cached) folders.value = directory;
      do {
        const page: ConversationsPage =
          cursor == null
            ? first
            : await conversationsList(
                { flat: true, scope: 'all', limit: 1000, cursor, order: 'desc' },
                { signal: request.signal },
              );
        if (request.signal.aborted) return;
        for (const row of page.items) {
          if (row.kind === 'session' && !known.has(row.id)) {
            fresh.push(row);
            known.add(row.id);
          }
        }
        if (!cached) rows.value = [...fresh];
        const next = page.next_cursor ?? null;
        if (next === cursor) break;
        cursor = next;
      } while (cursor != null);
      rows.value = fresh;
      folders.value = directory;
      writeCached(cacheKey, { rows: fresh, folders: directory }, { persist: false });
    } catch {
      if (!request.signal.aborted) failed.value = true;
    } finally {
      if (!request.signal.aborted) loading.value = false;
    }
  }
  watch(
    open,
    (value) => {
      controller?.abort();
      if (!value) return;
      visits.value = sessionVisits();
      void load();
    },
    { immediate: true },
  );
  function invalidate() {
    controller?.abort();
    writeCached(cacheKey, undefined, { persist: false });
    if (open.value) void load(false);
  }
  const off = [bus.on('session.relationship', invalidate), bus.on('sync.snapshot', invalidate)];
  onScopeDispose(() => {
    controller?.abort();
    off.forEach((stop) => stop());
  });
  return { matches, workState, workIcons, workLabel, folderPath, parentLabel, loading, failed, load };
}
