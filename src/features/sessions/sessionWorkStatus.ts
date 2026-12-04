import { tr } from '../../core/i18n/tr.ts';
import type { SessionPhase } from '../../core/api/projections.ts';

export type SessionStatusGlyph =
  'working' | 'compact' | 'waiting' | 'queued' | 'paused' | 'stopped' | 'failed' | 'completed' | 'idle';

/** A stable engine result may distinguish terminal states; a phase alone never does. */
export function sessionStatusGlyph(input: {
  phase: SessionPhase;
  waiting?: boolean;
  unseenCompletion?: boolean;
  outcome?: 'completed' | 'interrupted' | 'failed';
}): SessionStatusGlyph {
  if (input.waiting) return 'waiting';
  if (input.phase === 'compacting') return 'compact';
  if (input.phase === 'running') return 'working';
  if (input.phase === 'queued') return 'queued';
  if (input.outcome === 'interrupted') return 'stopped';
  if (input.outcome === 'failed') return 'failed';
  if (input.phase === 'suspended') return 'paused';
  if (input.outcome === 'completed' && input.unseenCompletion) return 'completed';
  return 'idle';
}

export function sessionStatusLabel(kind: SessionStatusGlyph, unread = false): string {
  switch (kind) {
    case 'working':
      return tr('运行中', 'Running');
    case 'compact':
      return tr('正在整理上下文', 'Compacting context');
    case 'waiting':
      return tr('等待你回答', 'Waiting for your answer');
    case 'queued':
      return tr('已排队', 'Queued');
    case 'paused':
      return tr('已暂停', 'Paused');
    case 'stopped':
      return tr('已中断', 'Interrupted');
    case 'failed':
      return tr('运行失败', 'Run failed');
    case 'completed':
      return unread ? tr('已完成，未查看', 'Completed, not viewed') : tr('已完成', 'Completed');
    case 'idle':
      return tr('空闲', 'Idle');
  }
}
