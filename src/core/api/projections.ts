import { instructionSections, type InstructionKind, type InstructionSection } from '../instructions.ts';
import { orderedUserContent, type ContentBlock } from './userContent.ts';
import { operationFailure, type DisplayFailure } from './failures.ts';
import type { ShellSettings, ToolSwitches } from '../sessionExecutionTypes.ts';
export type { ToolDelivery, ToolSwitches } from '../sessionExecutionTypes.ts';
export type { ContentBlock } from './userContent.ts';

// Native session settings; nested protocol values stay raw.
export interface SessionConfig {
  model: string;
  stream: boolean;
  tools: any[];
  max_output_tokens: number | null;
  reasoning: { enabled?: boolean | null; effort?: string | null; summary?: string | null } | null;
  cache: any;
  run: { tools: 'Serial' | 'Parallel'; background_tools_on_input?: boolean };
  compaction?: any;
}
export interface SessionDescriptor {
  id: string;
  name: string;
  /** The session that made this one with `wish session`, which may configure and delete it. */
  parent_id?: string | null;
  created_by?: string | null;
  provider: string;
  revision: number;
  created_at: number;
  updated_at: number;
  cwd: string;
  /** The session's optional built-in tools. */
  tools: ToolSwitches;
  /** This session's own shell; absent while it follows the application's. */
  shell_command?: ShellSettings;
  pending_selection?: unknown;
}
/** One question of an `ask_user` form, with its optional fields settled by the server. */
export interface AskQuestion {
  type: 'choice' | 'text';
  question: string;
  header?: string;
  options?: { label: string; description?: string }[];
  multi_select: boolean;
  allow_other: boolean;
  placeholder?: string;
  multiline: boolean;
}
/** An `ask_user` form the session is waiting on, or one that timed out but still takes answers. */
export interface PendingQuestion {
  call_id: string;
  questions: AskQuestion[];
  asked_at: number;
  timeout_seconds: number | null;
  timed_out: boolean;
}
export interface LastRun {
  sequence: number;
  outcome: 'completed' | 'interrupted' | 'failed';
}
export interface UnseenCompletion {
  sequence: number;
  token: string;
}
export interface RunStatus {
  last_run?: LastRun;
  /** null = authoritative absence for the projected run; undefined = no marker in a partial update. */
  unseen_completion?: UnseenCompletion | null;
}
export function readUnseenCompletion(value: unknown, run: LastRun | undefined): UnseenCompletion | null {
  if (run?.outcome !== 'completed' || !value || typeof value !== 'object') return null;
  const { sequence, token } = value as Partial<UnseenCompletion>;
  return sequence === run.sequence && typeof token === 'string' && token.length > 0 ? { sequence, token } : null;
}
export function readRunStatus(data: any, complete = false): RunStatus {
  const last_run = readLastRun(data?.last_run);
  if (!last_run) return {};
  return {
    last_run,
    unseen_completion:
      complete || Object.hasOwn(data, 'unseen_completion')
        ? readUnseenCompletion(data.unseen_completion, last_run)
        : undefined,
  };
}
function runSequence(value: unknown) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}
export function readLastRun(value: unknown): LastRun | undefined {
  if (!value || typeof value !== 'object') return;
  const candidate = value as Partial<LastRun>;
  const { outcome } = candidate;
  const sequence = runSequence(candidate.sequence);
  if (sequence === undefined) return;
  if (outcome === 'completed' || outcome === 'interrupted' || outcome === 'failed') return { sequence, outcome };
}
export type SessionPhase = 'compacting' | 'running' | 'queued' | 'idle' | 'suspended';
export interface ChildCounts {
  total: number;
  running: number;
  attention: number;
  descendants?: number;
}
export interface SessionView extends RunStatus {
  parent_id: string | null;
  parent_name?: string | null;
  depth?: number;
  children?: ChildCounts;
  id: string;
  name: string;
  provider: string;
  model: string;
  reasoning_effort: string | undefined;
  metadata: any;
  phase: SessionPhase;
  running: boolean;
  running_since?: number | null;
  queue: number;
  revision: number;
  created_at: number;
  updated_at: number;
  active_generation: number;
  standby_preparing: boolean;
  context_tokens: number | null;
  pending_questions: PendingQuestion[];
  background_tools?: { id: string; call_id: string; name: string; status: string }[];
  last_error: DisplayFailure | null;
  /** undefined: legacy API; null: an old instruction source cannot safely be edited. */
  custom_instructions?: string | null;
  agent_custom: any;
  config: SessionConfig;
  descriptor: SessionDescriptor;
  status: any;
}
export type EntryKind =
  | 'run_error'
  | 'history_event'
  | 'system_message'
  | 'developer_message'
  | 'user_message'
  | 'assistant_message'
  | 'tool_result'
  | 'peer_message'
  | 'peer_sent';
