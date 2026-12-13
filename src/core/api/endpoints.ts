export {
  sessionTasks,
  taskOutput,
  terminateTask,
  startBackgroundTask,
  writeTaskInput,
  removeTask,
  type BackgroundTask,
  type TaskProcess,
  type TaskOutput,
} from './tasks.ts';
import { mediaNegotiated, pairedSignal, rememberAutomaticMedia } from './pairing.ts';
import { createAbortScope } from '../util/abortScope.ts';
// One function per server endpoint, grouped by what they act on. Most are thin; the few that
// combine requests say so. The shapes they take and return are in types.ts.
import { get, post, patch, put, del, api, absUrl, apiFetch, isApiUrl, isApiError } from './client.ts';
import type { ModelInfo, ProviderInfo } from '../provider-catalog.ts';
import { sessionView, entryView, type SessionView, type EntryView, type UnseenCompletion } from './projections.ts';
import { completeHistoryContext } from './historyContext.ts';
import type { ShellSettings, ToolSwitches } from '../sessionExecutionTypes.ts';
import { cfg } from '../config.ts';
import { SESSION_PROVIDER_UNAVAILABLE, WebError } from '../errors.ts';
import type { SeriesQuery, DailyQuery, UsageSeriesResponse, UsageDailyResponse } from '../usage/types.ts';
import { mapConcurrent } from '../util/mapConcurrent.ts';
import type { ConfigCatalog } from '../provider-presets.ts';
import { validReference, type ReplyReference } from '../replyReferences.ts';
import type {
  BatchFailure,
  BlobMetadata,
  LinkedBlob,
  ConfigSnapshot,
  CreateSessionBody,
  DefaultModel,
  DirectoryListing,
  EffectiveConfig,
  EndpointOptions,
  HistoryQuery,
  McpServerStatus,
  McpTool,
  MessageBlock,
  ModelChange,
  PruneResult,
  ArchiveRecord,
  ArchiveRestoreInput,
  ArchiveRestoreOperation,
  ArchiveRestorePreview,
  ExportTicket,
  QuestionAnswer,
  QueuedAttachment,
  QueuedDelivery,
  InputMode,
  SearchHit,
  SearchPreset,
  SkillContent,
  SkillsSnapshot,
  Conversation,
  ConversationsPage,
  FolderView,
  SearchProviderStatus,
  SessionBytes,
  SessionStorage,
  SessionDeletePreview,
  SessionsListParams,
  SessionsPage,
  ShellCatalog,
  StorageDetail,
  StorageSnapshot,
  UploadedBlob,
  UsageSnapshot,
} from './types.ts';
import { requireAvailableModel } from './providers.ts';
export {
  providerConfigs,
  providerModels,
  providerDraftModels,
  providerCatalogPages,
  providerDraftCatalogPages,
  requireAvailableModel,
  providerAccount,
  browserLoginStart,
  browserLoginStatus,
  browserLoginComplete,
  copilotLoginStart,
  copilotLoginStatus,
  type BrowserLoginKind,
} from './providers.ts';
export type * from './types.ts';

const path = (id: string) => `/sessions/${encodeURIComponent(id)}`;
// A change that must apply to the revision the caller read carries it as If-Match.
const revisionOptions = (revision: number | null | undefined, opts?: EndpointOptions) => ({
  ...opts,
  headers: { ...opts?.headers, ...(revision != null ? { 'if-match': String(revision) } : {}) },
});

// Older contract-5 servers reject unrecognized attachment fields. Check the
// active server, not a cached model catalog, before opting into best effort.
export async function supportsAutomaticMedia(): Promise<boolean> {
  if (mediaNegotiated()) return true;
  const signal = pairedSignal();
  const supported = (await get('/version')).auto_perceive === true;
  if (supported && signal) rememberAutomaticMedia(signal);
  return supported;
}

// Sessions.
export const sessionGet = async (id: string, opts?: EndpointOptions) => sessionView(await get(path(id), opts));
function inScope(parent: string | null, params: SessionsListParams) {
  return params.parent ? parent === params.parent : params.scope === 'all' || !parent;
}
export async function sessionsList(params: SessionsListParams = {}, opts?: EndpointOptions): Promise<SessionsPage> {
  const page = await get('/sessions', {
    query: {
      scope: params.scope,
      parent: params.parent,
      start: params.cursor ?? 0,
      flat: params.flat,
      limit: params.limit,
      order: params.order,
      query: params.query,
      tag: params.tag,
    },
    ...opts,
  });
  const items = page.items
    .map(sessionView)
    .filter((row: ReturnType<typeof sessionView>) => inScope(row.parent_id, params));
  return { items, next_cursor: page.next, has_more: page.next != null };
}
export const sessionChildren = (
  parent: string,
  { start, limit }: { start?: SessionsListParams['cursor']; limit?: number } = {},
  opts?: EndpointOptions,
) => sessionsList({ parent, cursor: start, limit, order: 'desc' }, opts);
export const sessionSetParent = async (id: string, parent: string | null) =>
  sessionView(await post(path(id) + '/parent', { parent }));
