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
const blocked = 'session has subagents; archive the group instead';
function suggestGroup(targets: { id: string; name?: string }[]) {
  toast(describeError(blocked).message, {
    tone: 'warning',
    action: { label: groupLabel(), run: () => confirmArchive(targets.map((t) => ({ ...t, group: true }))) },
  });
}
/** Deletes a session: its row leaves the list, and an open conversation with it closes. */
export async function deleteSession(id: string, name?: string) {
  try {
    await sessions.removeRow(id, () => api.sessionDelete(id));
  } catch (e) {
    if ((e as { status?: number }).status === 409 && errorDetail(e) === blocked) {
      suggestGroup([{ id, name }]);
      return;
    }
    throw e;
  }
  finalizeRemovedSession(id);
}

/** Removes sessions in bounded batches and reports the rows Core could not delete. */
export async function deleteSessions(targets: { id: string; name: string }[]) {
  const names = new Map(targets.map((item) => [item.id, item.name]));
  const ids = [...names.keys()];
  const failed: api.BatchFailure[] = [];
  try {
    for (let start = 0; start < ids.length; start += api.MAX_BATCH_IDS) {
      const batch = ids.slice(start, start + api.MAX_BATCH_IDS);
      const result = await sessions.removeRows(batch, api.sessionsBatchDelete);
      for (const id of result.succeeded) finalizeRemovedSession(id);
      const groups = result.failed.filter((f) => f.status === 409 && f.error === blocked);
      if (groups.length) suggestGroup(groups.map((f) => ({ id: f.id, name: names.get(f.id) })));
      failed.push(...result.failed.filter((f) => !groups.includes(f)));
    }
  } catch (cause) {
    toast(describeError(cause).message, { tone: 'error' });
  }
  if (failed.length) {
    const lines = failed.map((item) => `${names.get(item.id) || item.id}: ${describeError(item.error).message}`);
    toast(
      lines.length <= 3
        ? lines.join('\n')
        : tr(
            `有 ${lines.length} 个会话未能删除：${lines[0]}`,
            `${lines.length} sessions could not be deleted: ${lines[0]}`,
          ),
      { tone: 'error' },
    );
  }
}

export function finalizeRemovedSession(id: string) {
  disposeTerminalView(id);
  chat.forgetConversation(id);
  bus.emit('tombstone.session', { id });
  if (chat.sessionId.value === id) chat.close(false);
}
