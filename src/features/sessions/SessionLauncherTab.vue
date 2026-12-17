<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { sessionBlobs } from '../../core/api/endpoints.ts';
import { backgroundPage, type BackgroundTask } from '../../core/api/tasks.ts';
import type { LibraryBlob } from '../../core/api/types.ts';
import type { SessionView } from '../../core/api/projections.ts';
import { i18n } from '../../core/i18n/index.ts';
import { tr } from '../../core/i18n/tr.ts';
import Hint from '../../ui/components/Hint.vue';
import Icon from '../../ui/components/Icon.vue';
import FileTypeIcon from '../../ui/components/FileTypeIcon.vue';
import { hasDeviceBrowser, sidebarViews, type SessionPanel } from './sidebarViews.ts';
import { btwSession } from '../../domain/chat/btwSessions.ts';
import { recentFiles, shortLocalDir, type RecentFileRecord } from './libraryQuickSwitch.ts';
import type { SidebarFileData } from './sidebarTabs.ts';

const props = defineProps<{
  session: string;
  snapshot?: SessionView | null;
  mobile: boolean;
  pinnedKeys?: string[];
  active: boolean;
  autoFocus?: boolean;
}>();

const emit = defineEmits<{
  togglePin: [panel: SessionPanel];
  openPanel: [panel: SessionPanel, options?: { taskId?: string; browserUrl?: string }];
  openFile: [file: SidebarFileData, options?: { background?: boolean }];
}>();

const query = defineModel<string>('query', { default: '' });
const inputRef = ref<HTMLInputElement>();
const tasks = ref<BackgroundTask[]>([]);
const blobs = ref<LibraryBlob[]>([]);
const visits = ref<RecentFileRecord[]>([]);
const selectedIndex = ref(0);

function looksLikeUrl(raw: string): string | null {
  const value = raw.trim();
  if (!value || /\s/.test(value)) return null;
  if (/^https?:\/\//i.test(value)) return value;
  if (/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/.*)?$/i.test(value)) return `http://${value}`;
  if (
    /^[a-z0-9-]+(\.[a-z0-9-]+)+(:\d+)?(\/.*)?$/i.test(value) &&
    !/\.(ts|tsx|js|jsx|vue|rs|py|md|json|css|txt|yml|yaml|toml|go|java|kt)$/i.test(value)
  ) {
    return `https://${value}`;
  }
  return null;
}

const urlCandidate = computed(() => looksLikeUrl(query.value));

let refreshController: AbortController | undefined;
async function refreshDynamic() {
  const id = props.session;
  if (!id) return;
  refreshController?.abort();
  const controller = new AbortController();
  refreshController = controller;
  visits.value = Object.values(recentFiles(id))
    .filter((item) => item.name)
    .sort((a, b) => b.visitedAt - a.visitedAt)
    .slice(0, 12);
  void backgroundPage(id, controller.signal, { limit: 8 })
    .then((res) => {
      if (!controller.signal.aborted && props.session === id) {
        tasks.value = res.tasks;
        runningTasksCount.value = res.running;
      }
    })
    .catch(() => {});
  void sessionBlobs(id, 0, { signal: controller.signal, query: { limit: 30 } })
    .then((res) => {
      if (!controller.signal.aborted && props.session === id) blobs.value = res.items;
    })
    .catch(() => {});
}

onBeforeUnmount(() => {
  refreshController?.abort();
});

watch(
  [() => props.session, () => props.active],
  ([, active]) => {
    if (active) void refreshDynamic();
  },
  { immediate: true },
);

onMounted(() => {
  if (!props.mobile && props.active && props.autoFocus) inputRef.value?.focus({ preventScroll: true });
});

const mergedFiles = computed<SidebarFileData[]>(() => {
  const byId = new Map<string, SidebarFileData>();
  for (const rec of visits.value) {
    byId.set(rec.id, {
      owner: props.session,
      id: rec.id,
      name: rec.name,
      mime_type: rec.mime_type,
      byte_count: rec.byte_count,
      visible: rec.visible,
      linked: rec.linked,
      linked_path: rec.local_path ?? undefined,
      localPath: rec.local_path ?? undefined,
      linkedFolder: rec.linked_folder ?? undefined,
      linkedPath: rec.linked_path ?? undefined,
      folderName: rec.folder_label ?? undefined,
    });
  }
  for (const blob of blobs.value) {
    if (!byId.has(blob.id)) {
      byId.set(blob.id, {
        owner: props.session,
        id: blob.id,
        name: blob.name || blob.id,
        mime_type: blob.mime_type,
        byte_count: blob.byte_count,
        visible: blob.visible,
        linked: blob.linked,
        linked_path: blob.local_path,
        localPath: blob.local_path ?? undefined,
      });
    }
  }
  return [...byId.values()];
});