// Combines requests: the defaults and the provider decide the new session's configuration.
export async function prepareSessionCreate(body: CreateSessionBody) {
  const [{ defaults, session_config }, providers] = await Promise.all([get('/defaults'), get('/providers')]);
  const provider = providers.items.find((p: { id: string }) => p.id === body.provider);
  if (body.provider && (!provider || provider.enabled === false))
    throw new WebError(SESSION_PROVIDER_UNAVAILABLE, 'The selected provider is unavailable.');
  const model = await requireAvailableModel(provider, body.model);
  const effort = body.reasoning_effort ?? model.default_reasoning_effort ?? session_config.reasoning?.effort;
  const instructions = body.custom_instructions ?? defaults.instructions ?? '';
  const config = {
    ...session_config,
    tools: [], // The server installs tools from the native ToolChanges below.
    ...(body.run ? { run: { ...session_config.run, ...body.run } } : {}),
    ...(body.compaction !== undefined ? { compaction: body.compaction } : {}),
    model: body.model,
    max_output_tokens: model.max_output_tokens ?? provider?.max_output_tokens ?? session_config.max_output_tokens,
    reasoning: effort ? { ...session_config.reasoning, effort } : session_config.reasoning,
  };
  return {
    provider: body.provider,
    name: body.name ?? '',
    cwd: body.cwd ?? defaults.cwd,
    first_input: body.first_input,
    tools: { ...defaults.tools, ...body.tools },
    config,
    folder: body.folder ?? null,
    custom_instructions: instructions,
  };
}
export async function submitSessionCreate(body: Awaited<ReturnType<typeof prepareSessionCreate>>) {
  const value = await post('/sessions', body);
  return { ...sessionView(value), first_input_entry: value.first_input_entry as number | undefined };
}
export async function sessionCreate(body: CreateSessionBody) {
  return submitSessionCreate(await prepareSessionCreate(body));
}
export const sessionRename = async (id: string, name: string, revision?: number) =>
  sessionView(await patch(path(id), { name }, revisionOptions(revision)));
export const sessionGenerateName = (
  id: string,
  input: { mode: 'context' } | { mode: 'first_message'; entry: number },
): Promise<{ name: string; revision: number }> => post(`${path(id)}/generate-name`, input);
export const sessionUpdateInstructions = async (id: string, custom_instructions: string, revision: number) =>
  sessionView(await patch(path(id), { custom_instructions }, revisionOptions(revision)));
export const sessionUpdateMeta = async (
  id: string,
  metadata: unknown,
  revision?: number | null,
  opts?: EndpointOptions,
) => sessionView(await patch(path(id), { metadata }, revisionOptions(revision, opts)));
const packageTimeout = 10 * 60_000;
export const sessionArchive = (id: string, opts?: EndpointOptions): Promise<ArchiveRecord> =>
  post(path(id) + '/archive', undefined, { timeoutMs: packageTimeout, ...opts });
export const sessionExport = (id: string, opts?: EndpointOptions): Promise<ExportTicket> =>
  post(path(id) + '/export', undefined, { timeoutMs: packageTimeout, ...opts });
export const archivesList = (
  query: { q?: string; cursor?: string; order?: 'time' | 'size'; limit?: number },
  opts?: EndpointOptions,
): Promise<{ items: ArchiveRecord[]; next: string | null; total?: number }> => get('/archives', { query, ...opts });
export const archiveDelete = (id: string) => del('/archives/' + encodeURIComponent(id));
export const archiveDownloadGrant = (id: string): Promise<{ download_url: string }> =>
  post('/archives/' + encodeURIComponent(id) + '/download-grant');
export const archiveRestorePreview = (id: string, opts?: EndpointOptions): Promise<ArchiveRestorePreview> =>
  get('/archives/' + encodeURIComponent(id) + '/restore-preview', { timeoutMs: packageTimeout, ...opts });
export const archiveRestore = (id: string, body: ArchiveRestoreInput): Promise<ArchiveRestoreOperation> =>
  post('/archives/' + encodeURIComponent(id) + '/restore', body, { timeoutMs: packageTimeout });
export const archiveRestoreStatus = (requestId: string, opts?: EndpointOptions): Promise<ArchiveRestoreOperation> =>
  get('/archive-restores/' + encodeURIComponent(requestId), opts);
export const sessionDelete = (id: string, opts?: EndpointOptions, force = false) =>
  del(path(id), force ? { ...opts, query: { ...opts?.query, force: true } } : opts);
export const sessionDeletePreview = (id: string, signal?: AbortSignal): Promise<SessionDeletePreview> =>
  get(path(id) + '/delete-preview', { signal });
export const sessionDeleteSubtree = (preview: Pick<SessionDeletePreview, 'root_id' | 'revision'>) =>
  del(path(preview.root_id), { query: { recursive: true, revision: preview.revision }, timeoutMs: packageTimeout });
export const MAX_BATCH_IDS = 500;
export interface SessionsBatchDeleteResult {
  succeeded: string[];
  failed: BatchFailure[];
}
export const sessionsBatchDelete = (
  ids: string[],
  opts?: EndpointOptions,
  force = false,
): Promise<SessionsBatchDeleteResult> => post('/sessions/batch-delete', force ? { ids, force } : { ids }, opts);
/** What a user browses: one folder's listing (the root without `folder`), or, with words or a
 *  tag to look for or `flat`, every session that matches, wherever it is. */
