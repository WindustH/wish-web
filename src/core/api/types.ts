import type { SettingsConfig } from '../configTypes.ts';
import type { ReplyReference } from '../replyReferences.ts';
// The shapes the endpoints take and return. Session and entry views are in projections.ts.
import type { RequestOptions } from './client.ts';
import type { ChildCounts, SessionConfig, SessionView } from './projections.ts';
import type { ToolSwitches } from '../sessionExecutionTypes.ts';
export type { ShellSettings } from '../sessionExecutionTypes.ts';

// Request options callers pass through; a raw body is set by the endpoint itself.
export type EndpointOptions = Omit<RequestOptions, 'body' | 'raw'>;

// Sessions.
export interface BusyEntry {
  kind: 'run' | 'task' | 'terminal' | 'browser';
  id: string;
  label: string;
}
export interface MemberBusy extends BusyEntry {
  session_id: string;
  session_name: string;
}
export interface SessionDeletePreview {
  root_id: string;
  name: string;
  included_sessions: number;
  revision: string;
  busy: MemberBusy[];
  busy_omitted: number;
}
export interface BatchFailure {
  id: string;
  status: number;
  error: string;
  code: string;
  details: unknown;
}
export interface SessionsListParams {
  scope?: 'root' | 'all';
  parent?: string;
  flat?: boolean;
  cursor?: number | string | null;
  limit?: number;
  order?: string;
  query?: string;
  tag?: string;
}
/** A folder of the list: it holds sessions and folders, as a directory does. */
export interface FolderView {
  id: string;
  name: string;
  /** The folder it is in; null for the root. */
  parent: string | null;
  pinned: boolean;
  created_at: number;
  /** How many entries it holds directly; listings give it. */
  items?: number;
}
export interface SessionsPage {
  items: SessionView[];
  next_cursor: any;
  has_more: boolean;
}

/** Where an entry of the list is: its folder (null for the root), and whether it is pinned there. */
export interface Placement {
  parent: string | null;
  pinned: boolean;
}
export type Conversation = ({ kind: 'session' } & SessionView & Placement) | ({ kind: 'folder' } & FolderView);
export interface ConversationsPage {
  items: Conversation[];
  next_cursor: any;
  has_more: boolean;
}
export interface InitialInput {
  request_id: string;
  text: string;
  attachments: {
    kind: 'image' | 'file';
    perceive?: boolean;
    auto_perceive?: boolean;
    name?: string;
    placeholder?: string;
    id: string;
  }[];
}
export interface CreateSessionBody {
  first_input?: InitialInput;
  provider: string;
  model: string;
  name?: string;
  cwd?: string;
  reasoning_effort?: string;
  custom_instructions?: string;
  tools?: Partial<ToolSwitches>;
  run?: Partial<SessionConfig['run']>;
  compaction?: SessionConfig['compaction'];
  folder?: string | null;
}
export type StartOverrides = Pick<
  CreateSessionBody,
  'name' | 'cwd' | 'custom_instructions' | 'tools' | 'run' | 'compaction'
>;
export interface ModelChange {
  provider?: string;
  model?: string;
  reasoning_effort?: string;
}

// History.
export interface HistoryQuery {
  before?: number | null;
  after?: number | null;
  limit?: number;
  order?: 'asc' | 'desc';
}

// Input and the queue.
export type InputMode = 'steer' | 'queue';
export interface MessageBlock {
  auto_perceive?: boolean;
  perceive?: boolean;
  type: string;
  blob_id: string;
  filename?: string | null;
  byte_count?: number | null;
  placeholder?: string;
}
// An attachment reference carried by a queued delivery (blob ids are session-qualified).
export interface QueuedAttachment {
  perceive?: boolean;
  kind: string;
  mime_type?: string;
  blob_id: string;
  filename?: string | null;
  byte_count?: number;
  placeholder?: string;
  reply?: ReplyReference;
}
export interface QueuedDelivery {
  id: string;
  client_request_id?: string;
  state: 'queued';
  mode: InputMode;
  text: string;
  attachments: QueuedAttachment[];
}
/** One answer per question: what was chosen or written, or `skipped`. */
export type QuestionAnswer = { skipped: true } | { selected?: string[]; other?: string } | { text: string };

