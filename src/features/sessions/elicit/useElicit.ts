import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue';
import { post, ApiError, getConnectionScope } from '../../../core/api/client.ts';
import { bus } from '../../../core/bus.ts';
import { tr } from '../../../core/i18n/tr.ts';
import { randomUuid } from '../../../platform/uuid.ts';
import { toast } from '../../../ui/toast.ts';
import { apply, type Decision, type DocumentFile } from './tree.ts';

interface FileInfo {
  id: string;
  title: string;
  total: number;
  active: number;
  answered: number;
}
export function useElicit(props: { session: string; active: boolean; enabled?: boolean; fileId?: string }) {
  const files = shallowRef<FileInfo[]>([]);
  const doc = shallowRef<DocumentFile>();
  const busy = ref(false),
    saving = ref(false),
    error = ref(''),
    conflict = ref(false);
  const owner = props.session,
    scope = getConnectionScope();
  const url = `/sessions/${encodeURIComponent(owner)}/elicit`;
  const supportsMulti = ref(false);
  const api = async <T>(body: object): Promise<T> => {
    if (scope !== getConnectionScope() || !props.enabled)
      return Promise.reject(new Error(tr('连接或权限已变更', 'Connection or permission changed')));
    const result = await post(url, body, { query: { editor: 1 } });
    // Older servers accept only single answers. Keep transport capabilities
    // separate from the portable document, including during local export.
    if (result?.format) {
      supportsMulti.value = result.supports_multi_select === true;
      delete result.supports_multi_select;
    }
    return result;
  };
  let stored: DocumentFile | undefined;
  let pending: Decision[] = [];
  let refreshOnSettled = false,
    disposed = false;
  const blocked = computed(() => busy.value || saving.value || (!!pending.length && !!error.value));
  const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
  function install(value: DocumentFile) {
    stored = value;
    doc.value = value;
    error.value = '';
    conflict.value = false;
    pending = [];
  }
  async function fetchFile(id?: string) {
    if (!props.enabled || busy.value || saving.value || pending.length) return;
    busy.value = true;
    error.value = '';
    try {
      if (id) {
        const value = await api<DocumentFile>({ action: 'open', id });
        install(value);
      } else {
        files.value = await api<FileInfo[]>({ action: 'list' });
        doc.value = undefined;
        stored = undefined;
      }
    } catch (e) {
      error.value = message(e);
    } finally {
      busy.value = false;
      settle();
    }
  }
  function settle() {
    if (disposed || !props.active || busy.value || saving.value || pending.length || error.value) return;
    if (refreshOnSettled) {
      refreshOnSettled = false;
      void fetchFile(props.fileId ?? doc.value?.id);
    }
  }
  function changed() {
    refreshOnSettled = true;
    settle();
  }
  const off = bus.on('elicit.changed', (event) => {
    if (event.session !== owner || !props.active) return;
    if (doc.value && (event.id !== doc.value.id || event.revision <= doc.value.revision)) return;
    changed();
  });
  function visible() {
    if (!document.hidden && props.active) changed();
  }
  document.addEventListener('visibilitychange', visible);
  onBeforeUnmount(() => {
    disposed = true;
    off();
    document.removeEventListener('visibilitychange', visible);
  });
  watch(
    () => props.active && props.enabled,
    (active) => {
      if (active) changed();
    },
    { immediate: true },
  );
  async function mutate(body: object) {
    if (blocked.value) return;
    busy.value = true;
    error.value = '';
    try {
      const value = await api<DocumentFile>(body);
      install(value);
      bus.emit('library.files.changed', { session: owner });
      return value;
    } catch (e) {
      error.value = message(e);
    } finally {
      busy.value = false;
      settle();
    }
  }
  // Local traversal never waits for the network. A later batch cannot commit
  // before its parent and a stale writer never overwrites another device's edits.
  async function flush() {
    if (!stored || saving.value || conflict.value) return;
    saving.value = true;
    error.value = '';
    try {
      while (pending.length) {
        const batch = pending.slice(0, 64);
        const base: DocumentFile = stored;
        const updated = await api<DocumentFile>({
          action: 'decide',
          id: base.id,
          revision: base.revision,
          decisions: batch,
        });
        pending.splice(0, batch.length);
        stored = updated;
        if (!pending.length) doc.value = updated;
      }
    } catch (e) {
      conflict.value = e instanceof ApiError && e.status === 409;
      error.value = conflict.value
        ? tr('文件有新版本。可先导出本地选择，再读取最新版。', 'New revision. Export local choices before reloading.')
        : message(e);
      if (disposed) toast(error.value, { tone: 'error' });
    } finally {
      saving.value = false;
      settle();
    }
  }
  function choose(d: Decision) {
    if (!doc.value || busy.value || error.value) return;
    pending.push(d);
    doc.value = apply(doc.value, d);
    void flush();
  }
  function reload() {
    pending = [];
    conflict.value = false;
    void fetchFile(doc.value?.id ?? props.fileId);
  }
  function retry() {
    if (pending.length) void flush();
    else reload();
  }
  const requested = ref('');
  let receipt: { key: string; request: string } | undefined;
  async function more() {
    const d = doc.value;
    if (!d || blocked.value) return;
    const key = d.id + ':' + d.revision;
    if (receipt?.key !== key) receipt = { key, request: randomUuid() };
    busy.value = true;
    error.value = '';
    try {
      await api({ action: 'more', id: d.id, revision: d.revision, request: receipt.request });
      requested.value = key;
      toast(tr('已请当前对话补充问题', 'Asked the current conversation for more questions'));
      receipt = undefined;
    } catch (e) {
      error.value = message(e);
    } finally {
      busy.value = false;
      settle();
    }
  }
  const asked = computed(() => requested.value === doc.value?.id + ':' + doc.value?.revision);
  return {
    files,
    doc,
    supportsMulti,
    busy,
    saving,
    error,
    conflict,
    blocked,
    fetchFile,
    choose,
    mutate,
    retry,
    reload,
    more,
    asked,
  };
}
