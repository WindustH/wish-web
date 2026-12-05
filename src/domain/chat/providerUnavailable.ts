import { bus } from '../../core/bus.ts';
import { SESSION_PROVIDER_UNAVAILABLE } from '../../core/errors.ts';
import { describeError } from '../../core/i18n/errorMessages.ts';
import { tr } from '../../core/i18n/tr.ts';
import { toast } from '../../ui/toast.ts';
export function reportUnavailableProvider(phase: 'input' | 'run', failure?: unknown) {
  toast(phase === 'run' ? tr('无法运行所选模型', 'Cannot run the selected model') : tr('发送失败', 'Send failed'), {
    tone: 'error',
    detail: describeError(failure ?? { code: SESSION_PROVIDER_UNAVAILABLE }).message,
  });
}
export const installProviderUnavailableReports = () =>
  bus.on('session.provider_unavailable', ({ phase, failure }) => reportUnavailableProvider(phase, failure));