const childCount = computed(() => props.snapshot?.children?.total ?? 0);
const runningTasksCount = ref(0);
const sideQuestionCount = computed(() => (props.session ? btwSession(props.session).turns.length : 0));

interface QuickAction {
  key: string;
  panel?: SessionPanel;
  icon: string;
  label: string;
  search?: string;
  badge?: number;
  run: () => void;
}

function pinLabel(panel: SessionPanel) {
  return props.pinnedKeys?.includes(panel)
    ? tr('从标题栏取消固定', 'Unpin from header')
    : tr('固定到标题栏', 'Pin to header');
}

const quickActions = computed<QuickAction[]>(() => {
  const list: QuickAction[] = [];
  for (const view of sidebarViews.value) {
    if (view.key === 'elicit' && props.snapshot?.descriptor?.tools?.elicit === undefined) continue;
    list.push({
      key: `panel:${view.key}`,
      panel: view.key,
      icon: view.icon,
      label: view.label,
      search:
        view.key === 'elicit'
          ? 'elicit 意图探索 判断 决策树 偏好 preference'
          : view.key === 'explorer'
            ? '打开本地文件 文件浏览器 目录 open local file explorer folder'
            : view.key === 'side-question'
              ? 'btw side question 顺便问 临时提问 临时对话'
              : undefined,
      badge:
        view.key === 'background' && runningTasksCount.value
          ? runningTasksCount.value
          : view.key === 'subagents' && childCount.value
            ? childCount.value
            : view.key === 'side-question' && sideQuestionCount.value
              ? sideQuestionCount.value
              : undefined,
      run: () => emit('openPanel', view.key),
    });
  }
  return list;
});

const normalizedQuery = computed(() => query.value.trim().toLowerCase());

const filteredActions = computed(() => {
  const q = normalizedQuery.value;
  if (!q) return quickActions.value;
  return quickActions.value.filter(
    (item) =>
      item.label.toLowerCase().includes(q) ||
      item.key.includes(q) ||
      (item.search ? item.search.toLowerCase().includes(q) : false),
  );
});

const filteredFiles = computed(() => {
  const q = normalizedQuery.value;
  if (!q) return mergedFiles.value.slice(0, 6);
  return mergedFiles.value
    .filter((f) => f.name.toLowerCase().includes(q) || (f.linked_path || '').toLowerCase().includes(q))
    .slice(0, 12);
});

const filteredTasks = computed(() => {
  const q = normalizedQuery.value;
  if (!q) return tasks.value.slice(0, 5);
  return tasks.value.filter((t) => t.command.toLowerCase().includes(q) || t.task_id.toLowerCase().includes(q));
});

const flatResults = computed<Array<{ key: string; run: () => void }>>(() => {
  const out: Array<{ key: string; run: () => void }> = [];
  if (urlCandidate.value) {
    const url = urlCandidate.value;
    out.push({
      key: `url:${url}`,
      run: () => openUrl(url),
    });
  }
  for (const act of filteredActions.value) out.push({ key: act.key, run: act.run });
  for (const file of filteredFiles.value) out.push({ key: `file:${file.id}`, run: () => emit('openFile', file) });
  for (const task of filteredTasks.value)
    out.push({ key: `task:${task.task_id}`, run: () => emit('openPanel', 'background', { taskId: task.task_id }) });
  return out;
});

watch(normalizedQuery, () => {
  selectedIndex.value = 0;
});

function openUrl(url: string) {
  if (hasDeviceBrowser) {
    emit('openPanel', 'browser', { browserUrl: url });
  } else {
    window.open(url, '_blank', 'noopener,noreferrer');
  }
}

function onSubmit() {
  if (urlCandidate.value) {
    openUrl(urlCandidate.value);
    return;
  }
  const target = flatResults.value[selectedIndex.value] ?? flatResults.value[0];
  target?.run();
}

function onKeydown(event: KeyboardEvent) {
  if (!flatResults.value.length) return;
  if (event.key === 'ArrowDown') {
    event.preventDefault();
    selectedIndex.value = (selectedIndex.value + 1) % flatResults.value.length;
  } else if (event.key === 'ArrowUp') {
    event.preventDefault();
    selectedIndex.value = (selectedIndex.value - 1 + flatResults.value.length) % flatResults.value.length;
  }
}
</script>