export async function conversationsList(
  params: SessionsListParams & { folder?: string | null; flat?: boolean } = {},
  opts?: EndpointOptions,
): Promise<ConversationsPage> {
  const page = await get('/conversations', {
    query: {
      scope: params.scope,
      parent: params.parent,
      start: params.cursor ?? 0,
      limit: params.limit,
      order: params.order,
      query: params.query,
      tag: params.tag,
      folder: params.folder ?? undefined,
      flat: params.flat || undefined,
    },
    ...opts,
  });
  const browsingFolder = !params.flat && !params.query && !params.tag && !params.parent;
  const items: Conversation[] = page.items.flatMap((item: any): Conversation[] => {
    if (item.kind === 'folder') return browsingFolder ? [{ kind: 'folder', ...item.folder }] : [];
    const row = sessionView(item);
    if (!inScope(row.parent_id, params) || (browsingFolder && row.parent_id)) return [];
    // Folder placement is independent of the hierarchy in the wire format. A child
    // can be found globally, but it has no independent folder or pin.
    return [
      {
        kind: 'session',
        ...row,
        parent: row.parent_id ? null : (item.parent ?? null),
        pinned: !row.parent_id && Boolean(item.pinned),
      },
    ];
  });
  return { items, next_cursor: page.next, has_more: page.next != null };
}

// Folders, and where the list's entries are: sessions and folders move and pin alike.
export const foldersList = (opts?: EndpointOptions): Promise<FolderView[]> => get('/folders', opts);
export const folderCreate = (name: string, parent: string | null): Promise<FolderView> =>
  post('/folders', { name, parent });
export const folderRename = (id: string, name: string): Promise<FolderView> =>
  patch(`/folders/${encodeURIComponent(id)}`, { name });
/** Deletes a folder; what it held goes to the folder it was in. */
const folderPath = (id: string) => '/folders/' + encodeURIComponent(id);
export interface FolderPreview {
  subfolders: number;
  sessions: number;
  revision: string;
}
export const folderPreview = (id: string, opts?: EndpointOptions): Promise<FolderPreview> =>
  get(folderPath(id) + '/preview', opts);
export interface FolderRelease {
  subfolders: number;
  session_ids: string[];
  archive: ArchiveRecord | null;
}
export function releaseFolder(id: string, revision: string, archive: boolean): Promise<FolderRelease> {
  const query = '?revision=' + encodeURIComponent(revision);
  return archive
    ? post(folderPath(id) + '/archive' + query, undefined, { timeoutMs: packageTimeout })
    : del(folderPath(id) + query, { timeoutMs: packageTimeout });
}

export const entriesMove = (ids: string[], folder: string | null) => post('/conversations/move', { ids, folder });
export const entriesPin = (ids: string[], pinned: boolean) => post('/conversations/pin', { ids, pinned });
// Combines requests: the target provider's settings decide the effort and output limit.
export async function sessionUpdateModel(
  id: string,
  body: ModelChange,
  revision?: number | null,
  options?: EndpointOptions & { snapshot?: SessionView; choice?: { provider: ProviderInfo; model: ModelInfo } },
) {
  const { snapshot, choice, ...opts } = options ?? {};
  // Only reuse the config belonging to the exact session revision being PATCHed.
  const current = snapshot?.id === id && snapshot.revision === revision ? snapshot : await sessionGet(id, opts);
  const providerId = body.provider ?? current.provider;
  const modelId = body.model ?? current.model;
  if (modelId === current.model && providerId === current.provider && body.reasoning_effort) {
    // An effort change must not reset the current model's output limit or wait for its catalog.
    const config = { ...current.config, reasoning: { ...current.config.reasoning, effort: body.reasoning_effort } };
    return sessionView(await patch(path(id), { provider: providerId, config }, revisionOptions(revision, opts)));
  }
  const hit = choice?.provider.id === providerId && choice.model.id === modelId ? choice : undefined;
  const provider =
    hit?.provider ?? (await get('/providers', opts)).items.find((p: { id: string }) => p.id === providerId);
  const changed = modelId !== current.model || providerId !== current.provider;
  const model = hit?.model ?? (changed ? await requireAvailableModel(provider, modelId) : provider?.models?.[modelId]);
  // A target with no known levels resolves to `max`, the same default the reasoning picker
  // shows for it (see reasoningLabels); known levels keep the model's own default (null).
  const knownLevels = Object.keys(model?.reasoning_efforts ?? provider?.reasoning_efforts ?? {}).filter(
    (level) => level !== 'none' && level !== 'auto',
  );
  const effort =
    body.reasoning_effort ??
    model?.default_reasoning_effort ??
    (model?.supports_reasoning === false || knownLevels.length ? null : 'max');
  const config = {
    ...current.config,
    model: modelId,
    max_output_tokens: model?.max_output_tokens ?? provider?.max_output_tokens ?? null,
    reasoning: effort ? { ...current.config.reasoning, effort } : null,
  };
  return sessionView(await patch(path(id), { provider: providerId, config }, revisionOptions(revision, opts)));
}
// Replaces the whole session config; the server refuses non-model changes while it runs.
export const sessionUpdateConfig = async (
  id: string,
  config: unknown,
  revision?: number | null,
  opts?: EndpointOptions,
) => sessionView(await patch(path(id), { config }, revisionOptions(revision, opts)));
// Turns the session's optional tools on or off; the server refuses while it runs.
export const sessionSetTools = async (id: string, changes: Partial<ToolSwitches>) =>
  sessionView(await put(`${path(id)}/tools`, changes));
