<script setup lang="ts">
import { computed, shallowRef, onScopeDispose, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { useQuickSwitchList } from '../../ui/composables/useQuickSwitchList.ts';
import { folderPathLabels } from '../../core/util/folderPaths.ts';
import Modal from '../../ui/components/Modal.vue';
import Icon from '../../ui/components/Icon.vue';
import { conversationsList, foldersList } from '../../core/api/endpoints.ts';
import type { ConversationsPage, FolderView } from '../../core/api/types.ts';
import { bus } from '../../core/bus.ts';
import { tr } from '../../core/i18n/tr.ts';
import { i18n } from '../../core/i18n/index.ts';
import { peekCached, writeCached } from '../../core/util/responseCache.ts';
import { quickSwitchOpen as open, sessionVisits } from './quickSwitch.ts';
import { rankQuickSwitchSessions, type SessionRow } from './quickSwitchSearch.ts';

const router = useRouter();
const navigated = ref(false);
const query = ref('');
const rows = shallowRef<SessionRow[]>([]);
const visits = ref<Record<string, number>>({});
const loading = ref(false);
const failed = ref(false);
const folders = shallowRef<FolderView[]>([]);
const paths = computed(() => folderPathLabels(folders.value));
function folderPath(row: SessionRow) {
  return !row.parent_id && row.parent ? (paths.value.get(row.parent) ?? '') : '';
}
const names = computed(() => new Map(rows.value.map(({ id, name }) => [id, name])));
function parentLabel(row: SessionRow) {
  return row.parent_name || (row.parent_id && names.value.get(row.parent_id)) || row.parent_id?.slice(0, 8);
}
const matches = computed(() => {
  const candidates = query.value.trim() ? rows.value : rows.value.filter((row) => !row.parent_id);
  return rankQuickSwitchSessions(candidates, query.value, visits.value, folderPath);
});
function workState(row: SessionRow) {
  if (row.pending_questions?.length) return 'waiting';
  if (row.phase === 'compacting') return 'compacting';
  if (row.running || row.phase === 'running') return 'running';
  if (row.phase === 'queued') return 'queued';
  if (row.last_error) return 'error';
  return row.phase === 'suspended' ? 'suspended' : 'idle';
}
const workIcons = {
  idle: 'chat',
  running: 'loader-circle',
  compacting: 'loader-circle',
  queued: 'queue',
  waiting: 'question',
  suspended: 'pause',
  error: 'triangle-alert',
};
function workLabel(row: SessionRow) {
  const state = workState(row);
  return state === 'waiting'
    ? tr('待回复', 'Awaiting reply')
    : state === 'error'
      ? tr('回复失败', 'Reply failed')
      : i18n.t(`phase.${state}`);
}
const { active, visible, reset, showMore, keyboard } = useQuickSwitchList(query, matches, choose);
const cacheKey = 'quick-switch:session-hierarchy';
type QuickSwitchSnapshot = { rows: SessionRow[]; folders: FolderView[] };
let controller: AbortController | undefined;
async function load(useCache = true) {
  controller?.abort();
  const request = new AbortController();
  controller = request;
  loading.value = true;
  failed.value = false;
  const cached = useCache ? peekCached<QuickSwitchSnapshot>(cacheKey) : undefined;
  rows.value = cached?.rows ?? [];
  folders.value = cached?.folders ?? [];
  try {
    let cursor: number | string | null = null;
    const [first, directory] = await Promise.all([
      conversationsList({ flat: true, scope: 'all', limit: 1000, order: 'desc' }, { signal: request.signal }),
      foldersList({ signal: request.signal }),
    ]);
    if (request.signal.aborted) return;
    const fresh: SessionRow[] = [];
    const known = new Set<string>();
    if (!cached) folders.value = directory;
    do {
      const page: ConversationsPage =
        cursor == null
          ? first
          : await conversationsList(
              { flat: true, scope: 'all', limit: 1000, cursor, order: 'desc' },
              { signal: request.signal },
            );
      if (request.signal.aborted) return;
      for (const row of page.items) {
        if (row.kind === 'session' && !known.has(row.id)) {
          fresh.push(row);
          known.add(row.id);
        }
      }
      if (!cached) rows.value = [...fresh];
      const next = page.next_cursor ?? null;
      if (next === cursor) break;
      cursor = next;
    } while (cursor != null);
    rows.value = fresh;
    folders.value = directory;
    writeCached(cacheKey, { rows: fresh, folders: directory }, { persist: false });
  } catch {
    if (!request.signal.aborted) failed.value = true;
  } finally {
    if (!request.signal.aborted) loading.value = false;
  }
}
watch(
  open,
  (value) => {
    controller?.abort();
    if (!value) return;
    navigated.value = false;
    query.value = '';
    reset();
    visits.value = sessionVisits();
    void load();
  },
  { immediate: true },
);
function invalidate() {
  controller?.abort();
  writeCached(cacheKey, undefined, { persist: false });
  if (open.value) void load(false);
}
const off = [bus.on('session.relationship', invalidate), bus.on('sync.snapshot', invalidate)];
onScopeDispose(() => {
  controller?.abort();
  off.forEach((stop) => stop());
});
async function choose(row?: SessionRow) {
  if (!row) return;
  navigated.value = router.currentRoute.value.params.id !== row.id;
  open.value = false;
  await router.push({ name: 'chat', params: { id: row.id } });
}
</script>
<template>
  <Modal
    :open="open"
    :title="tr('快速切换会话', 'Quick switch sessions')"
    gesture-target="quickSwitchSessions"
    content-class="session-quick-switch launcher"
    compact
    body-scroll="content"
    :layer="150"
    :restore-focus="!navigated"
    @close="open = false"
  >
    <template #compact-heading>
      <div class="quick-search launcher-search">
        <Icon name="search" />
        <input
          data-initial-focus
          v-model="query"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded="true"
          aria-controls="quick-session-results"
          :aria-activedescendant="visible[active] ? `quick-session-${visible[active].id}` : undefined"
          :aria-label="tr('搜索会话', 'Search sessions')"
          :placeholder="tr('搜索会话、文件夹或标签…', 'Search sessions, folders or tags…')"
          @keydown="keyboard"
          autocomplete="off"
        />
        <button class="quick-close launcher-close" :aria-label="tr('关闭', 'Close')" @click="open = false">
          <Icon name="x" />
        </button>
      </div>
    </template>
    <div
      ref="results"
      id="quick-session-results"
      class="quick-results launcher-results modal-scroll-region"
      role="listbox"
      :aria-label="tr('会话', 'Sessions')"
      :aria-busy="loading"
    >
      <button
        v-for="(row, index) in visible"
        :id="`quick-session-${row.id}`"
        :key="row.id"
        role="option"
        :aria-selected="index === active"
        tabindex="-1"
        class="quick-result launcher-row"
        @pointermove="active = index"
        @mousedown.prevent
        @click="choose(row)"
      >
        <span
          class="quick-kind"
          :class="workState(row)"
          role="img"
          :aria-label="workLabel(row)"
          :title="workLabel(row)"
        >
          <Icon
            :name="workIcons[workState(row)]"
            :class="{ spin: ['running', 'compacting'].includes(workState(row)) }"
          />
        </span>
        <strong>{{ row.name || row.id.slice(0, 8) }}</strong>
        <span v-if="row.parent_id" class="quick-path">{{ tr('子代理', 'Subagent') }} · {{ parentLabel(row) }}</span>
        <span v-else-if="folderPath(row)" class="quick-path" :title="folderPath(row)">{{ folderPath(row) }}</span>
        <span class="quick-enter launcher-key" aria-hidden="true">↵</span>
      </button>
      <div v-if="!visible.length" class="quick-empty" role="status">
        {{
          loading
            ? tr('正在加载会话…', 'Loading sessions…')
            : failed
              ? tr('无法加载会话', 'Unable to load sessions')
              : tr('没有匹配的会话', 'No matching sessions')
        }}
      </div>
      <button v-if="matches.length > visible.length" class="quick-more" @click="showMore">
        {{ tr('显示更多', 'Show more') }}
      </button>
    </div>
    <div class="quick-footer launcher-footer">
      <span role="status">
        <button v-if="failed" class="quick-retry" @click="load(false)">
          {{ tr('加载失败，重试', 'Loading failed. Retry') }}
        </button>
        <template v-else>{{
          loading ? tr('加载中…', 'Loading…') : tr(`${matches.length} 个会话`, `${matches.length} sessions`)
        }}</template>
      </span>
      <span class="quick-hints launcher-hints"
        ><span><kbd>↑</kbd><kbd>↓</kbd> {{ tr('选择', 'Select') }}</span
        ><span><kbd>↵</kbd> {{ tr('打开', 'Open') }}</span
        ><span><kbd>esc</kbd> {{ tr('关闭', 'Close') }}</span></span
      >
    </div>
  </Modal>
</template>
<style scoped>
.quick-kind {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 16px;
  flex: none;
  color: var(--fg-subtle);
}
.quick-kind .icon {
  width: 16px;
  height: 16px;
}
.quick-kind.running,
.quick-result[aria-selected='true'] .quick-kind.idle {
  color: var(--accent);
}
.quick-path {
  max-width: 32%;
  text-align: right;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  color: var(--fg-subtle);
  font-size: 12px;
}
.quick-result strong {
  flex: 1;
  min-width: 0;
  font-weight: 500;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.quick-kind.compacting {
  color: var(--ok);
}
.quick-kind.waiting,
.quick-kind.queued {
  color: var(--warn);
}
.quick-kind.error {
  color: var(--danger);
}
.quick-empty {
  padding: 28px 12px;
  text-align: center;
  color: var(--fg-subtle);
  font-size: 13px;
}
.quick-more,
.quick-retry {
  border: 0;
  background: transparent;
  color: var(--fg-subtle);
  font: inherit;
  cursor: pointer;
}
.quick-more {
  width: 100%;
  padding: 10px;
  font-size: 12px;
}
.quick-more:hover,
.quick-retry:hover {
  color: var(--accent);
}
</style>
