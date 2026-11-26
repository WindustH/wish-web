import { ApiError } from '../../core/api/client.ts';
import * as api from '../../core/api/endpoints.ts';
import { bus } from '../../core/bus.ts';
import { saveAttachmentDrafts } from '../../core/attachments.ts';
import { describeError } from '../../core/i18n/errorMessages.ts';
import { tr } from '../../core/i18n/tr.ts';
import { chat } from '../../core/state/chatSlice.ts';
import { sessions } from '../../core/state/sessionsSlice.ts';
import { mapConcurrent } from '../../core/util/mapConcurrent.ts';
import { toast } from '../../ui/toast.ts';
import { disposeTerminalView } from './terminalLifetime.ts';

/** Deletes a session: its row leaves the list, and an open conversation with it closes. */
export async function deleteSession(id: string) {
  await sessions.removeRow(id, () => api.sessionDelete(id));
  finalizeRemovedSession(id);
}

/** Optimistically hides every target session immediately, deletes in one batch request
 *  (falling back to bounded concurrency on older backends), and restores any failed rows. */
export async function deleteSessions(targets: { id: string; name: string }[]) {
  if (!targets.length) return;
  const names = new Map(targets.map((item) => [item.id, item.name]));
  const ids = [...names.keys()];
  try {
    const result = await sessions.removeRows(ids, async (pendingIds) => {
      if (pendingIds.length > 1) {
        try {
          const response = await api.sessionsBatchDelete(pendingIds);
          if (response && Array.isArray(response.succeeded) && Array.isArray(response.failed)) return response;
        } catch (cause) {
          if (!(cause instanceof ApiError) || (cause.status !== 404 && cause.status !== 405)) throw cause;
        }
      }
      {
        const succeeded: string[] = [];
        const failed: api.BatchFailure[] = [];
        await mapConcurrent(pendingIds, 4, async (id) => {
          try {
            await api.sessionDelete(id);
            succeeded.push(id);
          } catch (error) {
            failed.push({
              id,
              status: error instanceof ApiError ? error.status : 0,
              error: describeError(error).message,
            });
          }
        });
        return { succeeded, failed };
      }
    });
    for (const id of result.succeeded) finalizeRemovedSession(id);
    if (result.failed.length) {
      const lines = result.failed.map(
        (item) => `${names.get(item.id) || item.id}: ${describeError(item.error).message}`,
      );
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
  } catch (cause) {
    toast(describeError(cause).message, { tone: 'error' });
  }
}

export function finalizeRemovedSession(id: string) {
  disposeTerminalView(id);
  chat.forgetConversation(id);
  saveAttachmentDrafts(id, []);
  bus.emit('tombstone.session', { id });
  if (chat.sessionId.value === id) chat.close(false);
}