// `{program, args}` for the session's own shell, or null to follow the configured one.
export const sessionSetWorkingDirectory = async (id: string, cwd: string) =>
  sessionView(await put(`${path(id)}/cwd`, { cwd }));
export const sessionSetShell = async (id: string, settings: ShellSettings | null) =>
  sessionView(await put(`${path(id)}/shell`, settings));
export const completionSeen = (id: string, completion: UnseenCompletion) =>
  post(`${path(id)}/completion-seen`, completion);
export const sessionRun = (id: string) => post(`${path(id)}/run`);
export const sessionInterrupt = (id: string) => post(`${path(id)}/interrupt`);
export const sessionCompact = (id: string) => post(`${path(id)}/compact`);
export const sessionClearContext = (id: string) => post(`${path(id)}/context/clear`);
// Combines requests: the session's model is read off its provider.
export async function sessionCapabilities(
  id: string,
  opts?: EndpointOptions,
  snapshot?: SessionView,
): Promise<{ input_modalities: string[] | null }> {
  const session = snapshot?.id === id ? snapshot : await sessionGet(id, opts);
  const provider = await get(`/providers/${encodeURIComponent(session.provider)}`, opts);
  return { input_modalities: provider.models?.[session.model]?.input_modalities ?? null };
}

// History.
export async function historyPage(
  id: string,
  params: HistoryQuery,
  opts?: EndpointOptions,
): Promise<{ items: EntryView[]; has_more: boolean; next_cursor: any }> {
  const read = async (query: HistoryQuery) => {
    const page = await get(`${path(id)}/history`, { query: { ...query, include_outcomes: true }, ...opts });
    return {
      items: page.items.map((item: unknown) => entryView(item, id)) as EntryView[],
      has_more: page.next != null,
      next_cursor: page.next,
    };
  };
  const order = params.order ?? 'desc';
  const page = await read(params);
  const complete = await completeHistoryContext(
    page,
    order,
    (edge) =>
      read({ order, limit: cfg.history.contextPageSize, ...(order === 'desc' ? { before: edge } : { after: edge }) }),
    opts?.signal,
  );
  return {
    ...complete,
    next_cursor: complete.has_more ? { ...page.next_cursor, after_sequence: complete.items.at(-1)?.seq } : null,
  };
}

// Release foreground shell waits when the user sends input; the server queues the message first.
export const sessionBackgroundShell = (id: string) => post(`${path(id)}/tasks/background-shell`, {});
// Input and the queue.
// Queues the input; `entry` is its position in the session's message list.
/** An input's attachments as the server takes them. */
const inputAttachments = (blocks: readonly MessageBlock[] = []) =>
  blocks.map((b) => ({
    id: b.blob_id,
    kind: b.type,
    ...(b.auto_perceive ? { auto_perceive: true } : {}),
    ...(b.perceive ? { perceive: true } : {}),
    name: b.filename ?? null,
    ...(b.byte_count != null ? { byte_count: b.byte_count } : {}),
    ...(b.placeholder ? { placeholder: b.placeholder } : {}),
  }));