<template>
  <section class="launcher-pane">
    <form class="launcher-search-wrap" @submit.prevent="onSubmit">
      <div class="launcher-omnibox">
        <Icon :name="urlCandidate ? 'globe' : 'search'" :size="15" class="launcher-search-icon" />
        <input
          ref="inputRef"
          v-model="query"
          class="launcher-input"
          data-focus-input
          :placeholder="
            hasDeviceBrowser
              ? tr('搜索文件、面板或输入网址…', 'Search or enter a URL')
              : tr('搜索文件、任务或功能面板…', 'Search files, tasks, or panels…')
          "
          :aria-label="tr('搜索或输入网址', 'Search or enter a URL')"
          autocapitalize="none"
          autocomplete="off"
          :spellcheck="false"
          @keydown="onKeydown"
        />
        <button
          v-if="query"
          type="button"
          class="btn ghost icon-only sm"
          :aria-label="tr('清空', 'Clear')"
          @click="query = ''"
        >
          <Icon name="x" :size="13" />
        </button>
      </div>
    </form>

    <div class="launcher-scroll">
      <div v-if="urlCandidate" class="launcher-group">
        <button
          type="button"
          class="launcher-row is-url"
          data-workspace-item
          :class="{ selected: flatResults[selectedIndex]?.key === `url:${urlCandidate}` }"
          @click="openUrl(urlCandidate)"
        >
          <Icon name="globe" :size="16" class="launcher-row-icon" />
          <span class="launcher-row-title">{{
            hasDeviceBrowser
              ? tr(`在浏览器打开 ${urlCandidate}`, `Open ${urlCandidate} in Browser`)
              : tr(`在新窗口打开 ${urlCandidate}`, `Open ${urlCandidate}`)
          }}</span>
          <Icon name="arrow-up-right" :size="14" class="launcher-row-meta" />
        </button>
      </div>

      <div v-if="filteredActions.length" class="launcher-group">
        <div v-for="item in filteredActions" :key="item.key" class="launcher-action">
          <button
            type="button"
            class="launcher-row"
            data-workspace-item
            :class="{ selected: normalizedQuery && flatResults[selectedIndex]?.key === item.key }"
            @click="item.run()"
          >
            <Icon :name="item.icon" :size="16" class="launcher-row-icon" />
            <span class="launcher-row-title">{{ item.label }}</span>
            <span v-if="item.badge" class="launcher-badge">{{ item.badge }}</span>
          </button>
          <Hint v-if="item.panel && !mobile && pinnedKeys" :text="pinLabel(item.panel)">
            <button
              type="button"
              class="launcher-pin"
              :data-pin-panel="item.panel"
              :aria-label="`${pinLabel(item.panel)}: ${item.label}`"
              :aria-pressed="pinnedKeys.includes(item.panel)"
              @click="emit('togglePin', item.panel)"
            >
              <Icon name="pin" :size="15" />
            </button>
          </Hint>
        </div>
      </div>

      <div v-if="filteredTasks.length" class="launcher-group">
        <header class="launcher-section-head">
          <span>{{ tr('后台任务', 'Background Tasks') }}</span>
          <span class="launcher-count">{{ tasks.length }}</span>
        </header>
        <button
          v-for="task in filteredTasks"
          :key="task.task_id"
          type="button"
          class="launcher-row"
          data-workspace-item
          :class="{ selected: normalizedQuery && flatResults[selectedIndex]?.key === `task:${task.task_id}` }"
          @click="emit('openPanel', 'background', { taskId: task.task_id })"
        >
          <Icon
            :name="task.process.status === 'running' ? 'loader-circle' : 'terminal'"
            :size="15"
            class="launcher-row-icon"
            :class="{ spin: task.process.status === 'running', 'is-running': task.process.status === 'running' }"
          />
          <span class="launcher-row-title mono">{{ task.command }}</span>
        </button>
        <button
          v-if="!normalizedQuery && tasks.length > 5"
          type="button"
          class="launcher-see-all"
          data-workspace-item
          @click="emit('openPanel', 'background')"
        >
          {{ tr('查看全部', 'See all') }}
        </button>
      </div>

      <div v-if="filteredFiles.length" class="launcher-group">
        <header class="launcher-section-head">
          <span>{{ tr('最近文件', 'Recent Files') }}</span>
          <span class="launcher-count">{{ mergedFiles.length }}</span>
        </header>
        <button
          v-for="file in filteredFiles"
          :key="file.id"
          type="button"
          class="launcher-row"
          data-workspace-item
          :class="{ selected: normalizedQuery && flatResults[selectedIndex]?.key === `file:${file.id}` }"
          @mousedown="$event.button === 1 && $event.preventDefault()"
          @auxclick="$event.button === 1 && ($event.preventDefault(), emit('openFile', file, { background: true }))"
          @click="emit('openFile', file)"
        >
          <FileTypeIcon :name="file.name" :mime="file.mime_type" :size="15" class="launcher-row-icon" />
          <span class="launcher-row-title">{{ file.name }}</span>
          <span v-if="file.linked_path" class="launcher-row-sub">{{ shortLocalDir(file.linked_path) }}</span>
        </button>
        <button
          v-if="!normalizedQuery && mergedFiles.length > 6"
          type="button"
          class="launcher-see-all"
          data-workspace-item
          @click="emit('openPanel', 'library')"
        >
          {{ i18n.t('library.title') }}
        </button>
      </div>

      <p v-if="normalizedQuery && !flatResults.length" class="launcher-empty">
        {{ tr('没有找到匹配项', 'No matches found') }}
      </p>
    </div>
  </section>
