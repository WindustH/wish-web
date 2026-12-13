import { shallowRef } from 'vue';
import { ApiError, getConnectionScope } from '../api/client.ts';
import { outcomeUnknown } from '../errors.ts';
import { messageSend } from '../api/endpoints.ts';
import { uploadAttachments, type AttachmentInput } from '../attachments.ts';
import { splitAttachmentText } from '../attachmentPlaceholders.ts';
import { expandSkillPaths } from '../skillMentions.ts';
import { expandPastedText } from '../pastedText.ts';
import type { InputMode } from '../api/types.ts';
import type { ContentBlock } from '../api/userContent.ts';
import type { ReplyReference } from '../replyReferences.ts';
import { randomUuid as requestId } from '../../platform/uuid.ts';

export interface MessageDraft {
  text: string;
  attachments: AttachmentInput[];
  mode?: InputMode;
}

export interface PendingMessage {
  id: string;
  owner: string;
  queued: boolean;
  mode?: InputMode;
  draft: MessageDraft;
  state: 'waiting' | 'uploading' | 'sending' | 'acked' | 'failed';
  entry?: number;
  error?: unknown;
  uncertain?: boolean;
  retryable?: boolean;
}

type Submission = {
  text: string;
  attachments: AttachmentInput[];
  references?: ReplyReference[];
  metadata?: unknown;
  mode?: InputMode;
};
// The composer keeps its draft until the first input receipt (or an uncertain handoff to the outbox).
export type FirstAttempt = { status: 'accepted' | 'uncertain' | 'forgotten' } | { status: 'refused'; error: unknown };
type Job = Submission & {
  notify?: (outcome: FirstAttempt) => void;
  scope: string;
  controller: AbortController;
  body?: Parameters<typeof messageSend>[1];
};

function preview(item: AttachmentInput): AttachmentInput {
  const previewBlob =
    item.previewBlob ??
    (item.kind === 'image' && item.bytes.byteLength ? new Blob([item.bytes], { type: item.mime }) : undefined);
  return {
    ...item,
    previewBlob,
    localUrl: previewBlob ? URL.createObjectURL(previewBlob) : '',
  };
}
export const captureMessageDraft = (draft: MessageDraft): MessageDraft => ({
  text: draft.text,
  attachments: draft.attachments.map(preview),
  ...(draft.mode ? { mode: draft.mode } : {}),
});
export function releaseMessageDraft(draft: MessageDraft) {
  for (const attachment of draft.attachments) if (attachment.localUrl) URL.revokeObjectURL(attachment.localUrl);
}

export function pendingUserContent(owner: string, draft: MessageDraft): ContentBlock[] {
  const { text, attachments } = expandPastedText(expandSkillPaths(draft.text), draft.attachments);
  const block = (item: AttachmentInput): ContentBlock =>
    item.reply
      ? { type: 'reply', reference: item.reply }
      : {
          type: item.kind,
          filename: item.name,
          mime_type: item.mime,
          byte_count: item.size ?? item.bytes.byteLength,
          ...(item.stored?.owner === owner ? { blob_id: `${owner}/${item.stored.id}` } : {}),
          ...(item.kind === 'image' && item.previewBlob ? { localPreview: item.previewBlob } : {}),
        };
  return [
    ...splitAttachmentText(text, attachments).map((part): ContentBlock =>
      part.type === 'text' ? { type: 'text', text: part.text } : block(part.attachment),
    ),
    ...attachments.filter((item) => !item.placeholder).map(block),
  ];
}