export const messageSend = async (
  id: string,
  body: {
    content?: string;
    blocks?: readonly MessageBlock[];
    references?: readonly ReplyReference[];
    metadata?: unknown;
    request_id: string;
    mode?: InputMode;
  },
  opts?: EndpointOptions,
): Promise<{ id: string; entry: number; first_user_message?: boolean; request_id: string }> => {
  const result = await post(
    `${path(id)}/input`,
    {
      text: body.content ?? '',
      ...(body.mode === 'queue' ? { mode: body.mode } : {}),
      attachments: inputAttachments(body.blocks),
      ...(body.references?.length ? { references: body.references } : {}),
      request_id: body.request_id,
      ...(body.metadata ? { metadata: body.metadata } : {}),
    },
    opts,
  );
  if (result.request_id !== body.request_id) throw new Error('Input receipt did not match the submitted message');
  return {
    id: String(result.entry),
    entry: result.entry,
    first_user_message: result.first_user_message === true,
    request_id: body.request_id,
  };
};
// Combines requests: the queue holds entry positions, and each input is read from its entry.
export async function deliveriesList(
  id: string,
  params?: { limit?: number },
  opts?: EndpointOptions,
): Promise<{ items: QueuedDelivery[]; has_more: boolean }> {
  const snap = await sessionGet(id, opts);
  const page = await get(`${path(id)}/queue`, {
    query: { start: snap.status.queue_head, limit: params?.limit ?? 50 },
    ...opts,
  });
  const ranges: { start: number; limit: number }[] = [];
  for (const entry of [...new Set<number>(page.items)].sort((a, b) => a - b)) {
    const previous = ranges.at(-1);
    if (previous && previous.start + previous.limit === entry && previous.limit < 50) previous.limit++;
    else ranges.push({ start: entry, limit: 1 });
  }
  const pages = await mapConcurrent(ranges, 4, async (range) => ({
    start: range.start,
    page: await get(`${path(id)}/entries`, { ...opts, query: range }),
  }));
  const messages = new Map<number, { user: unknown; mode: unknown }>(
    pages.flatMap(({ start, page }) =>
      page.items.map(
        (item: { message: { User?: unknown }; input_mode?: unknown }, index: number) =>
          [start + index, { user: item.message.User, mode: item.input_mode }] as const,
      ),
    ),
  );
  const items: (QueuedDelivery | null)[] = page.items.map((entry: number): QueuedDelivery | null => {
    const projection = messages.get(entry);
    const message = projection?.user as
      | {
          metadata?: {
            input_request_id?: string;
            source?: string;
            input_text?: string;
            attachments?: any[];
            references?: unknown[];
          };
          content: { Text?: { text: string } }[];
        }
      | undefined;
    if (!message || message.metadata?.source) return null;
    const text =
      message.metadata?.input_text ??
      message.content
        .filter((b: any) => b.Text)
        .map((b: any) => b.Text.text)
        .join('\n');
    const attachments: QueuedAttachment[] = [
      ...(message.metadata?.attachments ?? []).map((a: any) => ({
        kind: a.kind,
        perceive: a.perceive,
        blob_id: `${id}/${a.id}`,
        filename: a.name,
        byte_count: a.byte_count,
        placeholder: a.placeholder,
      })),
      ...(Array.isArray(message.metadata?.references) ? message.metadata.references : [])
        .filter(validReference)
        .map((reference: ReplyReference): QueuedAttachment => ({
          kind: reference.imageId ? 'image' : 'file',
          blob_id: reference.imageId ? `${id}/${reference.imageId}` : '',
          filename: reference.label,
          placeholder: `<reply-${reference.id}>`,
          reply: reference,
        })),
    ];
    const request = message.metadata?.input_request_id;
    return {
      id: String(entry),
      state: 'queued',
      mode: projection?.mode === 'queue' ? 'queue' : 'steer',
      text,
      attachments,
      ...(typeof request === 'string' ? { client_request_id: request } : {}),
    };
  });
  return { items: items.filter((item) => item !== null), has_more: page.next != null };
}
export const moveQueuedInput = (id: string, entry: string, before: string | number | null) =>
  patch(`${path(id)}/queue/${entry}`, { before: before == null ? null : Number(before) });
export const cancelQueuedInput = (id: string, entry: string) => del(`${path(id)}/queue/${entry}`);
// Answers an `ask_user` form, or skips it. `delivered` says whether the waiting call took it
// (`now`) or, after a timeout, it went to the session as a message (`later`).
export const answerQuestion = (
  id: string,
  body: { call_id: string; answers?: QuestionAnswer[]; skip?: boolean },
): Promise<{ delivered: 'now' | 'later' | 'dropped' }> => post(`${path(id)}/answer`, body);

// Blobs: a session's uploads, named `<session>/<sha256>` outside the session.
// A blob is named `<session id>/<hash>`.
const blobPath = (reference: string) => {
  const [owner, hash] = reference.split('/') as [string, string];
  return `${path(owner)}/blobs/${hash}`;
};
export const uploadSessionBlob = async (
  sid: string,
  bytes: ArrayBuffer | Uint8Array | Blob,
  opts?: EndpointOptions,
): Promise<UploadedBlob> => {
  const blob = await api('POST', `${path(sid)}/blobs`, {
    body: bytes,
    raw: true,
    headers: { 'content-type': 'application/octet-stream' },
    timeoutMs: 10 * 60 * 1000,
    ...opts,
  });
  return { ...blob, sha256: blob.id };
};
export const uploadDraftBlob = async (
  requestId: string,
  bytes: ArrayBuffer | Uint8Array | Blob,
  opts?: EndpointOptions,
): Promise<UploadedBlob> => {
  const blob = await api('POST', `/session-drafts/${encodeURIComponent(requestId)}/blobs`, {
    body: bytes,
    raw: true,
    headers: { 'content-type': 'application/octet-stream' },
    timeoutMs: 10 * 60 * 1000,
    ...opts,
  });
  return { ...blob, sha256: blob.id };
};
export const linkSessionFile = (
  session: string,
  localPath: string,
  temporary = false,
  opts?: EndpointOptions,
): Promise<LinkedBlob> => post(`${path(session)}/blobs/link`, { path: localPath, temporary }, opts);
export const linkLibraryPath = (
  session: string,
  localPath: string,
  parent: string | null,
  opts?: EndpointOptions,
): Promise<import('./types.ts').LinkedLibraryItem> =>
  post(`${path(session)}/library/link`, { path: localPath, parent }, opts);
export const blobMetadata = (reference: string, opts?: EndpointOptions): Promise<BlobMetadata> =>
  get(`${blobPath(reference)}/meta`, opts);
export const sessionBlobs = (
  session: string,
  start = 0,
  opts?: EndpointOptions,
): Promise<import('./types.ts').BlobPage> =>
  get(`${path(session)}/blobs`, { ...opts, query: { start, limit: 80, ...opts?.query } });
export const updateBlobLibrary = (
  reference: string,
  changes: { visible?: boolean; pinned?: boolean; display_name?: string },
  opts?: EndpointOptions,
): Promise<{ visible: boolean; pinned: boolean; name?: string | null; display_name?: string | null }> =>
  patch(`${blobPath(reference)}/library`, changes, opts);
