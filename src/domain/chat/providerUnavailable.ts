import { bus } from '../../core/bus.ts';
import { SESSION_PROVIDER_UNAVAILABLE } from '../../core/errors.ts';
import { describeError } from '../../core/i18n/errorMessages.ts';
import { tr } from '../../core/i18n/tr.ts';
import { showError } from '../../ui/errorDialog.ts';

export function reportUnavailableProvider(phase: 'input' | 'run') {
  showError({
    title:
      phase === 'run'
        ? tr('运行未开始：提供商不可用', 'Could not start: provider unavailable')
        : tr('发送失败：提供商不可用', 'Could not send: provider unavailable'),
    message: describeError({ code: SESSION_PROVIDER_UNAVAILABLE }).message,
    hint:
      phase === 'run'
        ? tr(
            '原消息仍在待发送队列。更换后可继续处理队列，无需重新发送。',
            'Your message is still queued. After switching, continue the queue without resending the message.',
          )
        : undefined,
  });
}

export const installProviderUnavailableReports = () =>
  bus.on('session.provider_unavailable', ({ phase }) => reportUnavailableProvider(phase));