export function createPendingMessages({
  send = messageSend,
  upload = uploadAttachments,
  scope = getConnectionScope,
  accepted,
  settled,
  rejected,
}: {
  send?: typeof messageSend;
  upload?: typeof uploadAttachments;
  scope?: typeof getConnectionScope;
  accepted: (owner: string, receipt: Awaited<ReturnType<typeof messageSend>>) => void;
  settled?: (owner: string) => void;
  rejected?: (owner: string, error: ApiError) => void;
}) {
  const messages = shallowRef<PendingMessage[]>([]);
  const jobs = new Map<string, Job>();
  const draining = new Set<string>();
  const awaitingEcho = new Map<string, ReturnType<typeof setTimeout>>();

  function update(id: string, change: Partial<PendingMessage>) {
    messages.value = messages.value.map((item) => (item.id === id ? { ...item, ...change } : item));
  }
  function notify(id: string, outcome: FirstAttempt) {
    const job = jobs.get(id);
    const callback = job?.notify;
    if (job) delete job.notify;
    callback?.(outcome);
  }
  function release(id: string, status: 'accepted' | 'forgotten' = 'accepted') {
    const item = messages.value.find((value) => value.id === id);
    if (!item) return;
    clearTimeout(awaitingEcho.get(id));
    awaitingEcho.delete(id);
    releaseMessageDraft(item.draft);
    messages.value = messages.value.filter((value) => value.id !== id);
    notify(id, { status });
    jobs.delete(id);
  }
  function expirePreview(id: string) {
    awaitingEcho.set(
      id,
      setTimeout(() => release(id), 15_000),
    );
  }

  async function submit(item: PendingMessage, job: Job) {
    const options = { signal: job.controller.signal };
    if (scope() !== job.scope) throw new DOMException('Connection changed', 'AbortError');
    options.signal.throwIfAborted();
    if (!job.body) {
      update(item.id, { state: job.attachments.length ? 'uploading' : 'sending' });
      const blocks = job.attachments.length ? (await upload(item.owner, job.attachments, options)).blocks : [];
      options.signal.throwIfAborted();
      if (scope() !== job.scope) throw new DOMException('Connection changed', 'AbortError');
      job.body = {
        content: job.text,
        blocks,
        ...(job.references?.length ? { references: job.references } : {}),
        ...(job.mode === 'queue' ? { mode: job.mode } : {}),
        request_id: item.id,
        metadata: job.metadata,
      };
    }
    update(item.id, { state: 'sending' });
    return send(item.owner, job.body, options);
  }

  async function drain(owner: string) {
    if (draining.has(owner)) return;
    draining.add(owner);
    try {
      while (true) {
        // A failed head still owns its place. Only retry, explicit removal, or a server echo
        // may unblock later submissions, even if a new enqueue calls drain again.
        const item = messages.value.find((value) => value.owner === owner && value.state !== 'acked');
        if (item?.state !== 'waiting') return;
        const job = jobs.get(item.id)!;
        let receipt: Awaited<ReturnType<typeof send>>;
        try {
          receipt = await submit(item, job);
        } catch (error) {
          if (!jobs.has(item.id)) continue;
          const refusal =
            error instanceof ApiError && error.status >= 400 && error.status < 500 && error.status !== 408;
          const submitted = !!job.body;
          const refusedReplay = error instanceof ApiError && outcomeUnknown(error.code);
          const uncertain = Boolean(item.uncertain || (submitted && (!refusal || refusedReplay)));
          if (refusal && !uncertain) job.body = undefined;
          // Nothing was delivered. An awaiting composer still owns the editable original;
          // don't make a second recoverable copy or let a toast own it.
          if (job.notify && !uncertain) {
            notify(item.id, { status: 'refused', error });
            release(item.id);
          } else {
            notify(item.id, { status: 'uncertain' });
            const retryable = !refusedReplay && scope() === job.scope && (!uncertain || !!job.body?.request_id);
            update(item.id, { state: 'failed', error, uncertain, retryable });
          }
          // Only a definite rejection of the input POST, not an upload failure or a lost receipt.
          if (submitted && refusal && !uncertain) rejected?.(owner, error);
          settled?.(owner);
          continue;
        }
        if (!jobs.has(item.id)) continue;
        notify(item.id, { status: 'accepted' });
        update(item.id, { state: 'acked', entry: receipt.entry, uncertain: false });
        expirePreview(item.id);
        accepted(owner, receipt);
      }
    } finally {
      draining.delete(owner);
    }
  }
  function enqueue(
    owner: string,
    submission: Submission,
    draft: MessageDraft,
    queued: boolean,
    notify?: Job['notify'],
  ) {
    const id = requestId();
    const retained = captureMessageDraft(draft);
    const controller = new AbortController();
    jobs.set(id, { ...submission, scope: scope(), controller, notify });
    messages.value = [
      ...messages.value,
      { id, owner, queued, ...(submission.mode ? { mode: submission.mode } : {}), draft: retained, state: 'waiting' },
    ];
    void drain(owner);
    return id;
  }
  function acceptInitial(owner: string, draft: MessageDraft, entry: number) {
    const id = owner;
    release(id); // Replace an earlier initial preview and its expiry timer together.
    messages.value = [
      ...messages.value,
      { id, owner, queued: false, draft: captureMessageDraft(draft), state: 'acked', entry },
    ];
    expirePreview(id);
  }
  function retry(id: string, queued: boolean): boolean {
    const item = messages.value.find((value) => value.id === id);
    const job = jobs.get(id);
    if (!item?.retryable || item.state !== 'failed' || !job || job.scope !== scope()) return false;
    job.controller = new AbortController();
    update(id, { state: 'waiting', queued: item.mode === 'queue' || queued, error: undefined, retryable: false });
    void drain(item.owner);
    return true;
  }
  function discard(id: string): MessageDraft | undefined {
    const item = messages.value.find((value) => value.id === id);
    if (item?.state !== 'failed') return;
    release(id);
    void drain(item.owner);
    // The editor creates its own preview URLs from these bytes/Blobs. Do not hand over
    // released object URLs (or allocate replacements when the caller only wants to remove).
    return { ...item.draft, attachments: item.draft.attachments.map((a) => ({ ...a, localUrl: '' })) };
  }
  function reconcile(owner: string, entries: ReadonlySet<string>, requests: ReadonlySet<string>) {
    for (const item of messages.value) {
      if (item.owner !== owner) continue;
      if (item.entry !== undefined && entries.has(String(item.entry))) release(item.id);
      else if (requests.has(item.id)) {
        jobs.get(item.id)?.controller.abort();
        release(item.id);
        void drain(owner);
      }
    }
  }
  function forget(owner: string) {
    for (const item of messages.value) {
      if (item.owner !== owner) continue;
      jobs.get(item.id)?.controller.abort();
      release(item.id, 'forgotten');
    }
  }
  return { messages, enqueue, acceptInitial, retry, discard, reconcile, forget };
}