export const createLibraryFolder = (
  session: string,
  name: string,
  parent: string | null,
  opts?: EndpointOptions,
): Promise<import('./types.ts').LibraryFolder> => post(`${path(session)}/library/folders`, { name, parent }, opts);
export const renameLibraryFolder = (
  session: string,
  folder: string,
  name: string,
  opts?: EndpointOptions,
): Promise<import('./types.ts').LibraryFolder> =>
  patch(`${path(session)}/library/folders/${encodeURIComponent(folder)}`, { name }, opts);
export const deleteLibraryFolder = (session: string, folder: string, opts?: EndpointOptions) =>
  del(`${path(session)}/library/folders/${encodeURIComponent(folder)}`, opts);
export const moveLibraryItems = (session: string, ids: string[], folder: string | null, opts?: EndpointOptions) =>
  post(`${path(session)}/library/move`, { ids, folder }, opts);
export type LibraryBatchAction = 'delete' | 'hide' | 'show' | 'pin' | 'unpin';
export interface LibraryBatchSuccess {
  id: string;
  entry?: { visible: boolean; pinned: boolean; name?: string | null; display_name?: string | null } | null;
}
export interface LibraryBatchResult {
  succeeded: LibraryBatchSuccess[];
  failed: BatchFailure[];
}
export const batchLibraryItems = (
  session: string,
  ids: string[],
  action: LibraryBatchAction,
  opts?: EndpointOptions,
): Promise<LibraryBatchResult> => post(`${path(session)}/library/batch`, { ids, action }, opts);
const linkedFolderPath = (session: string, folder: string) =>
  `${path(session)}/library/folders/${encodeURIComponent(folder)}`;
export const linkedFolderChildren = (
  session: string,
  folder: string,
  relative: string,
  after?: string,
  opts?: EndpointOptions,
): Promise<{ items: import('./types.ts').LinkedFolderChild[]; next: string | null }> =>
  get(`${linkedFolderPath(session, folder)}/children`, { ...opts, query: { path: relative, after, limit: 80 } });
export const openLinkedFolderFile = (
  session: string,
  folder: string,
  relative: string,
  opts?: EndpointOptions,
): Promise<LinkedBlob> => post(`${linkedFolderPath(session, folder)}/open`, { path: relative }, opts);
export const renameLinkedFolderChild = (
  session: string,
  folder: string,
  relative: string,
  name: string,
  opts?: EndpointOptions,
) => patch(`${linkedFolderPath(session, folder)}/children`, { path: relative, name }, opts);
export const libraryBookmarks = (
  session: string,
  opts?: EndpointOptions,
): Promise<import('./types.ts').LibraryBookmark[]> => get(`${path(session)}/library/bookmarks`, opts);
export const addLibraryBookmark = (
  session: string,
  target: { seq: number; block?: number; start?: number; end?: number },
  opts?: EndpointOptions,
): Promise<import('./types.ts').LibraryBookmark> => post(`${path(session)}/library/bookmarks`, target, opts);
export const renameLibraryBookmark = (session: string, id: string, name: string, opts?: EndpointOptions) =>
  patch(`${path(session)}/library/bookmarks/${encodeURIComponent(id)}`, { name }, opts);
export const deleteLibraryBookmark = (session: string, id: string, opts?: EndpointOptions) =>
  del(`${path(session)}/library/bookmarks/${encodeURIComponent(id)}`, opts);
export const cleanupLibrary = (
  session: string,
  body: { missing_links: boolean; unused_hidden: boolean; dry_run: boolean; ids?: string[]; archive?: boolean },
  opts?: EndpointOptions,
): Promise<import('./types.ts').LibraryCleanup> =>
  post(`${path(session)}/library/cleanup`, body, { timeoutMs: body.archive ? packageTimeout : 120_000, ...opts });
export const blobUrl = (reference: string) => absUrl(blobPath(reference));
export const createWebsite = (
  session: string,
  website: { url: string; name?: string; parent: string | null },
  opts?: EndpointOptions,
) => post(`${path(session)}/websites`, website, opts);
export type WebsitePreviewKind = 'upstream' | 'static_dir' | 'static_blob';
export const openWebsite = (
  session: string,
  blob: string,
  clientScript: string,
  opts?: EndpointOptions,
): Promise<{ label: string; secret: string; kind?: WebsitePreviewKind }> =>
  post(`${blobPath(session + '/' + blob)}/website`, { client_script: clientScript }, opts);
export const closeWebsite = (session: string, blob: string, label: string) =>
  del(`${blobPath(session + '/' + blob)}/website/${encodeURIComponent(label)}`);
export const deleteBlob = (reference: string, opts?: EndpointOptions) => del(blobPath(reference), opts);

// Skills.
export const skillsList = (opts?: EndpointOptions, cwd?: string): Promise<SkillsSnapshot> =>
  get('/skills', cwd && cwd !== 'auto' ? { ...opts, query: { cwd } } : opts);
export const skillContent = (name: string, dir: string, opts?: EndpointOptions): Promise<SkillContent> =>
  get(`/skills/${encodeURIComponent(name)}?${new URLSearchParams({ dir })}`, opts);

// Configuration.
export const configEffective = (opts?: EndpointOptions): Promise<EffectiveConfig> => get('/defaults', opts);
export const configSnapshot = (opts?: EndpointOptions): Promise<ConfigSnapshot> => get('/config', opts);
export const configSave = (snapshot: ConfigSnapshot, opts?: EndpointOptions): Promise<ConfigSnapshot> =>
  put('/config', snapshot, opts);