</template>

<style scoped>
.launcher-pane {
  flex: 1;
  min-height: 0;
  min-width: 0;
  display: flex;
  flex-direction: column;
  --launcher-inset: max(14px, (100% - 520px) / 2);
  padding: 16px 0 12px;
  gap: 14px;
}
.launcher-search-wrap {
  flex: none;
  margin-inline: var(--launcher-inset);
}
.launcher-omnibox {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 40px;
  padding: 4px 12px;
  border-radius: 999px;
  border: 1px solid var(--line);
  background: var(--bg-soft, var(--bg-elevated, var(--bg)));
  transition: border-color var(--dur-fast);
}
.launcher-omnibox:focus-within {
  border-color: var(--accent);
}
.launcher-omnibox :deep(.btn.icon-only) {
  width: 26px;
  height: 26px;
  min-height: 26px;
  padding: 0;
  border-radius: 999px;
}
.launcher-search-icon {
  flex: none;
  color: var(--fg-muted);
}
.launcher-input {
  flex: 1;
  min-width: 0;
  border: 0;
  outline: none;
  background: transparent;
  color: var(--fg);
  font: 400 13.5px/1.4 var(--font);
}
.launcher-input::placeholder {
  color: var(--fg-subtle);
}
.launcher-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 16px;
  /* Center the rows, not their scrollport. */
  padding-inline: var(--launcher-inset);
  padding-bottom: 16px;
}
.launcher-group {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.launcher-section-head {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 2px 10px 4px;
  font-size: 12px;
  font-weight: 500;
  color: var(--fg-subtle);
}
.launcher-count {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 18px;
  height: 18px;
  padding: 0 5px;
  border-radius: 999px;
  background: var(--bg-hover);
  color: var(--fg-muted);
  font-size: 11px;
}
.launcher-action {
  display: flex;
  align-items: center;
  gap: 4px;
}
.launcher-action .launcher-row {
  flex: 1;
  min-width: 0;
}
.launcher-pin {
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--fg-subtle);
  cursor: pointer;
}
.launcher-pin:hover,
.launcher-pin:focus-visible {
  color: var(--fg);
  background: var(--bg-hover);
}
.launcher-pin[aria-pressed='true'] {
  color: var(--accent);
}
.launcher-row {
  width: 100%;
  min-height: 36px;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 6px 10px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--fg-muted);
  font: 400 13.5px/1.35 var(--font);
  text-align: left;
  cursor: pointer;
  transition:
    background var(--dur-fast),
    color var(--dur-fast);
}
@media (max-width: 767px) {
  .launcher-row {
    min-height: 44px;
    font-size: 14px;
  }
}
.launcher-row:hover,
.launcher-row.selected,
.launcher-row:focus-visible {
  background: var(--bg-hover);
  color: var(--fg);
  outline: none;
}
.launcher-row.is-url {
  color: var(--fg);
}
.launcher-row-icon {
  flex: none;
  color: var(--fg-muted);
}
.launcher-row-icon.is-running {
  color: var(--accent);
}
.launcher-row-title {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.launcher-row-title.mono {
  font-family: var(--font-mono, monospace);
  font-size: 12.5px;
}
.launcher-row-sub {
  flex: 0 1 130px;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 11.5px;
  color: var(--fg-subtle);
  text-align: right;
}
.launcher-row-meta {
  flex: none;
  color: var(--fg-subtle);
}
.launcher-badge {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 20px;
  height: 18px;
  padding: 0 6px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--accent) 18%, transparent);
  color: var(--accent);
  font-size: 11px;
  font-weight: 600;
}
.launcher-see-all {
  align-self: flex-start;
  padding: 4px 10px;
  border: 0;
  background: transparent;
  color: var(--fg-subtle);
  font-size: 12.5px;
  cursor: pointer;
}
.launcher-see-all:hover,
.launcher-see-all:focus-visible {
  color: var(--fg);
  outline: none;
}
.launcher-empty {
  margin: 24px 0;
  text-align: center;
  color: var(--fg-muted);
  font-size: 13px;
}
</style>
