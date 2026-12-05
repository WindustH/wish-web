import { bus } from '../../core/bus.ts';
import { SESSION_PROVIDER_UNAVAILABLE } from '../../core/errors.ts';
import { describeError } from '../../core/i18n/errorMessages.ts';
import { tr } from '../../core/i18n/tr.ts';
import { toast } from '../../ui/toast.ts';
export function reportUnavailableProvider(phase: 'input' | 'run', failure?: unknown) {
  toast(
    phase === 'run'
      ? tr('运行未开始：提供商不可用', 'Could not start: provider unavailable')
      : tr('发送失败', 'Send failed'),
    {
      tone: 'error',
      detail: [
        describeError(failure ?? { code: SESSION_PROVIDER_UNAVAILABLE }).message,
        phase === 'run'
          ? tr('原消息仍在队列中，无需重新发送。', 'Your message is still queued; no need to resend.')
          : '',
      ]
        .filter(Boolean)
        .join(' '),
    },
  );
}
export const installProviderUnavailableReports = () =>
  bus.on('session.provider_unavailable', ({ phase, failure }) => reportUnavailableProvider(phase, failure));