export const providerPresets = (opts?: EndpointOptions): Promise<ConfigCatalog> => get('/provider-presets', opts);
export const proxyEnvironment = (
  opts?: EndpointOptions,
): Promise<{ variables: { name: string; value: string; redacted: boolean }[] }> => get('/proxy-environment', opts);
export const shellCatalog = (opts?: EndpointOptions): Promise<ShellCatalog> => get('/shells', opts);
export const directoriesList = (
  path: string,
  includeFiles = false,
  opts?: EndpointOptions,
): Promise<DirectoryListing> =>
  get('/directories', { ...opts, query: { path, ...(includeFiles ? { include_files: true } : {}) } });
// Combines requests: saves the default model into the configuration, reading it again when a
// concurrent save moved its revision.
export async function rememberDefaultModel(value: DefaultModel): Promise<void> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const snapshot = await configSnapshot();
    const defaults = snapshot.config.defaults;
    if (
      defaults.provider === value.provider &&
      defaults.model === value.model &&
      defaults.reasoning?.effort === value.reasoning_effort
    )
      return;
    defaults.provider = value.provider;
    defaults.model = value.model;
    defaults.reasoning = { ...defaults.reasoning, effort: value.reasoning_effort ?? null };
    try {
      await configSave(snapshot);
      return;
    } catch (error) {
      if (!isApiError(error, 'config.changed', 409) || attempt === 1) throw error;
    }
  }
}

// MCP servers.
export const mcpServers = (): Promise<McpServerStatus[]> => get('/mcp/servers');
// Starts the saved server on a connection of its own and lists its tools.
export const mcpCheck = (
  id: string,
): Promise<{ server: McpServerStatus['server']; tools: McpTool[]; stderr: string }> =>
  post(`/mcp/servers/${encodeURIComponent(id)}/check`, {}, { timeoutMs: 150_000 });

// Web search.
export const searchPresets = (opts?: EndpointOptions): Promise<{ presets: SearchPreset[] }> =>
  get('/search-presets', opts);
export interface FetchPreset {
  id: string;
  name: string;
  key: 'required' | 'optional' | 'none';
  base_url?: string;
  path?: string;
  account_preset?: string;
  brand?: string;
  region?: string;
  billing?: string;
  docs_url?: string;
  fixed_endpoint?: boolean;
}
export const fetchPresets = (opts?: EndpointOptions): Promise<{ presets: FetchPreset[] }> =>
  get('/fetch-presets', opts);
export const searchProviders = (): Promise<{ providers: SearchProviderStatus[]; available: boolean }> =>
  get('/search/providers');
// One test search on the saved provider.
export const searchCheck = (id: string): Promise<{ results: SearchHit[]; warnings: string[]; duration_ms: number }> =>
  post(`/search/providers/${encodeURIComponent(id)}/check`, {}, { timeoutMs: 90_000 });

// Usage and storage.
export const usageTotals = (opts?: EndpointOptions): Promise<UsageSnapshot> => get('/usage', opts);
export const sessionUsage = (id: string, options?: { signal?: AbortSignal }) => get(`${path(id)}/usage`, options);
export const usageSeries = (
  id: string | undefined,
  params: SeriesQuery,
  opts?: EndpointOptions,
): Promise<UsageSeriesResponse> => get(id ? `${path(id)}/usage/series` : '/usage/series', { query: params, ...opts });
export const usageDaily = (
  id: string | undefined,
  params: DailyQuery,
  opts?: EndpointOptions,
): Promise<UsageDailyResponse> => get(id ? `${path(id)}/usage/daily` : '/usage/daily', { query: params, ...opts });
export const storageStatus = (opts?: EndpointOptions): Promise<StorageSnapshot> => get('/storage', opts);
/** Each database by what it holds; it reads every page of both, so it is asked for when shown. */
export const storageDetail = (opts?: EndpointOptions): Promise<StorageDetail> => get('/storage/detail', opts);
export const sessionsStorage = (opts?: EndpointOptions): Promise<{ sessions: SessionStorage[]; bytes: SessionBytes }> =>
  get('/storage/sessions', opts);
// `sessions` absent prunes every session; `before` (Unix ms) keeps what was recorded since.
export const storagePrune = (
  body: { sessions?: string[]; before?: number | null; dry_run?: boolean; archive?: boolean },
  opts?: EndpointOptions,
): Promise<PruneResult> =>
  post('/storage/prune', body, { timeoutMs: body.archive ? packageTimeout : 120_000, ...opts });
/** Clears the usage records deleted sessions left, and shrinks the file they were in. */
export const storagePruneUsage = (
  opts?: EndpointOptions,
  archive = false,
): Promise<{
  archive?: ArchiveRecord | null;
  calls: number;
  stream_samples: number;
  database: { before: number; after: number };
}> =>
  post('/storage/prune-usage', archive ? { archive: true } : undefined, {
    timeoutMs: archive ? packageTimeout : 120_000,
    ...opts,
  });

