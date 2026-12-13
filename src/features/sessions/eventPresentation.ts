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

export function deliveryReason(error: string) {
  switch (error) {
    case 'paused or activation budget reached':
      return tr('当时已暂停、正在冷却或已达唤醒上限', 'Paused, cooling down or at the wake limit');
    case 'not admitted; inspect session and queue':
      return tr('未能启动，请检查会话和队列', 'Could not start. Check the session and queue.');
    case 'automatic runs at capacity':
      return tr('同时运行的自动任务已达上限', 'All automatic run slots were busy');
    case 'paused':
      return tr('自动唤醒已暂停', 'Wake-ups were paused');
    case 'wake disabled':
      return tr('未开启自动唤醒', 'Wake-ups were off');
    case 'daily activation budget reached':
      return tr('当天唤醒次数已达上限', 'Daily wake limit reached');
    case 'hourly activation budget reached':
      return tr('该小时唤醒次数已达上限', 'Hourly wake limit reached');
    case 'activation cooldown':
      return tr('仍在唤醒冷却期内', 'Wake cooldown was still active');
    default:
      return error;
  }
}

export function deliveryLabel(status: string) {
  switch (status) {
    case 'inbox':
      return tr('待确认', 'Pending');
    case 'notified':
      return tr('已通知', 'Notified');
    case 'notify':
      return tr('待通知', 'To notify');
    case 'context':
      return tr('下次运行时带入', 'Next run');
    case 'wake':
      return tr('等待唤醒', 'Waiting to wake');
    case 'error':
      return tr('过滤失败', 'Filter failed');
    default:
      return status;
  }
}
