import { shallowReactive, shallowRef } from 'vue';
import type { LastRun, RunStatus, UnseenCompletion } from '../api/projections.ts';
import { getConnectionScope } from '../connectionScope.ts';

/** Joins complete projections and live results. For an equal sequence, a confirmed
 * completion (null) wins over its old token; undefined is only a partial update. */
export function mergeRunStatus(a: RunStatus, b: RunStatus): RunStatus {
  const previous = a.last_run?.sequence ?? -1;
  const next = b.last_run?.sequence ?? -1;
  if (next < previous) return a;
  if (next > previous) return b;
  if (!b.last_run || a.unseen_completion === null || b.unseen_completion === undefined) return a;
  return b;
}

export function createRunAttention(scope = getConnectionScope) {
  const snapshots = shallowReactive(new Map<string, RunStatus>());
  const delivered = new Map<string, number>();
  const retired = new Map<string, number>();
  const foreground = shallowRef<string>();
  let clock = 0;
  let epoch = 0;
  const key = (id: string) => JSON.stringify([scope(), id]);
  const status = (id: string): RunStatus => snapshots.get(key(id)) ?? {};
  function merge(id: string, projected: RunStatus) {
    if (!projected.last_run) return;
    const k = key(id);
    const current = snapshots.get(k);
    const next = mergeRunStatus(current ?? {}, projected);
    if (
      next.last_run &&
      (current?.last_run?.sequence !== next.last_run.sequence ||
        (current?.unseen_completion !== null && next.unseen_completion === null) ||
        current?.unseen_completion?.token !== next.unseen_completion?.token)
    ) {
      snapshots.set(k, { last_run: next.last_run, unseen_completion: next.unseen_completion });
    }
  }
  /** Capture when a read starts, not when it returns. A reconnect or lifecycle
   * change invalidates earlier responses even when the same ID exists again. */
  function read() {
    const at = clock;
    const server = scope();
    return (id: string, result: RunStatus) => {
      if (server === scope() && epoch <= at && (retired.get(key(id)) ?? 0) <= at) merge(id, result);
    };
  }
  function record(id: string, last_run: LastRun, unseen_completion?: UnseenCompletion | null) {
    const k = key(id);
    if ((delivered.get(k) ?? -1) >= last_run.sequence || (status(id).last_run?.sequence ?? -1) > last_run.sequence)
      return false;
    delivered.set(k, last_run.sequence);
    merge(id, { last_run, unseen_completion });
    return true;
  }
  function acknowledged(id: string, completion: UnseenCompletion) {
    const current = status(id);
    if (current.unseen_completion?.token === completion.token && current.last_run?.sequence === completion.sequence)
      merge(id, { last_run: current.last_run, unseen_completion: null });
  }
  function forget(id: string) {
    const k = key(id);
    retired.set(k, ++clock);
    snapshots.delete(k);
    delivered.delete(k);
  }
  return {
    record,
    read,
    merge,
    status,
    acknowledged,
    unread: (id: string) => foreground.value !== key(id) && Boolean(status(id).unseen_completion),
    forget,
    view: (id: string | undefined) => {
      foreground.value = id === undefined ? undefined : key(id);
    },
    reset: () => {
      epoch = ++clock;
      snapshots.clear();
      delivered.clear();
      retired.clear();
    },
  };
}
export const runAttention = createRunAttention();
