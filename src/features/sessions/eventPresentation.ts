import { tr } from '../../core/i18n/tr.ts';

export function eventLabel(kind: string): string {
  switch (kind) {
    case 'external.received':
      return tr('外部事件', 'External event');
    case 'timer.fired':
      return tr('定时器', 'Timer');
    case 'custom.emitted':
      return tr('自定义事件', 'Custom event');
    case 'session.created':
      return tr('新建会话', 'Session created');
    case 'message.user.created':
      return tr('用户消息', 'User message');
    case 'task.completed':
      return tr('任务完成', 'Task completed');
    case 'task.failed':
      return tr('任务失败', 'Task failed');
    case 'task.timeout':
      return tr('任务超时', 'Task timed out');
    case 'task.cancelled':
      return tr('任务取消', 'Task cancelled');
    case 'run.completed':
      return tr('运行完成', 'Run completed');
    case 'run.failed':
      return tr('运行失败', 'Run failed');
    case 'run.interrupted':
      return tr('运行中断', 'Run interrupted');
    default:
      return tr('其他事件', 'Other event');
  }
}