// Blobs.
export interface BlobInfo {
  id: string;
  mime_type: string;
  byte_count: number;
}
export interface BlobMetadata extends BlobInfo {
  elicit_id?: string;
  display_name?: string | null;
  folder?: string | null;
  version: string;
  visible?: boolean;
  pinned?: boolean;
  name?: string | null;
}
export interface LinkedBlob extends BlobInfo {
  path: string;
  linked: boolean;
}
export type LinkedLibraryItem = { kind: 'file'; blob: LinkedBlob } | { kind: 'folder'; folder: LibraryFolder };
export interface LibraryBlob extends BlobInfo {
  display_name?: string | null;
  folder?: string | null;
  visible?: boolean;
  pinned?: boolean;
  linked?: boolean;
  available?: boolean;
  name?: string | null;
  local_path?: string | null;
  modified_at: number;
}
export interface BlobPage {
  items: LibraryBlob[];
  next: number | null;
  total: number;
  folders: LibraryFolder[];
}
export interface LibraryCleanup {
  archive?: ArchiveRecord | null;
  unreadable_jobs?: number;
  stale_entries?: number;
  missing_links: number;
  unused_hidden: number;
  bytes: number;
  protected: number;
  ids: string[];
}
export interface LibraryFolder {
  id: string;
  name: string;
  parent: string | null;
  linked_path?: string | null;
}
export interface LinkedFolderChild {
  path: string;
  name: string;
  display_name?: string | null;
  directory: boolean;
  byte_count: number;
}
export interface LibraryBookmark {
  id: string;
  seq: number;
  block: number | null;
  start: number | null;
  end: number | null;
  name: string;
  text: string;
  created_at: number;
}
export interface UploadedBlob extends BlobInfo {
  sha256: string;
}

// Configuration.
export interface EffectiveConfig {
  defaults: {
    provider: string;
    model: string;
    reasoning?: { effort?: string };
    instructions: string;
    cwd: string;
    tools: ToolSwitches;
  };
  session_config?: SessionConfig;
}
export interface DefaultModel {
  provider: string;
  model: string;
  reasoning_effort?: string;
}
// The configuration file as the server shows it - secrets redacted - with the revision a save must name.
export interface ConfigSnapshot {
  revision: string;
  config: SettingsConfig;
}
// The shells the server can run commands in: its default and the ones installed.
export type ShellInfo = { name: string | null; program: string; args: string[] };
export type ShellCatalog = { default: ShellInfo; installed: ShellInfo[] };
// Browser OAuth status shared by ChatGPT and Google sign-in.
export interface BrowserLogin {
  status: 'pending' | 'complete' | 'failed' | 'expired' | string;
  authorization_url?: string;
  error?: string;
  error_code?: string | null;
  error_details?: unknown;
}
export interface CopilotLogin {
  status: 'idle' | 'pending' | 'complete' | 'failed' | 'expired' | string;
  error?: string | null;
  error_code?: string | null;
  error_details?: unknown;
}
export interface CopilotDeviceCode {
  verification_uri: string;
  user_code: string;
  expires_in: number;
}
// Just what requireAvailableModel reads from a provider's settings.
export interface ModelCatalogSource {
  id: string;
  model_list?: unknown;
  models?: Record<string, any> | null;
}
export interface DirectoryListing {
  path: string;
  parent: string | null;
  directories: string[];
  files?: string[];
}

// MCP servers.
/** One tool as an MCP server defines it. */
export interface McpTool {
  name: string;
  title?: string;
  description?: string;
  inputSchema?: unknown;
  annotations?: Record<string, unknown>;
}
/** A configured MCP server and what is known of it. `tools` is null until it has connected once. */
export interface McpServerStatus {
  id: string;
  instances: number;
  server: { name: string | null; version: string | null } | null;
  tools: McpTool[] | null;
  error: string | null;
  stderr: string | null;
  checked_at: number | null;
  error_code?: string | null;
  error_details?: unknown;
}

// Skills.
/** A skill as settings list it: where it was found, whether it is off, and whether sessions see it or another of its name
 *  keeps it out - one in an earlier directory (`shadowed`), or one beside it in the same directory (`conflict`). */
export interface SkillEntry {
  name: string;
  description: string;
  /** Its folders, and its own directory, under the directory it was found in: `tools/git`, `tools/git/rebase`. */
  category: string | null;
  path: string;
  dir: string;
  source: string;
  disabled: boolean;
  standing: 'used' | 'shadowed' | 'conflict';
}
export interface SkillsSnapshot {
  /** Wish's own directory. */
  dir: string;
  roots: { source: string; dir: string; exists: boolean }[];
  skills: SkillEntry[];
  problems: { path: string; message: string }[];
}
/** A skill's instructions and the files beside them, relative to its directory. */
export interface SkillContent {
  name: string;
  description: string;
  dir: string;
  body: string;
  files: string[];
  more_files: number;
}

// Web search.
/** A search service Wish knows. `borrows_from` lists the model presets a subscription's search comes with. */
export interface SearchPreset {
  id: string;
  name: string;
  brand?: string;
  protocol: string;
  borrows_from?: string[];
  key: 'borrowed' | 'required' | 'optional' | 'none';
  key_url?: string;
  docs_url?: string;
  base_url_required?: boolean;
  base_url_placeholder?: string;
  region?: 'global' | 'cn';
  billing?: string;
  fixed_endpoint?: boolean;
}
/** A configured search provider and whether it can search now. */
export interface ExtensionPoolAccount {
  account_id: string;
  name: string;
  cooldown_until: number | null;
  cooldowns: {
    scope: string;
    until_ms: number;
    reason: 'quota_exhausted' | 'rate_limited' | 'auth_failed' | 'renewal_failed';
  }[];
}
export interface ExtensionPoolStatus {
  id: string;
  credential_ids?: string[];
  accounts?: ExtensionPoolAccount[];
}
export interface SearchProviderStatus extends ExtensionPoolStatus {
  id: string;
  preset: string;
  name: string;
  protocol: string;
  base_url: string | null;
  auth_provider: string | null;
  enabled: boolean;
  ordered: boolean;
  available: boolean;
  problem: string | null;
  problem_code?: string | null;
  problem_details?: unknown;
}
export interface SearchHit {
  title: string;
  url: string;
  snippet?: string;
  site?: string;
  published?: string;
}

