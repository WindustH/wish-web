import { bus } from '../bus.ts';
import { operationFailure, type DisplayFailure } from '../api/failures.ts';
import { readUpstreamRetry, type UpstreamRetry } from '../upstreamRetry.ts';
// Stream event processing and live execution state for chat sessions.
import { i18n } from '../i18n/index.ts';

export interface ToolCallData {
  name: string;
  args: string;
}

export interface StreamState {
  active: boolean;
  phase: 'idle' | 'pending' | 'streaming';
  activity: 'working' | 'writing' | 'thinking' | 'preparingTool' | 'tool';
  text: string;
  reasoning: string;
  toolCalls: Record<string | number, ToolCallData>;
  currentTool: string | null;
  runningTools?: { id: string; name: string; args: Record<string, unknown> }[];
  usage: any;
  recovery?: { attempt: number; delayMs: number };
  error: any;
  gap: boolean;
  startedAt: number;
  standbyPreparing: boolean;
  retries: Record<string, UpstreamRetry>;
}

export function createEmptyStream(): StreamState {
  return {
    active: false,
    phase: 'idle',
    activity: 'working',
    text: '',
    reasoning: '',
    toolCalls: {},
    currentTool: null,
    usage: null,
    error: null,
    gap: false,
    startedAt: 0,
    standbyPreparing: false,
    retries: {},
  };
}

export interface StreamCallbacks {
  onClose: () => void;
  // Old history was cleared: the loaded pages may show what is gone.
  onHistoryPruned: () => void;
  onScheduleRefresh: () => void;
  onTurnComplete: (kind: string, turnVersion: number) => void;
  onOperationEnding?: (failure: DisplayFailure | null) => void;
  onTurnStarted?: () => void;
  // Something worth a passing note to the user, already worded.
  onNotice: (message: string) => void;
  onError: (err: unknown) => void;
}

