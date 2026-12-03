import { computed, onMounted, onScopeDispose, ref, shallowRef } from 'vue';
import { ApiError, getConnectionScope } from '../../core/api/client.ts';
import { archiveRestore, archiveRestorePreview, archiveRestoreStatus } from '../../core/api/endpoints.ts';
import type {
  ArchiveRecord,
  ArchiveRestoreOperation,
  ArchiveRestorePreview,
  ArchiveRestoreResult,
  ArchiveRestoreWarning,
} from '../../core/api/types.ts';
import { bus } from '../../core/bus.ts';
import { tr } from '../../core/i18n/tr.ts';
import { randomUuid } from '../../core/util/uuid.ts';
import { tryPlatform } from '../../platform/index.ts';
import { toast } from '../../ui/toast.ts';

const restoreErrors: Record<string, () => string> = {
  'archive.restore_conflict': () =>
    tr(
      '还原目标已被占用。没有覆盖任何数据，归档已保留。',
      'A restore destination is already in use. Nothing was overwritten and the archive was kept.',
    ),
  'archive.restore_relationship_conflict': () =>
    tr(
      '缺少原父会话，无法安全还原。归档已保留。',
      'The original parent session is missing. Restore cannot proceed safely; the archive was kept.',
    ),
  'archive.restore_preview_stale': () =>
    tr('还原条件已变化。请重新预览并确认。', 'The restore plan changed. Reload the preview and confirm again.'),
  'archive.restore_confirmation_required': () =>
    tr('请重新预览，并确认是否还原到顶层。', 'Reload the preview and confirm whether to restore at the top level.'),
  'archive.restore_in_progress': () =>
    tr('此归档已有正在进行的还原。', 'This archive already has a restore in progress.'),
  'archive.already_restored': () =>
    tr('这份归档已被还原。请刷新归档列表。', 'This archive has already been restored. Refresh the archive list.'),
  'archive.restore_not_supported': () =>
    tr('这种归档不能还原为正常会话。', 'This kind of archive cannot be restored into active sessions.'),
  'archive.restore_version_unsupported': () =>
    tr('此服务器不支持还原该归档的格式。', 'This server does not support restoring this archive format.'),
  'archive.restore_invalid': () =>
    tr(
      '无法验证归档完整性。没有还原任何内容，归档已保留。',
      'The archive could not be verified. Nothing was restored and the archive was kept.',
    ),
  'archive.restore_too_large': () =>
    tr('归档超过本次还原的资源限制。', 'The archive exceeds the restore resource limits.'),
  'archive.release_pending': () =>
    tr(
      '归档仍在完成原会话的清理，请稍后重新预览。',
      'The archive is still releasing its original sessions. Preview it again later.',
    ),
  'archive.restore_request_conflict': () =>
    tr(
      '该请求编号已用于其他操作。未提交本次还原。',
      'This request ID belongs to a different operation. This restore was not submitted.',
    ),
  'auth.unauthorized': () => tr('请重新连接并验证身份。', 'Reconnect and authenticate to continue.'),
  'auth.forbidden': () => tr('没有还原此归档的权限。', 'You do not have permission to restore this archive.'),
  'request.invalid': () =>
    tr('服务器拒绝了此还原请求。请重新预览。', 'The server rejected this restore request. Reload the preview.'),
};
const knownError = (code: string) => (Object.hasOwn(restoreErrors, code) ? restoreErrors[code]?.() : undefined);
const restoreBusy = () =>
  tr(
    '服务器正忙，未受理本次还原。请稍后重新预览。',
    'The server was busy and did not accept this restore. Reload the preview later.',
  );
const restoreInterrupted = () =>
  tr(
    '还原在生效前已中断，归档已保留。请重新预览。',
    'Restore was interrupted before it took effect. The archive was kept. Reload the preview.',
  );
const busyResponse = (cause: ApiError) => cause.status === 409 && cause.code === 'archive.restore_busy';
const rejected = () => tr('无法还原此归档。', 'Could not restore this archive.');
const cannotCheck = () =>
  tr('目前无法确认还原结果。请稍后再次查询。', 'The restore result could not be verified. Check again later.');
