import { onScopeDispose, shallowReactive, watch } from 'vue';
import type { PendingMessage } from '../../core/state/pendingMessages.ts';
import { isUnavailableProvider } from '../../core/errors.ts';
import { describeError } from '../../core/i18n/errorMessages.ts';
import { tr } from '../../core/i18n/tr.ts';
import { toast, dismissToast } from '../../ui/toast.ts';

const asSendNotice = (m: PendingMessage) => m.state === 'failed' && (m.uncertain || isUnavailableProvider(m.error));
/** Notices own presentation only. The outbox still owns retry identity, attachments, and echo reconciliation. */
export function useSendNotices(
  messages: () => PendingMessage[],
  ops: {
    check: () => unknown;
    retry: (id: string) => unknown;
    edit: (id: string) => unknown;
  },
) {
  const dismissed = shallowReactive(new Set<string>());
  const showing = new Map<string, { message: PendingMessage; toastId: number }>();
  watch(
    messages,
    (current) => {
      for (const [id, shown] of showing)
        if (!current.includes(shown.message)) {
          dismissToast(shown.toastId);
          showing.delete(id);
          dismissed.delete(id);
        }
      for (const m of current) {
        if (!asSendNotice(m) || showing.has(m.id)) continue;
        const guarded = (fn: () => unknown) => () => {
          if (messages().includes(m)) fn();
        };
        const actions = [
          ...(m.uncertain ? [{ label: tr('核对送达状态', 'Check delivery'), run: guarded(ops.check) }] : []),
          ...(!(m.uncertain && m.mode === 'queue')
            ? [{ label: tr('退回输入框', 'Return to composer'), run: guarded(() => ops.edit(m.id)) }]
            : []),
          ...(m.retryable ? [{ label: tr('重试发送', 'Retry sending'), run: guarded(() => ops.retry(m.id)) }] : []),
        ];
        const toastId = toast(
          m.uncertain ? tr('暂时无法确认是否送达', 'Delivery could not be confirmed') : tr('发送失败', 'Send failed'),
          {
            persistent: true,
            tone: m.uncertain ? 'warning' : 'error',
            detail: describeError(m.error).message,
            actions,
            onDismiss: guarded(() => dismissed.add(m.id)),
          },
        );
        showing.set(m.id, { message: m, toastId });
      }
    },
    { immediate: true },
  );
  onScopeDispose(() => {
    for (const item of showing.values()) dismissToast(item.toastId);
  });
  // Closing an alert never discards an unresolved submission. Its recovery actions move inline.
  return (m: PendingMessage) => !asSendNotice(m) || dismissed.has(m.id);
}
