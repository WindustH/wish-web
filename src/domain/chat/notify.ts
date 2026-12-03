// Session notices follow the global event stream, including sessions outside the current view.
import { prefs } from '../../core/state/prefsSlice.ts';
import { bus } from '../../core/bus.ts';
import { sessionNotice, type SessionNotice } from './sessionNotice.ts';
import { createRunFailureWatch } from '../../core/runFailures.ts';
import { createQuestionWatch } from '../../core/questionWatch.ts';
import { platform } from '../../platform/index.ts';
import { toast } from '../../ui/toast.ts';

import { childRow, childRead } from '../../core/state/subagents.ts';
import { describeError } from '../../core/i18n/errorMessages.ts';
import { tr } from '../../core/i18n/tr.ts';
import { SESSION_PROVIDER_UNAVAILABLE } from '../../core/errors.ts';
export function installBackgroundNotify(
  isViewingSession: (id: string) => boolean,
  openGroup?: (parent: string) => void,
  hasForegroundStream = isViewingSession,
) {
  async function show(sessionId: string, name: string, event: SessionNotice, tag: string) {
    const hidden = platform('app').isHidden();
    if (!hidden && isViewingSession(sessionId)) return;
    const { text: title, detail: body, icon, tone } = sessionNotice(name || sessionId.slice(0, 8), event);
    if (!hidden) {
      toast(title, { sessionId, detail: body, icon, tone });
      return;
    }
    if (!prefs.notifyOnFailure.value) return;
    const notify = platform('notify');
    if (notify.permission() !== 'granted') return;
    try {
      await notify.show({ title, body, tag });
    } catch (error) {
      console.warn('[notify]', error);
    }
  }

  const batches = new Map<string, { members: Map<string, string>; timer: ReturnType<typeof setTimeout> }>();
  function clearBatches() {
    for (const b of batches.values()) clearTimeout(b.timer);
    batches.clear();
  }
  function completed(parent: string, id: string, name: string) {
    if (platform('app').isHidden() || isViewingSession(id)) return;
    let batch = batches.get(parent);
    if (!batch) {
      const members = new Map<string, string>();
      const timer = setTimeout(() => {
        batches.delete(parent);
        if (platform('app').isHidden()) return;
        for (const child of members.keys()) if (isViewingSession(child)) members.delete(child);
        if (!members.size) return;
        if (members.size === 1) {
          const [child, label] = [...members][0]!;
          void show(child, label, { kind: 'idle' }, '');
        } else {
          const { text, tone, icon } = sessionNotice('', { kind: 'subagents-done', count: members.size });
          toast(text, {
            tone,
            icon,
            action: openGroup ? { label: tr('打开', 'Open'), run: () => openGroup(parent) } : undefined,
            sessionId: parent,
          });
        }
      }, 3000);
      batch = { members, timer };
      batches.set(parent, batch);
    }
    batch.members.set(id, name);
  }
  let failures = createRunFailureWatch();
  let questions = createQuestionWatch();
  const working = new Set<string>();
  let explicitFailures = false;
  const stopSnapshot = bus.on('sync.snapshot', ({ sessionFailures }) => {
    explicitFailures = !!sessionFailures;
    working.clear();
    childRead.reset();
    clearBatches();
    failures = createRunFailureWatch();
    questions = createQuestionWatch();
  });
  const stopUpdates = bus.on('upsert.session', ({ body: session }) => {
    const { id, phase } = session;
    const name = session.name || id.slice(0, 8);
    if (session.parent_id) childRead.observe(childRow(session), !platform('app').isHidden() && isViewingSession(id));
    const failure = failures.observe(session);
    const wasWorking = working.has(id);
    if (phase === 'running') working.add(id);
    else if (phase === 'idle' || phase === 'suspended') working.delete(id);

    const forms = questions.observe(session);
    if (failure && !explicitFailures) {
      void show(id, name, { kind: 'failed', detail: describeError(failure).message }, `wish-run-failed-${id}`);
    } else if (!session.last_error && wasWorking && phase === 'idle' && !forms.length) {
      if (session.parent_id) {
        if (!session.pending_questions?.length) completed(session.parent_id, id, name);
      } else void show(id, name, { kind: 'idle' }, `wish-session-idle-${id}`);
    }
    for (const form of forms) {
      void show(
        id,
        name,
        { kind: 'question', detail: form.questions.map((item) => item.question).join('\n') },
        `wish-question-${form.call_id}`,
      );
    }
  });
  const stopFailure = bus.on('session.failed', ({ id, name, failure }) => {
    // Chat owns this report when its session stream is in the foreground, including under settings.
    if (failure.code === SESSION_PROVIDER_UNAVAILABLE && !platform('app').isHidden() && hasForegroundStream(id)) return;
    void show(id, name, { kind: 'failed', detail: describeError(failure).message }, `wish-run-failed-${id}`);
  });
  const stopRetry = bus.on('session.retry', ({ id, name, retry }) => {
    void show(
      id,
      name,
      {
        kind: 'retry',
        operation: retry.operation,
        attempt: retry.retry,
        max: retry.maxRetries,
        detail: retry.failure ? describeError(retry.failure).message : '',
      },
      `wish-retry-${id}-${retry.requestId}-${retry.retry}`,
    );
  });
  const stopRecovery = bus.on('session.recovery', ({ id, name, attempt }) => {
    void show(id, name, { kind: 'recovery', attempt }, `wish-recovery-${id}-${attempt}`);
  });
  const stopDeletions = bus.on('tombstone.session', ({ id, parent_id }) => {
    if (parent_id) {
      childRead.forget(parent_id, id);
      batches.get(parent_id)?.members.delete(id);
    }
    working.delete(id);
    failures.forget(id);
    questions.forget(id);
  });
  return () => {
    clearBatches();
    childRead.reset();
    stopSnapshot();
    stopUpdates();
    stopFailure();
    stopRetry();
    stopRecovery();
    stopDeletions();
  };
}
