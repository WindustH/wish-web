import * as api from '../../core/api/endpoints.ts';
import { bus } from '../../core/bus.ts';
import { describeError } from '../../core/i18n/errorMessages.ts';
import { tr } from '../../core/i18n/tr.ts';
import { chat } from '../../core/state/chatSlice.ts';
import { sessions } from '../../core/state/sessionsSlice.ts';
import { toast } from '../../ui/toast.ts';
import { disposeTerminalView } from './terminalLifetime.ts';

import { confirmArchive, groupLabel } from './sessionPackages.ts';
import { errorDetail } from '../../core/errors.ts';
import { ApiError, getConnectionScope } from '../../core/api/client.ts';
import { busyDeletePrompts, classifyDeleteFailure, type BusyDeletePrompt, type DeleteTarget } from './busyDeletion.ts';
import { requestTreeDelete } from './subtreeDeletion.ts';
type DeleteFailure = Omit<api.BatchFailure, 'details'> & { details?: unknown };
type Removed = (id: string) => void;
export const deleteSession = (id: string, name?: string, removed?: Removed) =>
  remove([{ id, name: name || id.slice(0, 8) }], false, false, removed);
export const deleteSessions = (targets: DeleteTarget[], removed?: Removed) => remove(targets, true, false, removed);

async function deleteOne(id: string, force: boolean) {
  try {
    await api.sessionDelete(id, undefined, force);
    return { succeeded: [id], failed: [] };
  } catch (e) {
    if (!(e instanceof ApiError)) throw e;
    return { succeeded: [], failed: [{ id, status: e.status, error: errorDetail(e), details: e.details }] };
  }
}
async function remove(targets: DeleteTarget[], batch: boolean, force: boolean, removed?: Removed) {
  const scope = getConnectionScope();
  const names = new Map(targets.map((t) => [t.id, t.name]));
  const ids = [...names.keys()];
  const busy: BusyDeletePrompt['targets'] = [],
    groups: DeleteTarget[] = [],
    errors: string[] = [];
  // Force has a per-session 15s settlement deadline. Core prepares four at once;
  // submit one wave at a time rather than time out a still-running 500-session request.
  const limit = force ? 4 : api.MAX_BATCH_IDS;
  let succeeded = 0;
  for (let i = 0; i < ids.length && getConnectionScope() === scope; i += limit) {
    try {
      const result = await sessions.removeRows<DeleteFailure>(ids.slice(i, i + limit), (pending) =>
        batch ? api.sessionsBatchDelete(pending, undefined, force) : deleteOne(pending[0]!, force),
      );
      if (getConnectionScope() !== scope) return;
      for (const id of result.succeeded) {
        succeeded++;
        finalizeRemovedSession(id);
        removed?.(id);
      }
      for (const f of result.failed) {
        if (!names.has(f.id)) continue;
        const t = { id: f.id, name: names.get(f.id)! },
          classified = classifyDeleteFailure(f);
        if (!force && classified.kind === 'busy')
          busy.push({ ...t, entries: classified.entries, extra: classified.extra });
        else if (classified.kind === 'group') groups.push(t);
        else errors.push(`${t.name}: ${describeError(f.error).message}`);
      }
    } catch (cause) {
      errors.push(describeError(cause).message);
      break;
    }
  }
  if (!batch && groups[0]) {
    if (scope === getConnectionScope()) requestTreeDelete(groups[0]);
  } else if (groups.length)
    toast(
      tr(
        '有子代理的会话未删除，请改用归档整组。',
        'Sessions with subagents were not deleted. Archive the group instead.',
      ),
      {
        tone: 'warning',
        action: {
          label: groupLabel(),
          run: () => {
            if (scope === getConnectionScope()) confirmArchive(groups.map((t) => ({ ...t, group: true })));
          },
        },
      },
    );
  if (errors.length)
    toast(errors.slice(0, 3).join('\n') + (errors.length > 3 ? ` (+${errors.length - 3})` : ''), { tone: 'error' });
  if (busy.length)
    busyDeletePrompts.value = [
      ...busyDeletePrompts.value,
      {
        targets: busy,
        succeeded,
        batch,
        retry: () => {
          if (scope === getConnectionScope()) void remove(busy, batch, true, removed);
        },
      },
    ];
}

export function finalizeRemovedSession(id: string) {
  disposeTerminalView(id);
  chat.forgetConversation(id);
  bus.emit('tombstone.session', { id });
  if (chat.sessionId.value === id) chat.close(false);
}