const warningText = ({ code, count }: ArchiveRestoreWarning) => {
  switch (code) {
    case 'archive.parent_folder_missing':
      return tr(
        `有 ${count} 项的原上级文件夹已不存在。选中确认后，只将这些项还原到顶层。`,
        `The original parent folders for ${count} item(s) no longer exist. Confirmation moves only those items to the top level.`,
      );
    case 'archive.external_links_inactive':
      return tr(
        `${count} 条外部文件或文件夹链接将保留为停用的引用，不会读取原路径。`,
        `${count} external file or folder link(s) remain inactive. The original paths will not be accessed.`,
      );
    case 'archive.shell_env_redacted':
      return tr(
        `${count} 个会话中已遮盖的 Shell 环境设置不会还原。`,
        `Redacted shell environment settings will not be restored for ${count} session(s).`,
      );
    case 'archive.provider_unavailable':
      return tr(
        `${count} 个会话原用的提供商未配置或不可用；不会自动替换。`,
        `The recorded provider is unavailable for ${count} session(s). No substitute will be selected.`,
      );
    case 'archive.workdir_not_reused':
      return tr(
        `${count} 个会话将使用安全的工作目录，而非归档中的原工作目录。`,
        `${count} session(s) will use a safe working directory instead of the archived one.`,
      );
    case 'archive.pending_inputs_inactive':
      return tr(
        `${count} 项旧的待发送输入只作为历史记录保留，不会发送。`,
        `${count} pending input(s) will be kept as history only and will not be sent.`,
      );
    case 'archive.unfinished_work_inactive':
      return tr(
        `${count} 个会话的未完成工作不会继续执行。`,
        `Unfinished work from ${count} session(s) will not resume.`,
      );
    default:
      return tr(
        `有 ${count} 项其他还原提示。请核对还原后的会话。`,
        `${count} additional item(s) need review after restore.`,
      );
  }
};

export function canRestoreArchive(row: ArchiveRecord): boolean {
  return (
    (row.kind === 'session' || row.kind === 'session_group' || row.kind === 'folder') &&
    row.restore?.can_preview === true
  );
}

type Selection = { id: string; name: string };
type Pending = Selection & { requestId: string };
const receiptPrefix = (scope: string) => `archive-restore.${encodeURIComponent(scope)}:`;
const receiptKey = (scope: string, requestId: string) => receiptPrefix(scope) + requestId;
function pendingRestores(scope: string): Pending[] {
  const storage = tryPlatform('storage');
  const prefix = receiptPrefix(scope);
  const receipts: Pending[] = [];
  if (!storage) return receipts;
  for (const key of storage.keys()) {
    if (!key.startsWith(prefix)) continue;
    try {
      const item = JSON.parse(storage.get(key) ?? 'null');
      if (typeof item?.id === 'string' && typeof item.name === 'string' && item.requestId === key.slice(prefix.length))
        receipts.push(item);
    } catch {
      /* One unreadable reference must not hide the other receipts. */
    }
  }
  return receipts;
}