// Usage and storage.
export interface UsageTotals {
  usage_records: number;
  committed_responses: number;
  tokens: { input_tokens: number; output_tokens: number; total_tokens: number; reasoning_tokens: number };
  cache: { request_hit_ratio: number | null; read_input_tokens: number; write_input_tokens: number };
}
export interface AccountQuotaSeries {
  provider: string;
  account: string;
  account_name: string | null;
  kind: 'percent' | 'remaining' | 'balance';
  meter: string;
  unit: string;
  label: { protocol: string; name: string | null; unit: string; duration: number | null; period: string | null };
  count: number;
  points: [number, number][];
}
export interface UsageSnapshot {
  // Global only; older servers omit this field.
  account_quota?: AccountQuotaSeries[];
  statistics: {
    model_attempts: number;
    attempts_with_usage: number;
    attempts_without_usage: number;
    totals: UsageTotals;
    by_provider_model: { provider: string | null; model: string | null; totals: UsageTotals }[];
  };
}
export type RestorableArchiveKind = 'session_group' | 'session' | 'folder';
export type ArchiveKind = RestorableArchiveKind | 'history_prune' | 'library_cleanup' | 'usage_prune';
export interface ArchiveRecord {
  restore?: { can_preview: boolean; reason_code: string | null };
  included_sessions?: number;
  archive_id: string;
  folder_id?: string;
  kind: ArchiveKind;
  session_id: string | null;
  batch_id: string | null;
  name: string;
  archived_at: number;
  archive_bytes: number;
  original_bytes: number;
}
export interface ArchiveRestoreWarning {
  code: string;
  count: number;
}
export interface ArchiveRestoreResult {
  kind: RestorableArchiveKind;
  root: { kind: 'session' | 'folder'; id: string };
  session_count: number;
  folder_count: number;
  warnings: ArchiveRestoreWarning[];
}
export interface ArchiveRestorePreview extends ArchiveRestoreResult {
  archive_id: string;
  preview_token: string;
  requires_top_level_confirmation: boolean;
}
export interface ArchiveRestoreInput {
  request_id: string;
  preview_token: string;
  confirm_top_level: boolean;
}
export type ArchiveRestoreOperation = { request_id: string; archive_id: string } & (
  | { state: 'in_progress'; cleanup: null; result: null; error: null }
  | { state: 'restored'; cleanup: 'pending' | 'complete'; result: ArchiveRestoreResult; error: null }
  | { state: 'failed'; cleanup: null; result: null; error: { code: string; message: string; details: unknown } }
);
export interface ExportTicket {
  export_id: string;
  filename: string;
  bytes: number;
  download_url: string;
  expires_at: number;
}
export interface StorageSnapshot {
  bytes: {
    session_data: number;
    blobs: number;
    executions: number;
    workspaces?: number;
    service_data: number;
    archives?: number;
    total: number;
  };
  counts: { executions: number; blobs: number; image_jobs: number; context_generations: number };
  /** The streaming-speed samples kept, against the configured limit; null keeps every one. */
  stream_samples: { count: number; limit: number | null };
  /** Usage records deleted sessions left, which the statistics count until they are cleared. */
  leftover_usage: { calls: number; stream_samples: number };
}
/** Each database by what it holds, in order, each kind's bytes on disk. */
export interface StorageDetail {
  session_data: StorageKind[];
  service_data: StorageKind[];
}
export interface StorageKind {
  kind: string;
  bytes: number;
}
/** Per-session storage. Earlier snapshots may predate workspace accounting. */
export interface SessionBytes {
  workspace?: number;
  history: number;
  attachments: number;
  shell: number;
  total: number;
}
export interface SessionStorage {
  parent_id?: string | null;
  parent_name?: string | null;
  children?: Pick<ChildCounts, 'total'>;
  id: string;
  name: string;
  provider: string;
  model: string | null;
  cwd: string;
  created_at: number;
  updated_at: number;
  phase: string;
  running: boolean;
  tags: string[] | null;
  context_tokens: number | null;
  messages: { user: number; assistant: number; tool_calls: number };
  bytes: SessionBytes;
}

// What pruning released, or would: history outside the sessions' context and the files only it named.
export interface PruneCounts {
  messages: number;
  events: number;
  files: number;
  stale_entries?: number;
  unreadable_jobs?: number;
  bytes: { history: number; files: number; total: number };
}
export interface PruneResult extends PruneCounts {
  archives?: ArchiveRecord[];
  batch_id?: string;
  sessions: (PruneCounts & { id: string })[];
  skipped: { id: string; reason: string }[];
  // Present once applied: the database's size before and after it was compacted.
  database?: { before: number; after: number };
}