export function createStreamProcessor(callbacks: StreamCallbacks) {
  function copyState(state: StreamState): StreamState {
    return {
      ...state,
      toolCalls: Object.fromEntries(Object.entries(state.toolCalls).map(([k, v]) => [k, { ...v }])),
      retries: { ...state.retries },
      usage: state.usage && { ...state.usage },
    };
  }
  let turnVersion = 0;
  let reasoningBlocks = new Map<number, { plain: string; display: string }>();

  type StreamCheckpoint =
    { revision: number; state: StreamState; reasoning: Map<number, { plain: string; display: string }> } | undefined;

  let checkpoint: StreamCheckpoint;

  function reset() {
    checkpoint = undefined;
    turnVersion = 0;
    reasoningBlocks.clear();
  }

  function getTurnVersion() {
    return turnVersion;
  }

  function processFrame(frameData: string, current: StreamState): StreamState {
    try {
      const data = JSON.parse(frameData);

      if (data.type === 'deleted') {
        callbacks.onClose();
        return current;
      }

      if (data.type === 'elicit_changed') {
        bus.emit('elicit.changed', data);
        if (data.created) bus.emit('library.files.changed', { session: data.session });
        return current;
      }
      if (data.type === 'history_pruned') {
        callbacks.onHistoryPruned();
        return current;
      }
      // Application history can be written outside a model run, including peer messages.
      if (data.type === 'history_changed') {
        callbacks.onScheduleRefresh();
        return current;
      }

      if (data.type === 'snapshot' && Array.isArray(data.live_events)) {
        turnVersion++;
        reasoningBlocks.clear();
        checkpoint = undefined;
        let savedCheckpoint: StreamCheckpoint;
        if (data.stream_checkpoint) {
          let saved = createEmptyStream();
          for (const event of data.stream_checkpoint.events ?? []) {
            saved = applySessionEvent(event, saved, true);
          }
          savedCheckpoint = {
            revision: data.stream_checkpoint.revision,
            state: copyState(saved),
            reasoning: structuredClone(reasoningBlocks),
          };
          reasoningBlocks.clear();
        }
        let next = { ...createEmptyStream(), active: !!data.data?.status?.running };
        for (const event of data.live_events) {
          next = applySessionEvent(event, next, true);
        }
        checkpoint = savedCheckpoint;
        next.retries = Object.fromEntries(
          (data.retries ?? []).flatMap((value: any) => {
            const retry = readUpstreamRetry(value, data.server_time);
            return retry ? [[retry.requestId, retry]] : [];
          }),
        );
        callbacks.onScheduleRefresh();
        return next;
      }

      if (data.type === 'snapshot' || data.type === 'gap') {
        callbacks.onScheduleRefresh();
        return { ...current, gap: data.type === 'gap' };
      }

      if (data.type === 'upstream_retry') {
        const retries = { ...current.retries };
        const value = data.retry;
        if (value?.phase === 'finished') delete retries[value.request_id];
        else {
          const retry = readUpstreamRetry(value);
          if (retry) retries[retry.requestId] = retry;
        }
        return { ...current, retries };
      }

      if (data.type === 'operation_failed' || data.type === 'operation_finished') {
        callbacks.onScheduleRefresh();
        const failure = operationFailure(data);
        callbacks.onOperationEnding?.(failure);
        return { ...current, active: false, phase: 'idle', error: failure, retries: {} };
      }

      if (data.type !== 'session_event') {
        return current;
      }

      return applySessionEvent(data.event, current, false);
    } catch (cause) {
      callbacks.onError(cause);
      return current;
    }
  }

  // A snapshot rebuilds display state, not the live transitions that produced it.
  function applySessionEvent(payload: object, current: StreamState, replay: boolean): StreamState {
    const [kind, event] = Object.entries(payload)[0] as [string, any];

    if (kind === 'TurnStarted') {
      if (!replay) callbacks.onTurnStarted?.();
      checkpoint = undefined;
      turnVersion++;
      reasoningBlocks.clear();
      return {
        ...createEmptyStream(),
        retries: current.retries,
        active: true,
        phase: 'streaming',
        startedAt: Date.now(),
      };
    }

    if (kind === 'ModelStream') {
      const [type, value] = Object.entries(event)[0] as [string, any];

      if (type === 'Checkpoint') {
        checkpoint = {
          revision: value.revision,
          state: copyState(current),
          reasoning: structuredClone(reasoningBlocks),
        };
        return current;
      }
      if (type === 'Rewind') {
        if (!checkpoint || checkpoint.revision !== value.revision) return { ...current, gap: true };
        reasoningBlocks = structuredClone(checkpoint.reasoning);
        return { ...copyState(checkpoint.state), retries: current.retries };
      }
      if (type === 'Recovering') {
        return { ...current, recovery: { attempt: value.attempt, delayMs: value.delay_ms }, activity: 'working' };
      }
      if (['TextDelta', 'ReasoningDelta', 'ReasoningDisplayDelta', 'ToolUseDelta', 'Stop'].includes(type)) {
        current = { ...current, recovery: undefined };
      }

      if (type === 'BlockStart' && value.kind === 'Reasoning') {
        return { ...current, active: true, phase: 'streaming', activity: 'thinking' };
      }

      if (type === 'TextDelta') {
        return {
          ...current,
          active: true,
          phase: 'streaming',
          activity: 'writing',
          text: current.text + value.delta,
        };
      }

      if (type === 'ReasoningDelta' || type === 'ReasoningDisplayDelta') {
        const block = reasoningBlocks.get(value.index) ?? { plain: '', display: '' };
        if (type === 'ReasoningDelta') {
          block.plain += value.delta;
        } else {
          block.display += value.delta;
        }
        reasoningBlocks.set(value.index, block);
        return {
          ...current,
          active: true,
          phase: 'streaming',
          activity: 'thinking',
          reasoning: [...reasoningBlocks.values()].map((b) => b.display || b.plain).join('\n'),
        };
      }

      if (type === 'ToolUseDelta') {
        const calls = { ...current.toolCalls };
        const previous = calls[value.index] ?? { name: '', args: '' };
        calls[value.index] = {
          name: value.name ?? previous.name,
          args: previous.args + value.arguments,
        };
        return {
          ...current,
          activity: 'preparingTool',
          toolCalls: calls,
          currentTool: calls[value.index].name,
        };
      }

      if (type === 'Usage') {
        return { ...current, usage: value };
      }
    }

    if (kind === 'ToolStarted') {
      return {
        ...current,
        activity: 'tool',
        currentTool: event.name,
        runningTools: [
          ...(current.runningTools ?? []).filter((call) => call.id !== event.call_id),
          { id: event.call_id, name: event.name, args: event.arguments ?? {} },
        ],
      };
    }

    if (kind === 'CompactionSummaryStarted') {
      return { ...current, standbyPreparing: true };
    }

    if (['CompactionSummary', 'ContextCompacted', 'UpstreamCompactionCompleted'].includes(kind)) {
      if (!replay) callbacks.onScheduleRefresh();
    }

    if (kind === 'CompactionSummary' || kind === 'CompactionSummaryFailed') {
      return { ...current, standbyPreparing: false };
    }

    if (kind === 'CompactionTranslationStarted') {
      return { ...current, active: true, phase: 'streaming', activity: 'working' };
    }

    if (kind === 'CompactionTranslationFailed') {
      if (!replay) callbacks.onNotice(i18n.t('notify.compactionTranslationFailed'));
      return current;
    }

    if (kind === 'CompactionTranslationCompleted') {
      if (!replay) callbacks.onScheduleRefresh();
      return current;
    }

    if (kind === 'ContextCompacted') {
      return { ...current, standbyPreparing: false };
    }

    if (['ResponseAccepted', 'ResponseInterrupted', 'ToolFinished', 'Finished'].includes(kind)) {
      if (!replay) callbacks.onTurnComplete(kind, turnVersion);
      if (!replay) callbacks.onScheduleRefresh();
    }

    if (kind === 'ToolFinished') {
      const runningTools = (current.runningTools ?? []).filter((call) => call.id !== event.call?.call_id);
      const next = runningTools.at(-1);
      return {
        ...current,
        runningTools,
        currentTool: next?.name ?? null,
        activity: next ? 'tool' : current.activity === 'tool' ? 'working' : current.activity,
      };
    }

    return current;
  }

  return {
    processFrame,
    reset,
    getTurnVersion,
  };
}