export function useArchiveRestore(onRestored: (pending: Pending, result: ArchiveRestoreResult) => void) {
  const scope = getConnectionScope();
  const pending = shallowRef(pendingRestores(scope));
  const selected = shallowRef<Selection>();
  const preview = shallowRef<ArchiveRestorePreview>();
  const kind = ref<ArchiveRecord['kind']>();
  const busy = ref<'preview' | 'restore' | 'status' | null>(null);
  const error = ref('');
  const inProgress = ref(false);
  const checking = computed(() => pending.value.some((item) => item.id === selected.value?.id));
  const summary = computed(
    () =>
      preview.value && {
        sessions: preview.value.session_count,
        folders: preview.value.folder_count,
        atRoot: preview.value.requires_top_level_confirmation,
        warnings: [
          ...new Set(
            preview.value.warnings.filter((w) => Number.isSafeInteger(w?.count) && w.count > 0).map(warningText),
          ),
        ],
      },
  );
  const reading = new Set<string>();
  let previewRead: AbortController | undefined;
  let disposed = false;
  const current = () => !disposed && scope === getConnectionScope();

  // A tab owns only the individual reference it submits or reconciles. Never rewrite another tab's ledger.
  function remember(item: Pending) {
    try {
      tryPlatform('storage')?.set(receiptKey(scope, item.requestId), JSON.stringify(item));
    } catch {
      /* Still queryable in this view. */
    }
    pending.value = [...pending.value, item];
  }
  function forget(item: Pending) {
    try {
      tryPlatform('storage')?.remove(receiptKey(scope, item.requestId));
    } catch {
      /* A stale reference remains safe to query. */
    }
    pending.value = pending.value.filter((p) => p.requestId !== item.requestId);
  }
  function close() {
    if (busy.value === 'restore') return;
    previewRead?.abort();
    busy.value = null;
    selected.value = undefined;
    preview.value = undefined;
    error.value = '';
    inProgress.value = false;
  }
  async function loadPreview() {
    if (!selected.value || !current() || checking.value || busy.value) return;
    const id = selected.value.id;
    const read = (previewRead = new AbortController());
    busy.value = 'preview';
    preview.value = undefined;
    error.value = '';
    try {
      const value = await archiveRestorePreview(id, { signal: read.signal });
      if (!current() || read.signal.aborted) return;
      const missingFolders = Array.isArray(value?.warnings)
        ? value.warnings.filter((warning) => warning?.code === 'archive.parent_folder_missing')
        : [];
      if (
        value?.archive_id !== id ||
        (kind.value && value.kind !== kind.value) ||
        typeof value.preview_token !== 'string' ||
        !value.preview_token ||
        typeof value.requires_top_level_confirmation !== 'boolean' ||
        !Array.isArray(value.warnings) ||
        !Number.isSafeInteger(value.session_count) ||
        value.session_count < 0 ||
        !Number.isSafeInteger(value.folder_count) ||
        value.folder_count < 0 ||
        value.requires_top_level_confirmation !== missingFolders.length > 0 ||
        missingFolders.some((warning) => !Number.isSafeInteger(warning.count) || warning.count <= 0)
      ) {
        error.value = rejected();
        return;
      }
      preview.value = value;
    } catch (cause) {
      if (current() && !read.signal.aborted)
        error.value =
          (cause instanceof ApiError && (busyResponse(cause) ? restoreBusy() : knownError(cause.code))) || rejected();
    } finally {
      if (current() && previewRead === read && !read.signal.aborted) busy.value = null;
    }
  }
  function start(row: ArchiveRecord, name: string) {
    if (
      !current() ||
      selected.value ||
      !canRestoreArchive(row) ||
      pending.value.some((item) => item.id === row.archive_id)
    )
      return;
    selected.value = { id: row.archive_id, name };
    kind.value = row.kind;
    void loadPreview();
  }
  function handle(item: Pending, operation: ArchiveRestoreOperation) {
    if (!current() || !pending.value.some((p) => p.requestId === item.requestId)) return;
    const active = selected.value?.id === item.id;
    if (operation?.request_id !== item.requestId || operation.archive_id !== item.id) {
      if (active) error.value = cannotCheck();
      return;
    }
    if (
      operation.state === 'restored' &&
      operation.result?.root?.id &&
      (operation.result.root.kind === 'session' || operation.result.root.kind === 'folder')
    ) {
      forget(item);
      if (active) close();
      onRestored(item, operation.result);
    } else if (operation.state === 'failed') {
      forget(item);
      const code = operation.error?.code;
      const message = code === 'archive.restore_interrupted' ? restoreInterrupted() : knownError(code) || rejected();
      if (active) error.value = message;
      else toast(`${item.name} · ${message}`, { tone: 'error' });
    } else if (active) {
      if (operation.state === 'in_progress') inProgress.value = true;
      else error.value = cannotCheck();
    }
  }
  async function submit(confirmTopLevel: boolean) {
    if (
      !selected.value ||
      !preview.value ||
      busy.value ||
      checking.value ||
      !current() ||
      preview.value.requires_top_level_confirmation !== confirmTopLevel
    )
      return;
    const item = { ...selected.value, requestId: randomUuid() };
    const token = preview.value.preview_token;
    busy.value = 'restore';
    error.value = '';
    preview.value = undefined;
    remember(item);
    try {
      const operation = await archiveRestore(item.id, {
        request_id: item.requestId,
        preview_token: token,
        confirm_top_level: confirmTopLevel,
      });
      if (current()) busy.value = null;
      handle(item, operation);
    } catch (cause) {
      // Unknown/proxy/network failures are not proof of a rejected write.
      const definitive =
        cause instanceof ApiError &&
        cause.status >= 400 &&
        cause.status < 500 &&
        // Core guarantees this exact error only for an unaccepted key, even at capacity.
        (busyResponse(cause) ? restoreBusy() : knownError(cause.code));
      if (definitive) forget(item);
      if (!current()) return;
      if (definitive) {
        error.value = definitive;
        if (cause instanceof ApiError && cause.code === 'archive.already_restored') bus.emit('archives.changed');
      } else {
        error.value = cannotCheck();
      }
    } finally {
      if (current() && busy.value === 'restore') busy.value = null;
    }
  }
  async function check(item: Pending) {
    const active = selected.value?.id === item.id;
    if (reading.has(item.requestId) || !current() || (active && busy.value)) return;
    reading.add(item.requestId);
    if (active) {
      busy.value = 'status';
      error.value = '';
      inProgress.value = false;
    }
    try {
      handle(item, await archiveRestoreStatus(item.requestId));
    } catch {
      if (current() && selected.value?.id === item.id) error.value = cannotCheck();
    } finally {
      reading.delete(item.requestId);
      if (current() && selected.value?.id === item.id && busy.value === 'status') busy.value = null;
    }
  }
  function checkSelected() {
    const item = pending.value.find((p) => p.id === selected.value?.id);
    if (item) void check(item);
  }
  function resume(item: Pending) {
    if (!current() || selected.value) return;
    selected.value = { id: item.id, name: item.name };
    kind.value = undefined;
    void check(item);
  }
  const checkPending = () => {
    if (!current()) return;
    const known = new Set(pending.value.map((item) => item.requestId));
    const fromStorage = pendingRestores(scope).filter((item) => !known.has(item.requestId));
    if (fromStorage.length) pending.value = [...pending.value, ...fromStorage];
    for (const item of pending.value) void check(item);
  };
  const offSnapshot = bus.on('sync.snapshot', checkPending);
  const offArchives = bus.on('archives.changed', checkPending);
  onMounted(checkPending);
  onScopeDispose(() => {
    disposed = true;
    previewRead?.abort();
    offSnapshot();
    offArchives();
  });
  return {
    pending,
    selected,
    summary,
    busy,
    error,
    checking,
    inProgress,
    start,
    close,
    loadPreview,
    submit,
    checkSelected,
    resume,
  };
}
