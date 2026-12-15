<script setup lang="ts">
import { confirmArchive, exportSessions, sessionPackageActions } from '../sessions/sessionPackages.ts';
// Session storage and usage records: a window on desktop, a page on mobile.
// Rows show history, attachments and command output; selections support bulk deletion/pruning.
import { computed, defineAsyncComponent, onActivated, onDeactivated, onBeforeUnmount, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import Icon from '../../ui/components/Icon.vue';
import Hint from '../../ui/components/Hint.vue';
import Menu from '../../ui/components/Menu.vue';
import type { MenuItem } from '../../ui/menuTypes.ts';
import RefreshStamp from '../../ui/components/RefreshStamp.vue';
import Spinner from '../../ui/components/Spinner.vue';
import SessionListAction, { type ActionTarget } from '../sessions/SessionListAction.vue';
import PruneDialog from '../sessions/PruneDialog.vue';
import OverlayWindow from '../../ui/components/OverlayWindow.vue';
import DataCheckbox from './DataCheckbox.vue';
import MoreRows from './MoreRows.vue';
import DataRow, { type DataItem } from './DataRow.vue';
import ArchivesList from './ArchivesList.vue';
import SelectField from '../../ui/components/SelectField.vue';
import { bus } from '../../core/bus.ts';
import StorageCard from './StorageCard.vue';
import UsageRecords from './UsageRecords.vue';
import DeleteSessionsDialog from '../sessions/DeleteSessionsDialog.vue';
import * as api from '../../core/api/endpoints.ts';
import type { SessionBytes, StorageSnapshot, PruneResult } from '../../core/api/endpoints.ts';
import type { ArchiveRecord } from '../../core/api/types.ts';
import { createCachedResource } from '../../core/util/cachedResource.ts';
import { fmtBytes } from '../../core/util/fmt.ts';
import { i18n } from '../../core/i18n/index.ts';
import { tr } from '../../core/i18n/tr.ts';
import { sessions, sessionTitle } from '../../core/state/sessionsSlice.ts';

const SessionTranscriptPreview = defineAsyncComponent(() => import('../sessions/SessionTranscriptPreview.vue'));
const router = useRouter();
const view = ref('sessions'),
  archiveCount = ref<number>();
const removingArchives = ref(new Map<string, number>());
const archiveRevision = ref(0);
const views = computed(() => [
  { value: 'sessions', label: tr('活跃会话', 'Active sessions') + ' (' + (snapshot.value?.sessions ?? 0) + ')' },
  {
    value: 'archives',
    label:
      tr('已归档', 'Archived') +
      (archiveCount.value != null ? ' (' + Math.max(0, archiveCount.value - removingArchives.value.size) + ')' : ''),
  },
]);
let active = false;
const unsubscribe = bus.on('archives.changed', () => {
  if (active) void refreshAll();
});
onBeforeUnmount(unsubscribe);
onActivated(() => (active = true));
onDeactivated(() => (active = false));
const selectionBar = ref<HTMLElement>();
const selectionHeight = ref(0);
watch(selectionBar, (bar, _, cleanup) => {
  selectionHeight.value = bar?.getBoundingClientRect().height ?? 0;
  if (!bar) return;
  const observer = new ResizeObserver(() => {
    selectionHeight.value = bar.getBoundingClientRect().height;
  });
  observer.observe(bar);
  cleanup(() => observer.disconnect());
});

type Snapshot = {
  items: DataItem[];
  sessions: number;
  bytes: SessionBytes;
  storage: StorageSnapshot | null;
  at: number;
};
// The last reading shows at once; a fresh one replaces it.
const reading = createCachedResource(
  async (_: void, signal): Promise<Snapshot> => {
    const [found, storage] = await Promise.all([
      api.sessionsStorage({ signal }),
      api.storageStatus({ signal }).catch(() => null),
    ]);
    const names = new Map(found.sessions.map((item) => [item.id, item.name]));
    const counts = new Map<string, number>();
    for (const { parent_id } of found.sessions) if (parent_id) counts.set(parent_id, (counts.get(parent_id) ?? 0) + 1);
    const items: DataItem[] = found.sessions.map((item) => ({
      kind: 'session',
      ...item,
      parent_name: item.parent_name ?? (item.parent_id ? names.get(item.parent_id) : null),
      children: item.children ?? { total: counts.get(item.id) ?? 0 },
    }));
    return {
      items,
      sessions: found.sessions.length,
      bytes: found.bytes,
      storage,
      at: Date.now(),
    };
  },
  () => ({ key: 'data-sessions-v2', persist: true }),
);
const snapshot = computed(() => reading.data.value ?? undefined);
let tombstoneRefresh: ReturnType<typeof setTimeout> | undefined;
onBeforeUnmount(() => clearTimeout(tombstoneRefresh));
onBeforeUnmount(
  bus.on('tombstone.session', ({ id }) => {
    const data = reading.data.value;
    if (data && data.items.some((item) => item.id === id)) {
      reading.data.value = { ...data, items: data.items.filter((item) => item.id !== id), sessions: data.sessions - 1 };
    }
    if (active) {
      clearTimeout(tombstoneRefresh);
      tombstoneRefresh = setTimeout(() => {
        if (active) void refresh();
      }, 200);
    }
  }),
);
function withoutArchives(storage: StorageSnapshot, bytes: number): StorageSnapshot {
  return {
    ...storage,
    bytes: {
      ...storage.bytes,
      archives: Math.max(0, (storage.bytes.archives ?? 0) - bytes),
      total: Math.max(0, storage.bytes.total - bytes),
    },
  };
}
const storageShown = computed(() => {
  const storage = snapshot.value?.storage;
  const bytes = [...removingArchives.value.values()].reduce((sum, size) => sum + size, 0);
  return storage && bytes ? withoutArchives(storage, bytes) : storage;
});
const loading = reading.loading;
const failed = reading.error;
const estimate = createCachedResource<PruneResult, void>((_, signal) =>
  api.storagePrune({ dry_run: true, before: null }, { signal }),
);
let generation = 0;
let archiveCountRequest: AbortController | undefined;
function archiveRemoving(row: ArchiveRecord, request: Promise<unknown>) {
  archiveCountRequest?.abort();
  reading.cancel();
  removingArchives.value.set(row.archive_id, row.archive_bytes);
  void request.then(
    () => {
      removingArchives.value.delete(row.archive_id);
      if (archiveCount.value != null) archiveCount.value = Math.max(0, archiveCount.value - 1);
      const data = reading.data.value;
      if (data?.storage) reading.data.value = { ...data, storage: withoutArchives(data.storage, row.archive_bytes) };
    },
    () => removingArchives.value.delete(row.archive_id),
  );
}
function refreshAll() {
  archiveRevision.value++;
  return refresh();
}
async function refresh() {
  const current = ++generation;
  archiveCountRequest?.abort();
  const count = (archiveCountRequest = new AbortController());
  estimate.reset();
  void api
    .archivesList({ limit: 1 }, { signal: count.signal })
    .then((r) => {
      if (!count.signal.aborted) archiveCount.value = r.total;
    })
    .catch(() => {
      if (!count.signal.aborted) archiveCount.value = undefined;
    });
  await reading.load();
  if (current === generation && snapshot.value?.sessions) void estimate.load();
}
function cancelReads() {
  previewItem.value = undefined;
  generation++;
  archiveCountRequest?.abort();
  reading.cancel();
  estimate.cancel();
}
onActivated(refreshAll);
onDeactivated(cancelReads);
onBeforeUnmount(cancelReads);

// Finding and ordering.
const query = ref('');
const parts = computed(() => [
  { key: 'history' as const, label: tr('对话', 'History'), icon: 'chat', color: 'var(--chart-1)' },
  { key: 'attachments' as const, label: tr('附件', 'Attachments'), icon: 'paperclip', color: 'var(--chart-2)' },
  { key: 'shell' as const, label: tr('输出', 'Output'), icon: 'terminal', color: 'var(--chart-3)' },
  { key: 'workspace' as const, label: tr('工作区', 'Workspace'), icon: 'folder', color: 'var(--chart-4)' },
]);
const order = ref('total');
const ascending = ref(false);
const directionHint = computed(() => {
  if (order.value === 'updated')
    return ascending.value
      ? tr('从旧到新，点击改为从新到旧', 'Oldest first. Switch to newest first')
      : tr('从新到旧，点击改为从旧到新', 'Newest first. Switch to oldest first');
  return ascending.value
    ? tr('从小到大，点击改为从大到小', 'Smallest first. Switch to largest first')
    : tr('从大到小，点击改为从小到大', 'Largest first. Switch to smallest first');
});
const orders = computed<MenuItem[]>(() =>
  [
    { key: 'total', icon: 'storage', label: tr('总占用', 'Total size') },
    ...parts.value,
    { key: 'updated', icon: 'clock', label: tr('活跃时间', 'Last active') },
  ].map((item) => ({ ...item, checked: item.key === order.value })),
);
const orderLabel = computed(() => orders.value.find((item) => item.checked)?.label ?? '');
const metric = computed(() => parts.value.find((part) => part.key === order.value)?.key ?? 'total');
const legend = computed(() => parts.value.filter((part) => metric.value === 'total' || part.key === metric.value));
const shown = computed(() => {
  const terms = query.value.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const list = (snapshot.value?.items ?? []).filter((item) => {
    if (sessions.removing.value.has(item.id)) return false;
    const text =
      `${item.name} ${item.id} ${(item.kind === 'session' ? (item.tags ?? []) : []).join(' ')}`.toLocaleLowerCase();
    return terms.every((term) => text.includes(term));
  });
  const direction = ascending.value ? 1 : -1;
  if (order.value === 'updated') return list.sort((a, b) => direction * (a.updated_at - b.updated_at));
  const key = metric.value;
  return list.sort((a, b) => direction * ((a.bytes[key] ?? 0) - (b.bytes[key] ?? 0) || a.bytes.total - b.bytes.total));
});
// One linear scale for the entire filtered result, not a separate 100% per row or page.
const maximum = computed(() => shown.value.reduce((max, row) => Math.max(max, row.bytes[metric.value] ?? 0), 0));
const batchSize = 40;
const visibleLimit = ref(batchSize);
const visibleItems = computed(() => shown.value.slice(0, visibleLimit.value));
function revealMore() {
  visibleLimit.value = Math.min(shown.value.length, visibleLimit.value + batchSize);
}
const runningCount = computed(() => snapshot.value?.items.filter((item) => item.running).length ?? 0);
watch([query, order, ascending, view], () => {
  visibleLimit.value = batchSize;
});

// Opening and the same single-session actions available in the session list.
const previewItem = ref<DataItem>();
const sessionActions = computed<MenuItem[]>(() => [
  { key: 'preview', icon: 'eye', label: tr('预览会话', 'Preview session') },
  { key: 'rename', icon: 'pencil', label: i18n.t('manage.rename') },
  { key: 'tags', icon: 'tag', label: i18n.t('sessions.editTags') },
  { key: 'export', icon: 'download', label: tr('导出会话', 'Export session'), separator: true },
  { key: 'prune', icon: 'eraser', label: tr('清理历史', 'Clear history') },
  { key: 'archive', icon: 'archive', label: tr('归档会话…', 'Archive session…'), separator: true },
  { key: 'delete', icon: 'trash-2', label: i18n.t('sessions.delete'), danger: true },
]);
const groupActions = computed(() =>
  sessionActions.value.map((item) =>
    item.key === 'archive' ? { ...item, label: i18n.t('tasks.archiveGroup') + '…' } : item,
  ),
);
const action = ref<{ target: ActionTarget; kind: 'rename' | 'tags' | 'delete' }>();
function act(item: DataItem, key: string) {
  if (key === 'preview') previewItem.value = item;
  else if (key === 'export' || key === 'archive') sessionPackageActions[key]([item]);
  else if (key === 'prune') clearing.value = { targets: [{ id: item.id, name: sessionTitle(item) }] };
  else
    action.value = {
      target: item,
      kind: key as 'rename' | 'tags' | 'delete',
    };
}
function actionClosed() {
  action.value = undefined;
  void refresh();
}

const anchor = ref<string>();
const chosen = ref(new Set<string>());
watch(
  () => snapshot.value?.items,
  (items) => {
    if (!items) return;
    const present = new Set(items.map((item) => item.id));
    const retained = new Set([...chosen.value].filter((id) => present.has(id)));
    if (retained.size !== chosen.value.size) chosen.value = retained;
  },
);
function clearChosen() {
  chosen.value = new Set();
  anchor.value = undefined;
}
function archived(ids: string[]) {
  const remaining = new Set(chosen.value);
  for (const id of ids) remaining.delete(id);
  chosen.value = remaining;
  anchor.value = undefined;
}
function toggle(item: DataItem, shift: boolean) {
  const next = new Set(chosen.value);
  const start = shift ? shown.value.findIndex((row) => row.id === anchor.value) : -1;
  const end = shown.value.indexOf(item);
  const range = start < 0 ? [item] : shown.value.slice(Math.min(start, end), Math.max(start, end) + 1);
  const select = !next.has(item.id);
  for (const row of range) {
    if (select) next.add(row.id);
    else next.delete(row.id);
  }
  anchor.value = item.id;
  chosen.value = next;
}
watch(query, clearChosen);
watch([order, ascending], () => {
  anchor.value = undefined;
});
const chosenItems = computed(() => (snapshot.value?.items ?? []).filter((item) => chosen.value.has(item.id)));
const chosenSessions = computed(() => chosenItems.value.filter((item) => item.kind === 'session'));
const chosenBytes = computed(() => chosenItems.value.reduce((sum, item) => sum + item.bytes.total, 0));
const chosenReclaim = computed(() =>
  estimate.data.value?.sessions.reduce((sum, row) => sum + (chosen.value.has(row.id) ? row.bytes.total : 0), 0),
);
const skipped = computed(() => estimate.data.value?.skipped.length ?? 0);
const cleanupSummary = computed(() => {
  const result = estimate.data.value;
  if (!result)
    return estimate.error.value
      ? tr('查看清理范围并重新估算', 'Review scope and retry estimate')
      : tr('正在估算可释放空间…', 'Estimating reclaimable space…');
  if (result.bytes.total) return tr('预计可释放 ', 'Estimated recovery: ') + fmtBytes(result.bytes.total);
  if (result.stale_entries || result.files)
    return tr('可清理失效记录或空文件', 'Stale records or empty files can be cleared');
  return tr('已检查的会话没有可清理的历史', 'No reclaimable history in checked sessions');
});
const visibleSelected = computed(() => visibleItems.value.filter((row) => chosen.value.has(row.id)).length);
function toggleVisible() {
  const next = new Set(chosen.value);
  for (const row of visibleItems.value) {
    if (visibleSelected.value === visibleItems.value.length) next.delete(row.id);
    else next.add(row.id);
  }
  chosen.value = next;
  anchor.value = undefined;
}
// Clearing old history: every session (null), one, or the sessions chosen.
const clearing = ref<{ targets: { id: string; name: string }[] | null }>();
function clearHistoryOfChosen() {
  clearing.value = { targets: chosenSessions.value.map((item) => ({ id: item.id, name: sessionTitle(item) })) };
}
function cleared() {
  clearing.value = undefined;
  clearChosen();
  void refresh();
}

const confirming = ref(false);
function deleted() {
  confirming.value = false;
  clearChosen();
}
</script>

<template>
  <OverlayWindow :title="i18n.t('stats.storage')" max-width="1180px" gutter="clamp(16px, 2.5vw, 28px)">
    <template #tools><RefreshStamp :at="snapshot?.at" :loading="loading" @refresh="refreshAll" /></template>
    <div class="data-body">
      <p v-if="failed" class="load-error" role="alert">
        {{ failed }}<span v-if="snapshot">{{ tr('下方是上次读取的数据。', 'The last reading remains below.') }}</span>
      </p>
      <Spinner v-if="loading && !snapshot" />
      <template v-if="snapshot">
        <section class="data-summary">
          <div class="data-overview">
            <div class="data-total">
              <small>{{
                snapshot.storage ? tr('磁盘占用', 'Disk usage') : tr('会话内容合计', 'Session content total')
              }}</small>
              <Hint :text="(storageShown?.bytes.total ?? snapshot.bytes.total).toLocaleString() + ' B'"
                ><strong>{{ fmtBytes(storageShown?.bytes.total ?? snapshot.bytes.total) }}</strong></Hint
              >
              <span
                >{{
                  tr(
                    snapshot.sessions + ' 个会话',
                    snapshot.sessions + (snapshot.sessions === 1 ? ' session' : ' sessions'),
                  )
                }}<template v-if="runningCount">
                  · {{ tr(runningCount + ' 个运行中', runningCount + ' running') }}</template
                ></span
              >
            </div>
            <StorageCard
              v-if="storageShown"
              :storage="storageShown"
              :selected-bytes="view === 'sessions' && chosen.size ? chosenReclaim : undefined"
              :order="view === 'sessions' ? order : undefined"
              :ascending="ascending"
              :archives-open="view === 'archives'"
              @archives="view = 'archives'"
              @sort="
                view = 'sessions';
                order = $event;
              "
            />
          </div>
          <div class="data-maintenance" v-if="snapshot.sessions || snapshot.storage">
            <div class="cleanup-box" v-if="snapshot.sessions">
              <button type="button" class="data-clear" @click="clearing = { targets: null }">
                <span>{{ tr('安全清理', 'Safe cleanup') }}</span><Icon name="chevron-right" />
                <strong>{{ cleanupSummary }}</strong>
                <small
                  >{{ tr('过期历史与未引用文件', 'Unused history and files')
                  }}<template v-if="skipped">
                    · {{ tr(`跳过 ${skipped} 个忙碌会话`, `${skipped} busy sessions skipped`) }}</template
                  ></small
                >
              </button>
            </div>
            <details v-if="snapshot.storage" class="record-tools">
              <summary>{{ tr('用量记录管理', 'Manage usage records') }}<Icon name="chevron-right" /></summary>
              <UsageRecords :storage="snapshot.storage" @changed="refresh" />
            </details>
          </div>
        </section>
        <section class="data-ranking" :aria-label="tr('会话占用排行', 'Sessions by storage use')">
          <div class="data-controls">
            <SelectField v-model="view" :options="views" segmented="always" />
            <div v-if="view === 'sessions'" class="data-toolbar">
              <label class="data-search"
                ><Icon name="search" /><input
                  v-model="query"
                  type="search"
                  :placeholder="tr('搜索名称、ID 或标签', 'Search names, IDs or tags')"
                  :aria-label="tr('搜索会话', 'Search sessions')"
              /></label>
              <div class="data-sort">
                <Menu :items="orders" :label="tr('排序', 'Order')" @select="(key) => (order = key)">
                  <template #trigger
                    ><button type="button" class="btn data-order" :aria-label="`${tr('排序', 'Order')}: ${orderLabel}`">
                      {{ orderLabel }}<Icon name="chevron-down" /></button
                  ></template>
                </Menu>
                <button
                  type="button"
                  class="btn icon-only data-direction"
                  :aria-label="directionHint"
                  :data-hint="directionHint"
                  @click="ascending = !ascending"
                >
                  <Icon :name="ascending ? 'arrow-up' : 'arrow-down'" :size="16" />
                </button>
              </div>
            </div>
          </div>
          <ArchivesList v-if="view === 'archives'" :revision="archiveRevision" @removing="archiveRemoving" />
          <template v-else>
            <p v-if="!shown.length" class="data-empty">
              {{
                snapshot.items.length
                  ? tr('没有符合的会话。', 'Nothing matches.')
                  : tr('还没有会话。', 'No sessions yet.')
              }}
            </p>
            <div v-if="visibleItems.length" class="data-list">
              <div class="list-heading">
                <DataCheckbox
                  class="page-select"
                  :label="tr('选择已显示的会话', 'Select displayed sessions')"
                  :checked="visibleSelected === visibleItems.length"
                  :mixed="visibleSelected > 0 && visibleSelected < visibleItems.length"
                  @toggle="toggleVisible"
                >
                  {{ tr('选择已显示', 'Select displayed') }}
                </DataCheckbox>
                <small class="list-count">{{
                  tr(
                    `已显示 ${visibleItems.length} / ${shown.length}`,
                    `Showing ${visibleItems.length} of ${shown.length}`,
                  )
                }}</small>
                <div
                  class="data-legend"
                  :data-hint="
                    tr(
                      `满格为当前结果中的最大值：${fmtBytes(maximum)}`,
                      `Full bar: largest matching value, ${fmtBytes(maximum)}`,
                    )
                  "
                >
                  <span v-for="part in legend" :key="part.key"
                    ><i :style="{ background: part.color }" />{{ part.label }}</span
                  >
                </div>
              </div>
              <DataRow
                v-for="item in visibleItems"
                :key="item.id"
                :item="item"
                :parts="parts"
                :metric="metric"
                :maximum="maximum"
                :actions="item.children?.total ? groupActions : sessionActions"
                :chosen="chosen.has(item.id)"
                @toggle="(shift) => toggle(item, shift)"
                @act="(key) => act(item, key)"
              />
            </div>
            <MoreRows v-if="visibleItems.length < shown.length" :key="visibleItems.length" @more="revealMore" />
          </template>
        </section>
      </template>
    </div>
    <!-- Room under the last cards for the bar that floats over the window while anything is chosen. -->
    <div
      v-if="view === 'sessions' && chosen.size"
      class="data-bar-room"
      :style="{ '--selection-bar-height': `${selectionHeight}px` }"
      aria-hidden="true"
    />
    <!-- Floats over the bottom of the window while anything is chosen. -->
    <template #overlay>
      <Transition name="data-float">
        <div
          v-if="view === 'sessions' && chosen.size"
          ref="selectionBar"
          class="data-selection"
          role="toolbar"
          :aria-label="tr('已选的会话', 'Chosen sessions')"
        >
          <button
            type="button"
            class="btn ghost icon-only"
            :aria-label="tr('取消选择', 'Clear selection')"
            :data-hint="tr('取消选择', 'Clear selection')"
            @click="clearChosen"
          >
            <Icon name="x" />
          </button>
          <span>{{
            tr(`已选 ${chosen.size} 个，共 ${fmtBytes(chosenBytes)}`, `${chosen.size} chosen, ${fmtBytes(chosenBytes)}`)
          }}</span>
          <button
            v-if="shown.length > visibleItems.length && chosen.size < shown.length"
            class="btn ghost"
            @click="chosen = new Set(shown.map((row) => row.id))"
          >
            {{ tr('选择全部 ' + shown.length + ' 个匹配项', 'Select all ' + shown.length + ' matches') }}
          </button>
          <button type="button" class="btn" :disabled="!chosenSessions.length" @click="exportSessions(chosenSessions)">
            <Icon name="download" />{{ tr('导出', 'Export') }}
          </button>
          <button type="button" class="btn data-clear" :disabled="!chosenSessions.length" @click="clearHistoryOfChosen">
            <Icon name="eraser" />{{ tr('清理历史', 'Clear history') }}
          </button>
          <button class="btn" @click="confirmArchive(chosenItems, archived)">
            <Icon name="archive" />{{ tr('归档', 'Archive') }}
          </button>
          <button type="button" class="btn danger solid" @click="confirming = true">
            <Icon name="trash-2" />{{ tr('删除', 'Delete') }}
          </button>
        </div>
      </Transition>
    </template>
  </OverlayWindow>

  <PruneDialog
    v-if="clearing"
    :targets="clearing.targets"
    :total="snapshot?.sessions ?? 0"
    @close="clearing = undefined"
    @pruned="cleared"
  />
  <SessionListAction
    v-if="action"
    :key="`${action.target.id}:${action.kind}`"
    :target="action.target"
    :kind="action.kind"
    @close="actionClosed"
  />
  <SessionTranscriptPreview
    v-if="previewItem"
    :key="previewItem.id"
    :session="previewItem.id"
    :title="sessionTitle(previewItem)"
    @close="previewItem = undefined"
    @open="
      router.push('/s/' + previewItem.id);
      previewItem = undefined;
    "
  />
  <DeleteSessionsDialog
    v-if="confirming"
    :targets="chosenItems.map((item) => ({ ...item, name: sessionTitle(item) }))"
    :bytes="chosenBytes"
    @close="confirming = false"
    @deleted="deleted"
    @archive="
      confirmArchive(chosenItems, archived);
      confirming = false;
    "
  />
</template>

<style scoped>
.data-body {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 16px;
  max-width: 1140px;
  margin-inline: auto;
}
.data-ranking,
.data-summary {
  min-width: 0;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  align-content: start;
  gap: 12px;
}
@media (min-width: 900px) {
  .data-body {
    grid-template-columns: clamp(256px, 28%, 292px) minmax(0, 1fr);
    align-items: start;
    gap: 20px;
  }
  .data-body > p {
    grid-column: 1 / -1;
  }
  .data-summary {
    position: sticky;
    top: 0;
    max-height: calc(min(820px, 90dvh) - 68px);
    overflow-y: auto;
  }
}
.data-overview,
.data-maintenance,
.data-list {
  min-width: 0;
  border: 1px solid var(--line);
  border-radius: 14px;
  background: var(--bg-raised);
}
.data-overview {
  padding: 16px 16px 10px;
}
.data-total {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: 6px 12px;
  margin-bottom: 14px;
  color: var(--fg-muted);
  font-size: 12px;
}
.data-total small {
  font-size: inherit;
}
.data-total strong {
  order: 1;
  width: 100%;
  color: var(--fg);
  font: 600 28px/1.2 var(--font);
  font-variant-numeric: tabular-nums;
}
.data-maintenance {
  padding: 0 16px;
}
.cleanup-box + .record-tools {
  border-top: 1px solid var(--line);
}
.cleanup-box .data-clear,
.record-tools summary {
  display: grid;
  align-items: center;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 4px;
  width: 100%;
  padding: 12px 0;
  font: 500 13px/1.5 var(--font);
  background: none;
  border: 0;
  cursor: pointer;
  text-align: start;
  color: var(--fg);
}
.record-tools summary::-webkit-details-marker {
  display: none;
}
.cleanup-box .data-clear:hover,
.record-tools summary:hover {
  color: var(--accent);
}
.data-maintenance .icon {
  width: 15px;
  height: 15px;
  color: var(--fg-subtle);
}
.record-tools[open] {
  padding-bottom: 10px;
}
.record-tools[open] .icon {
  transform: rotate(90deg);
}
.cleanup-box small,
.cleanup-box strong {
  grid-column: 1 / -1;
}
.cleanup-box strong {
  color: var(--fg);
  font-size: 14px;
  font-weight: 550;
}
.cleanup-box small {
  color: var(--fg-subtle);
  font-size: 12px;
  font-weight: 400;
}
.data-list {
  container-type: inline-size;
  overflow: hidden;
}
.list-heading {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px 12px;
  padding: 9px 12px;
  color: var(--fg-subtle);
  font-size: 12px;
}
.page-select {
  --check-column: 24px;
  min-height: 24px;
  color: var(--fg-muted);
}
.list-count {
  font-size: inherit;
  font-variant-numeric: tabular-nums;
}
.data-legend,
.data-legend span {
  display: flex;
  align-items: center;
}
.data-legend {
  margin-left: auto;
  gap: 5px 12px;
  flex-wrap: wrap;
}
.data-legend span {
  gap: 5px;
  white-space: nowrap;
}
.data-legend i {
  width: 7px;
  height: 7px;
  border-radius: 50%;
}
@container (max-width:555px) {
  .list-heading {
    padding: 8px 10px 9px 6px;
    justify-content: space-between;
  }
  .data-legend {
    margin-left: 33px;
    width: 100%;
  }
}
.data-controls,
.data-toolbar {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.data-toolbar {
  flex: 1 1 314px;
  min-width: 0;
}
.data-search {
  display: flex;
  flex: 1;
  align-items: center;
  gap: 8px;
  min-width: 0;
  height: 36px;
  padding: 0 10px;
  border: 1px solid var(--line-strong);
  border-radius: 8px;
  background: var(--bg);
  color: var(--fg-subtle);
}
.data-search:focus-within {
  border-color: var(--accent);
}
.data-search .icon {
  width: 16px;
  height: 16px;
}
.data-search input {
  flex: 1;
  min-width: 0;
  border: 0;
  outline: none;
  background: transparent;
  color: var(--fg);
  font: inherit;
}
.data-sort {
  display: flex;
  flex: none;
}
.data-order {
  padding-inline: 12px 8px;
  gap: 6px;
  border-radius: var(--radius) 0 0 var(--radius);
}
.data-direction {
  border-left: none;
  border-radius: 0 var(--radius) var(--radius) 0;
}
.data-sort .btn:focus-visible {
  z-index: 1;
}
.data-order .icon {
  width: 15px;
  height: 15px;
  color: var(--fg-subtle);
}
/* What is chosen and what can be done with it: floats over the bottom of the window, centred, and
   the page leaves room under the last cards so none stays hidden behind it. */
.data-selection {
  position: absolute;
  z-index: 3;
  left: 50%;
  bottom: 20px;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  width: max-content;
  max-width: calc(100% - 32px);
  padding: 8px 8px 8px 6px;
  border: 1px solid var(--line-strong);
  border-radius: 14px;
  background: var(--bg-raised);
  box-shadow: var(--shadow-pop);
  color: var(--fg-muted);
  font-size: 13px;
  translate: -50% 0;
}
.data-selection span {
  min-width: 0;
  margin-right: 16px;
  font-variant-numeric: tabular-nums;
}
.data-selection .btn.danger {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.data-selection .icon {
  width: 16px;
  height: 16px;
}
.data-bar-room {
  height: calc(var(--selection-bar-height, 44px) + 20px);
}
.data-float-enter-active {
  transition:
    opacity 180ms var(--ease-out),
    transform 180ms var(--ease-out);
}
.data-float-leave-active {
  transition:
    opacity 140ms ease-in,
    transform 140ms ease-in;
}
.data-float-enter-from,
.data-float-leave-to {
  opacity: 0;
  transform: translateY(12px);
}
.data-empty {
  margin: 24px 0;
  color: var(--fg-subtle);
  text-align: center;
}

@media (max-width: 899px) {
  .data-list,
  .data-maintenance,
  .data-overview {
    background: var(--bg-group);
    border-radius: 16px;
  }
  .data-summary {
    gap: 8px;
  }
  .data-overview {
    padding: 12px 14px 6px;
  }
  .data-total {
    margin-bottom: 10px;
  }
  .cleanup-box .data-clear {
    grid-template-columns: auto 1fr auto;
    gap: 3px 8px;
    padding: 10px 0;
  }
  .cleanup-box .icon {
    grid-column: 3;
    grid-row: 1;
  }
  .cleanup-box strong {
    grid-column: 2;
    grid-row: 1;
    justify-self: end;
    text-align: end;
    font-size: 13px;
  }
  .record-tools summary {
    padding-block: 10px;
  }

  .data-search {
    height: 40px;
    border-radius: 12px;
    background: var(--bg-group);
    border-color: transparent;
  }
  .data-order {
    height: 40px;
  }
  .data-selection {
    flex-wrap: wrap;
    bottom: calc(12px + env(safe-area-inset-bottom));
    width: calc(100% - 24px);
    max-width: none;
    border-radius: 18px;
  }
  .data-selection span {
    flex-basis: calc(100% - 48px);
    margin-right: 0;
  }
  .data-selection .btn:not(.icon-only) {
    flex: 1;
    justify-content: center;
  }
  .data-bar-room {
    height: calc(var(--selection-bar-height, 96px) + 12px + env(safe-area-inset-bottom));
  }
}

@media (prefers-reduced-motion: reduce) {
  .data-float-enter-active,
  .data-float-leave-active {
    transition: opacity var(--dur-reduced) var(--ease-out);
  }
  .data-float-enter-from,
  .data-float-leave-to {
    transform: none;
  }
}
</style>