export interface StoredGeneration {
  id: number;
  status: 'Active' | 'Standby' | 'Sealed';
  entries: unknown;
  config?: Record<string, unknown>;
  tool_count?: number;
  compaction_cursor: number;
  source: [number, number] | null;
}
export interface GenerationEntry {
  id: number;
  origin: string;
  recorded_at: number;
  model_call_id: number | null;
  message: Record<string, any>;
}
export interface GenerationEntryToolSummary {
  name: string;
  call_id?: string | null;
  exit_code?: number | null;
  state?: string | null;
  failed?: boolean;
  result_count?: number | null;
}
export interface GenerationEntrySummary {
  id: number;
  origin: string;
  recorded_at: number;
  model_call_id: number | null;
  role: string;
  fixed?: boolean;
  bytes: number;
  preview: string;
  tool?: GenerationEntryToolSummary | null;
}
export type GenerationStructureItem = GenerationEntry | GenerationEntrySummary;
export interface GenerationStructure {
  generation: StoredGeneration;
  count: number;
  start: number;
  next: number | null;
  positions: number[];
  items: GenerationStructureItem[];
}
export const sessionGenerations = (
  id: string,
  start: number,
  opts?: EndpointOptions,
  view?: 'full' | 'summary',
): Promise<{ items: StoredGeneration[]; next: number | null }> =>
  get(`${path(id)}/generations`, {
    ...opts,
    query: { start, limit: 100, view: view === 'summary' ? 'summary' : undefined },
  });
export const sessionGeneration = (
  id: string,
  generation: number | 'active',
  opts?: EndpointOptions,
): Promise<StoredGeneration> => get(`${path(id)}/generations/${generation}`, opts);
export const sessionGenerationStructure = (
  id: string,
  generation: number | 'active',
  query: {
    start: number;
    limit?: number;
    kind?: string;
    kinds?: string[];
    origin?: string;
    order?: 'asc' | 'desc';
    view?: 'full' | 'summary';
  },
  opts?: EndpointOptions,
): Promise<GenerationStructure> =>
  get(`${path(id)}/generations/${generation}/structure`, {
    ...opts,
    query: {
      start: query.start,
      limit: query.limit ?? 20,
      kind: query.kind,
      kinds: query.kinds?.length ? query.kinds.join(',') : undefined,
      origin: query.origin,
      order: query.order,
      view: query.view,
    },
  });
export const sessionEntry = (id: string, entryId: number, opts?: EndpointOptions): Promise<GenerationEntry> =>
  get(`${path(id)}/entries/${entryId}`, opts);

export const imagePresets = (): Promise<{
  presets: import('../imageGeneration.ts').ImagePreset[];
}> => get('/image-presets');

export const mediaPlayback = async (
  session: string,
  blob: string,
  opts?: EndpointOptions,
): Promise<{ path: string; expires_at: number }> => {
  return post(`${path(session)}/blobs/${encodeURIComponent(blob)}/playback`, {}, opts);
};

export interface PdfInfo {
  pages: number;
  version: string;
  bookmarks: { title: string; depth: number; page: number | null }[];
}
export const pdfInfo = (session: string, blob: string, signal: AbortSignal): Promise<PdfInfo> =>
  get(`/sessions/${encodeURIComponent(session)}/blobs/${encodeURIComponent(blob)}/pdf`, { signal, timeoutMs: 60_000 });

export async function pdfPage(session: string, blob: string, page: number, signal: AbortSignal): Promise<Blob> {
  const path = `${blobUrl(`${session}/${blob}`)}/pdf/page?page=${page}`;
  signal.throwIfAborted();
  const scope = createAbortScope([signal], 60_000);
  try {
    const response = await apiFetch(path, { signal: scope.signal });
    if (!response.ok) throw new Error(`PDF preview: HTTP ${response.status}`);
    const bytes = await response.blob();
    scope.signal.throwIfAborted();
    return bytes;
  } finally {
    scope.dispose();
  }
}

export function blobImageReference(src: string) {
  if (!src || !isApiUrl(src)) return;
  const path = new URL(src, globalThis.location?.href).pathname;
  const match = /\/sessions\/([^/]+)\/blobs\/([a-f0-9]{64})$/.exec(path);
  if (!match) return;
  try {
    return { owner: decodeURIComponent(match[1]!), id: match[2]! };
  } catch {
    return;
  }
}

export function imagePreviewUrl(src: string, width: 384 | 768 | 1536, original: boolean): string {
  if (original || !blobImageReference(src)) return src;
  const parsed = new URL(src, globalThis.location?.href);
  parsed.pathname += '/image';
  parsed.search = `?width=${width}`;
  return parsed.href;
}

export const replyLinks = (
  id: string,
  source: string,
  cursor?: unknown,
  opts?: EndpointOptions,
): Promise<{ items: import('../replyReferences.ts').ReplyLink[]; next: unknown }> =>
  post(`${path(id)}/history/replies`, { source, cursor }, opts);
export async function replyMessage(id: string, seq: number, opts?: EndpointOptions): Promise<EntryView | undefined> {
  const result = await get(`${path(id)}/history/${seq}`, opts);
  return result.map((item: unknown) => entryView(item, id)).find((item: EntryView) => item.seq === seq);
}

/** Public identifier aliases only; excludes bridge credentials and process secrets. */
export const sessionEnvironment = (id: string, opts?: EndpointOptions): Promise<Record<string, string>> =>
  get(`${path(id)}/environment`, opts);