export interface EntryPayload {
  via?: 'command';
  instruction_title?: string;
  instruction_observation?: boolean;
  instruction_key?: string;
  instruction_operation?: 'set' | 'remove';
  instruction_kind?: InstructionKind;
  instruction_sections?: InstructionSection[];
  instruction_supplemental?: boolean;
  content: ContentBlock[];
  failure?: DisplayFailure | null;
  tool_name?: string;
  tool_call_id?: string;
  background?: boolean;
  command?: string;
  result?: any;
  metadata?: any;
}
export interface EntryView {
  seq: number;
  id: number | string;
  event_id?: number;
  run_id?: number | null;
  created_at: number;
  kind: EntryKind;
  payload: EntryPayload;
}
// A configured provider as the pickers read it; the remaining settings pass through.
export interface ProviderView {
  credential_ids?: string[];
  id: string;
  display_name?: string | null;
  preset: string;
  enabled: boolean;
  /** Branding from the preset, for the provider icon. */
  brand?: string | null;
  /** Protocol the account reading uses; absent when it is not set up. */
  account_state?: string | null;
  model_catalog_available: boolean;
  reasoning_efforts: Record<string, string | number>;
  models: Record<string, any>;
}

// Native wish-core values -> display models. No old backend protocol is sent or accepted.
export function sessionView(value: any): SessionView {
  const { session, status } = value;
  const config = status.config;
  const phase =
    status.phase === 'Compacting'
      ? 'compacting'
      : status.running
        ? 'running'
        : status.phase === 'Suspended'
          ? 'suspended'
          : status.phase === 'Ready'
            ? 'queued'
            : 'idle';
  return {
    id: session.id,
    parent_id: value.parent_id === undefined ? (session.parent_id ?? null) : value.parent_id,
    parent_name: value.parent_name,
    depth: value.depth,
    children: value.children,
    name: session.name,
    provider: session.provider,
    model: config.model,
    reasoning_effort: config.reasoning?.effort,
    metadata: status.metadata,
    phase,
    running: status.running,
    running_since: status.running_since,
    queue: status.queue_count,
    revision: session.revision,
    created_at: session.created_at,
    updated_at: session.updated_at,
    active_generation: status.active_generation ?? 0,
    standby_preparing: Boolean(status.standby_preparing),
    // Input size of the last conversation call in the active context; null until one completes.
    context_tokens: status.context_tokens ?? null,
    // The forms the ask_user tool still holds open, for their cards.
    pending_questions: status.pending_questions ?? [],
    background_tools: status.background_tools ?? [],
    last_error: operationFailure(status.last_operation),
    ...readRunStatus(status, true),
    ...(typeof status.custom_instructions === 'string' || status.custom_instructions === null
      ? { custom_instructions: status.custom_instructions }
      : {}),
    agent_custom: status.metadata?.agent_custom,
    config,
    descriptor: session,
    status,
  };
}
export function entryView(item: any, sessionId: string): EntryView {
  if (item.content.kind === 'event') {
    const failure = operationFailure({ outcome: item.content.value.Finished });
    const event = item.content.value;
    const compaction = event.CompactionSummary ?? event.ContextCompacted ?? event.UpstreamCompactionCompleted;
    if (compaction) {
      return {
        seq: item.record.sequence,
        id: `event-${item.record.sequence}`,
        event_id: item.record.item?.Event,
        created_at: item.record.recorded_at,
        kind: 'system_message',
        payload: {
          instruction_kind: event.CompactionSummary
            ? 'summary'
            : event.ContextCompacted
              ? 'compaction'
              : 'upstream-compaction',
          content: event.CompactionSummary
            ? (Array.isArray(compaction.content) ? compaction.content : []).flatMap((block: any) =>
                typeof block?.Text?.text === 'string' ? [{ type: 'text', text: block.Text.text }] : [],
              )
            : [],
          metadata: compaction,
        },
      };
    }

    // Durable application events alongside the session's conversation.
    const sent = item.content.value.Application;
    if (sent?.type === 'command_tool_use') {
      return {
        seq: item.record.sequence,
        id: `event-${item.record.sequence}`,
        created_at: item.record.recorded_at,
        kind: 'assistant_message',
        payload: {
          via: 'command',
          content: [
            {
              type: 'tool_call',
              // A timeline sequence is only a display key, never a form address.
              id: sent.name === 'ask_user' && sent.question_id ? sent.question_id : `cmd-${item.record.sequence}`,
              name: sent.name,
              arguments: sent.arguments,
            },
          ],
        },
      };
    }
    if (sent?.type === 'command_question_finished') {
      return {
        seq: item.record.sequence,
        id: `event-${item.record.sequence}`,
        created_at: item.record.recorded_at,
        kind: 'tool_result',
        payload: {
          via: 'command',
          tool_name: 'ask_user',
          tool_call_id: sent.question_id,
          result: { status: 'success', output: { status: sent.status, answers: sent.answers } },
          content: [],
        },
      };
    }
    if (sent?.type === 'image_delivery') {
      return {
        seq: item.record.sequence,
        id: `event-${item.record.sequence}`,
        created_at: item.record.recorded_at,
        kind: 'system_message',
        payload: {
          instruction_kind: 'image-delivery',
          content: (sent.content ?? [])
            .filter((block: any) => typeof block.Text?.text === 'string')
            .map((block: any) => ({ type: 'text', text: block.Text.text })),
        },
      };
    }
    // Image delivery observations are durable facts about what the model could see.
    // Keep each recorded transition, rather than rebuilding the current request state.
    if (
      sent?.type === 'model_instruction' &&
      sent.instruction?.title === '图片输入说明' &&
      sent.operation !== 'remove'
    ) {
      return {
        seq: item.record.sequence,
        id: `event-${item.record.sequence}`,
        created_at: item.record.recorded_at,
        kind: 'system_message',
        payload: {
          instruction_kind: 'image-input',
          content: (sent.instruction.content ?? [])
            .filter((block: any) => typeof block.Text?.text === 'string')
            .map((block: any) => ({ type: 'text', text: block.Text.text })),
        },
      };
    }
    // Request observations describe a model projection, not a message in the transcript.
    // Keep their sequence for paging while excluding them from the conversation/activity rail.
    if (sent?.type === 'model_instruction') {
      return {
        seq: item.record.sequence,
        id: `event-${item.record.sequence}`,
        created_at: item.record.recorded_at,
        kind: 'history_event',
        payload: { content: [] },
      };
    }
    if (sent?.type === 'group_message_sent') {
      return {
        seq: item.record.sequence,
        id: `event-${item.record.sequence}`,
        created_at: item.record.recorded_at,
        kind: 'peer_sent',
        payload: { metadata: sent, content: [{ type: 'text', text: sent.text ?? '' }] },
      };
    }
    return {
      seq: item.record.sequence,
      id: `event-${item.record.sequence}`,
      event_id: item.record.item?.Event,
      created_at: item.record.recorded_at,
      kind: failure ? 'run_error' : 'history_event',
      payload: { failure, content: [] },
    };
  }
  const entry = item.content.value;
  const [type, message] = Object.entries<any>(entry.message)[0];
  const result: EntryView = {
    seq: item.record.sequence,
    id: entry.id,
    run_id: item.record.model_call_id,
    created_at: item.record.recorded_at,
    kind: 'system_message',
    payload: { content: [] },
  };
  const blocks = (content: any[] | undefined): ContentBlock[] =>
    (content ?? []).map((block) =>
      block.Text
        ? { type: 'text', text: block.Text.text }
        : block.MediaRef
          ? {
              type: 'file',
              blob_id: `${sessionId}/${block.MediaRef.blob_id}`,
              filename: block.MediaRef.label,
              byte_count: block.MediaRef.byte_count,
              mime_type: block.MediaRef.mime_type,
            }
          : block.ImageRef
            ? {
                type: 'image',
                ...block.ImageRef,
                blob_id: `${sessionId}/${block.ImageRef.blob_id}`,
                immutable_image: true,
              }
            : block.Image?.image_blob_id
              ? {
                  type: 'image',
                  mime_type: block.Image.mime_type,
                  blob_id: `${sessionId}/${block.Image.image_blob_id}`,
                  immutable_image: true,
                  dimensions: block.Image.dimensions,
                }
              : { type: 'image', ...block.Image },
    );
  switch (type) {
    case 'Developer':
    case 'User': {
      if (message.metadata?.source === 'ask_user_answer') {
        // Answers given after the question timed out; they show on the question's card.
        result.kind = 'developer_message';
        result.payload = { metadata: message.metadata, content: blocks(message.content) };
      } else if (message.metadata?.source === 'event_delivery' || message.metadata?.source === 'elicit_update') {
        // Core delivers this as model input, not an authored chat turn. Keep it
        // on the activity rail and out of the composer's prompt recall.
        result.kind = 'system_message';
        result.payload = { metadata: message.metadata, content: blocks(message.content) };
      } else if (message.metadata?.source === 'background_tool_finished') {
        result.kind = 'developer_message';
        result.payload = {
          tool_name: message.metadata.tool_name,
          background: true,
          metadata: { ...message.metadata, ...message.metadata.tool_metadata },
          result: message.metadata.result,
          content: blocks(message.content),
        };
      } else if (message.metadata?.source === 'background_execution_finished') {
        const raw = (message.content ?? [])
          .filter((b: any) => b.Text)
          .map((b: any) => b.Text.text)
          .join('\n');
        let completion = message.metadata?.completion;
        if (!completion) {
          try {
            completion = JSON.parse(raw.slice(raw.indexOf('\n') + 1));
          } catch {}
        }
        result.kind = 'developer_message';
        result.payload = {
          tool_name: 'shell',
          background: true,
          command: completion?.command,
          metadata: message.metadata,
          result: completion?.result ? { status: 'success', output: completion.result } : undefined,
          content: [{ type: 'text', text: raw }],
        };
      } else if (['group', 'session_message'].includes(message.metadata?.source)) {
        // A peer message; legacy group headers remain readable from their stored metadata.
        result.kind = 'peer_message';
        result.payload = { metadata: message.metadata, content: blocks(message.content) };
      } else {
        result.kind = type === 'Developer' ? 'developer_message' : 'user_message';
        result.payload = { metadata: message.metadata, content: blocks(message.content) };
      }
      break;
    }
    case 'Assistant':
      result.kind = 'assistant_message';
      result.payload.content = blocks(message.content);
      break;
    case 'Reasoning':
      result.kind = 'assistant_message';
      result.payload.content = [
        {
          type: 'reasoning',
          display_summary: typeof message.display === 'string' && message.display.length > 0,
          text: message.display || message.plaintext,
        },
      ];
      break;
    case 'ToolUse':
      result.kind = 'assistant_message';
      result.payload.content = [
        { type: 'tool_call', id: message.call_id, name: message.name, arguments: message.arguments },
      ];
      break;
    case 'ToolResult':
      result.kind = 'tool_result';
      result.payload = {
        tool_name: message.name,
        tool_call_id: message.call_id,
        result: message.content,
        metadata: message.metadata,
        content: [
          {
            type: 'text',
            text: typeof message.content === 'string' ? message.content : JSON.stringify(message.content, null, 2),
          },
        ],
      };
      break;
    default:
      result.payload = {
        metadata: message.metadata,
        content: message.content ? blocks(message.content) : [{ type: 'text', text: JSON.stringify(message, null, 2) }],
      };
  }
  if (type === 'System' && message.metadata?.source === 'wish_agent_instructions') {
    result.payload.instruction_sections = instructionSections(
      (message.content ?? []).map((block: any) => block.Text?.text ?? '').join('\n\n'),
    );
  }
  if (entry.origin === 'Summary' || type === 'UpstreamCompaction') {
    result.kind = 'system_message';
    result.payload.instruction_kind = type === 'UpstreamCompaction' ? 'upstream-compaction' : 'summary';
  }
  if (type === 'User' && Array.isArray(message.metadata?.input_parts)) {
    result.payload.content = orderedUserContent(message, sessionId, result.payload.content);
    return result;
  }
  const files = message.metadata?.attachments?.filter((a: any) => a.kind === 'file') ?? [];
  if (files.length)
    result.payload.content.push(
      ...files.map((a: any) => ({
        type: 'file',
        blob_id: `${sessionId}/${a.id}`,
        filename: a.name,
        byte_count: a.byte_count,
      })),
    );
  return result;
}
export function providerView(p: any): ProviderView {
  return {
    ...p,
    preset: p.preset ?? '',
    enabled: p.enabled,
    model_catalog_available: !!p.model_list,
    reasoning_efforts: p.reasoning_efforts ?? {},
    models: p.models ?? {},
  };
}
