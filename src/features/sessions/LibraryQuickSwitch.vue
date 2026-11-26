<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onScopeDispose, ref, watch } from 'vue';
import Modal from '../../ui/components/Modal.vue';
import Icon from '../../ui/components/Icon.vue';
import MatchText from '../../ui/components/MatchText.vue';
import { sessionBlobs } from '../../core/api/endpoints.ts';
import type { BlobPage, LibraryBlob, LibraryFolder } from '../../core/api/types.ts';
import type { EntryView } from '../../core/api/projections.ts';
import { bus } from '../../core/bus.ts';
import { tr } from '../../core/i18n/tr.ts';
import { fmtBytes } from '../../core/util/fmt.ts';
import { peekCached, writeCached } from '../../core/util/responseCache.ts';
import { attachmentNames, blobIcon, blobKind, blobName } from './libraryFiles.ts';
import { recentFiles, rememberFileVisit, shortLocalDir, type RecentFileRecord } from './libraryQuickSwitch.ts';

export interface QuickFileSelection {
  id: string;
  name: string;
  localPath?: string | null;
  linkedFolder?: string | null;
  linkedPath?: string | null;
}

interface QuickFileEntry {
  id: string;
  blob: LibraryBlob;
  name: string;
  visitedAt: number;
  folderLabel: string;
  temporary: boolean;
  linkedFolder?: string | null;
  linkedPath?: string | null;
}

const props = defineProps<{
  open: boolean;
  session: string;
  entries: EntryView[];
}>();
const emit = defineEmits<{
  close: [];
  select: [file: QuickFileSelection];
}>();

const selectedOne = ref(false);
const query = ref('');
const rows = ref<LibraryBlob[]>([]);
const folders = ref<LibraryFolder[]>([]);
const recent = ref<Record<string, RecentFileRecord>>({});
const loading = ref(false);
const failed = ref(false);
const active = ref(0);
const limit = ref(60);
const input = ref<HTMLInputElement>();
const results = ref<HTMLElement>();

const names = computed(() => attachmentNames(props.entries));
const folderPaths = computed(() => {
  const index = new Map(folders.value.map((folder) => [folder.id, folder]));
  const result = new Map<string, string>();
  for (const folder of folders.value) {
    const parts: string[] = [];
    const seen = new Set<string>();
    let item: LibraryFolder | undefined = folder;
    while (item && !seen.has(item.id)) {
      seen.add(item.id);
      parts.unshift(item.name);
      item = item.parent ? index.get(item.parent) : undefined;
    }
    result.set(folder.id, parts.join(' / '));
  }
  return result;
});

const combined = computed<QuickFileEntry[]>(() => {
  const byId = new Map<string, QuickFileEntry>();
  for (const blob of rows.value) {
    const rec = recent.value[blob.id];
    const folderLabel =
      (blob.folder ? folderPaths.value.get(blob.folder) : '') ||
      rec?.folder_label ||
      shortLocalDir(blob.local_path) ||
      '';
    byId.set(blob.id, {
      id: blob.id,
      blob,
      name: blobName(blob, names.value),
      visitedAt: rec?.visitedAt ?? 0,
      folderLabel,
      temporary: false,
      linkedFolder: rec?.linked_folder ?? null,
      linkedPath: rec?.linked_path ?? null,
    });
  }
  for (const rec of Object.values(recent.value)) {
    if (byId.has(rec.id)) continue;
    // Skip bare legacy timestamp-only records that don't have metadata unless present in rows.
    if (!rec.name && !rec.local_path && !rec.linked_path) continue;
    const synthetic: LibraryBlob = {
      id: rec.id,
      mime_type: rec.mime_type || 'application/octet-stream',
      byte_count: rec.byte_count ?? 0,
      modified_at: rec.visitedAt,
      linked: Boolean(rec.linked || rec.local_path || rec.linked_path),
      available: true,
      name: rec.name || null,
      display_name: rec.name || null,
      local_path: rec.local_path ?? null,
      visible: rec.visible ?? false,
      pinned: Boolean(rec.pinned),
      folder: rec.folder ?? null,
    };
    const linkedFolderPath = rec.linked_folder ? folderPaths.value.get(rec.linked_folder) : '';
    const linkedSubDir = rec.linked_path ? shortLocalDir('/' + rec.linked_path) : '';
    const folderLabel =
      rec.folder_label ||
      [linkedFolderPath, linkedSubDir].filter(Boolean).join(' / ') ||
      (rec.folder ? folderPaths.value.get(rec.folder) : '') ||
      shortLocalDir(rec.local_path) ||
      '';
    byId.set(rec.id, {
      id: rec.id,
      blob: synthetic,
      name: rec.name || blobName(synthetic, names.value),
      visitedAt: rec.visitedAt,
      folderLabel,
      temporary: !rec.linked_folder && rec.visible === false,
      linkedFolder: rec.linked_folder ?? null,
      linkedPath: rec.linked_path ?? null,
    });
  }
  return [...byId.values()];
});

const kindLabels = computed(() => ({
  website: tr('网页 website', 'website'),
  image: tr('图片 image', 'image'),
  video: tr('视频 video', 'video'),
  audio: tr('音频 audio', 'audio'),
  pdf: 'pdf',
  text: tr('文本 代码 text code', 'text code'),
  file: tr('文件 file', 'file'),
}));

const matches = computed(() => {
  const words = query.value.toLocaleLowerCase().trim().split(/\s+/).filter(Boolean);
  return combined.value
    .filter((entry) => {
      if (!words.length) return true;
      const kind = blobKind(entry.blob);
      const tempWord = entry.temporary ? tr('临时 temp', 'temp') : '';
      const haystack =
        `${entry.name} ${entry.blob.name ?? ''} ${entry.blob.local_path ?? ''} ${entry.linkedPath ?? ''} ${entry.folderLabel} ${entry.blob.mime_type} ${kindLabels.value[kind]} ${tempWord}`.toLocaleLowerCase();
      return words.every((word) => haystack.includes(word));
    })
    .sort(
      (a, b) =>
        b.visitedAt - a.visitedAt ||
        Number(b.blob.pinned) - Number(a.blob.pinned) ||
        b.blob.modified_at - a.blob.modified_at ||
        a.id.localeCompare(b.id),
    );
});
const visible = computed(() => matches.value.slice(0, limit.value));

type QuickFilesSnapshot = { rows: LibraryBlob[]; folders: LibraryFolder[] };
const cacheKey = (session: string) => `quick-files:${session}`;
let controller: AbortController | undefined;

async function load() {
  const session = props.session;
  if (!session) return;
  controller?.abort();
  const request = new AbortController();
  controller = request;
  loading.value = true;
  failed.value = false;
  const cached = peekCached<QuickFilesSnapshot>(cacheKey(session));
  rows.value = cached?.rows ?? [];
  folders.value = cached?.folders ?? [];
  try {
    let start = 0;
    const fresh: LibraryBlob[] = [];
    const seen = new Set<string>();
    let latestFolders: LibraryFolder[] = [];
    while (fresh.length < 1000) {
      const page: BlobPage = await sessionBlobs(session, start, {
        signal: request.signal,
        query: { include_hidden: false, limit: 200 },
      });
      if (request.signal.aborted || session !== props.session) return;
      if (page.folders) latestFolders = page.folders;
      for (const blob of page.items) {
        if (!seen.has(blob.id)) {
          seen.add(blob.id);
          fresh.push(blob);
        }
      }
      if (!cached) {
        rows.value = [...fresh];
        folders.value = latestFolders;
      }
      if (page.next == null || page.next <= start) break;
      start = page.next;
    }
    rows.value = fresh;
    folders.value = latestFolders;
    writeCached(cacheKey(session), { rows: fresh, folders: latestFolders }, { persist: false });
  } catch {
    if (!request.signal.aborted) failed.value = true;
  } finally {
    if (!request.signal.aborted) loading.value = false;
  }
}

onBeforeUnmount(
  bus.on('library.files.changed', ({ session }) => {
    if (session === props.session && props.open) void load();
  }),
);
watch(
  () => [props.open, props.session] as const,
  async ([isOpen, session]) => {
    controller?.abort();
    if (!isOpen || !session) return;
    selectedOne.value = false;
    query.value = '';
    active.value = 0;
    limit.value = 60;
    recent.value = recentFiles(session);
    void load();
    await nextTick();
    input.value?.focus();
  },
);
watch(input, (element) => element?.focus());
watch(query, () => {
  active.value = 0;
  limit.value = 60;
  results.value?.scrollTo(0, 0);
});
watch(active, async () => {
  await nextTick();
  results.value?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
});
onScopeDispose(() => controller?.abort());

function choose(entry?: QuickFileEntry) {
  if (!entry) return;
  selectedOne.value = true;
  rememberFileVisit(props.session, {
    id: entry.id,
    name: entry.name,
    mime_type: entry.blob.mime_type,
    byte_count: entry.blob.byte_count,
    local_path: entry.blob.local_path ?? null,
    folder: entry.blob.folder ?? null,
    folder_label: entry.folderLabel || null,
    linked_folder: entry.linkedFolder ?? null,
    linked_path: entry.linkedPath ?? null,
    visible: entry.blob.visible,
    linked: entry.blob.linked,
    pinned: entry.blob.pinned,
  });
  emit('select', {
    id: entry.id,
    name: entry.name,
    localPath: entry.blob.local_path ?? null,
    linkedFolder: entry.linkedFolder ?? null,
    linkedPath: entry.linkedPath ?? null,
  });
  emit('close');
}
function keyboard(event: KeyboardEvent) {
  if (event.isComposing || event.keyCode === 229) return;
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault();
    active.value = Math.max(0, Math.min(visible.value.length - 1, active.value + (event.key === 'ArrowDown' ? 1 : -1)));
  } else if (event.key === 'Enter') {
    event.preventDefault();
    choose(visible.value[active.value]);
  }
}
</script>
<template>
  <Modal
    :open="open"
    :title="tr('快速切换文件', 'Quick switch files')"
    content-class="library-quick-switch launcher"
    compact
    body-scroll="content"
    :layer="150"
    :restore-focus="!selectedOne"
    @close="emit('close')"
  >
    <template #compact-heading>
      <div class="quick-search launcher-search">
        <Icon name="search" />
        <input
          ref="input"
          v-model="query"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded="true"
          aria-controls="quick-file-results"
          :aria-activedescendant="visible[active] ? `quick-file-${visible[active].id}` : undefined"
          :aria-label="tr('搜索文件', 'Search files')"
          :placeholder="tr('搜索文件名、路径或最近查看的文件…', 'Search files, paths or recently viewed…')"
          @keydown="keyboard"
          autocomplete="off"
        />
        <button class="quick-close launcher-close" :aria-label="tr('关闭', 'Close')" @click="emit('close')">
          <Icon name="x" />
        </button>
      </div>
    </template>
    <div
      ref="results"
      id="quick-file-results"
      class="quick-results launcher-results modal-scroll-region"
      role="listbox"
      :aria-label="tr('文件', 'Files')"
      :aria-busy="loading"
    >
      <button
        v-for="(entry, index) in visible"
        :id="`quick-file-${entry.id}`"
        :key="entry.id"
        role="option"
        :aria-selected="index === active"
        tabindex="-1"
        class="quick-result launcher-row"
        @pointermove="active = index"
        @mousedown.prevent
        @click="choose(entry)"
      >
        <span class="quick-kind" :class="{ pinned: entry.blob.pinned }">
          <Icon :name="blobIcon(blobKind(entry.blob))" />
        </span>
        <strong><MatchText :text="entry.name" :query="query" /></strong>
        <Icon v-if="entry.blob.pinned" name="pin" :size="12" class="quick-pin" />
        <span v-if="entry.temporary" class="quick-badge">{{ tr('临时', 'Temp') }}</span>
        <span v-if="entry.folderLabel" class="quick-path" :title="entry.blob.local_path || entry.folderLabel">
          <MatchText :text="entry.folderLabel" :query="query" />
        </span>
        <span
          v-if="entry.blob.mime_type !== 'application/vnd.wish.website' && entry.blob.byte_count > 0"
          class="quick-size"
          >{{ fmtBytes(entry.blob.byte_count) }}</span
        >
        <span class="quick-enter launcher-key" aria-hidden="true">↵</span>
      </button>
      <div v-if="!visible.length" class="quick-empty" role="status">
        {{
          loading
            ? tr('正在加载文件…', 'Loading files…')
            : failed
              ? tr('无法加载文件', 'Unable to load files')
              : combined.length
                ? tr('没有匹配的文件', 'No matching files')
                : tr('当前会话还没有查看过的文件', 'No files viewed in this session yet')
        }}
      </div>
      <button v-if="matches.length > visible.length" class="quick-more" @click="limit += 60">
        {{ tr('显示更多', 'Show more') }}
      </button>
    </div>
    <div class="quick-footer launcher-footer">
      <span role="status">
        <button v-if="failed" class="quick-retry" @click="load">
          {{ tr('加载失败，重试', 'Loading failed. Retry') }}
        </button>
        <template v-else>{{
          query.trim()
            ? tr(`匹配 ${matches.length} / ${combined.length} 个文件`, `${matches.length} of ${combined.length} files`)
            : tr(`共 ${combined.length} 个文件`, `${combined.length} files`)
        }}</template>
      </span>
      <span class="quick-hint" aria-hidden="true">{{
        tr('↑↓ 选择 · ↵ 打开 · Esc 关闭', '↑↓ select · ↵ open · Esc close')
      }}</span>
    </div>
  </Modal>
</template>
<style scoped>
.quick-results {
  max-height: min(48dvh, 360px);
  min-height: 84px;
}
.quick-result {
  gap: 8px;
}
.quick-kind {
  flex: none;
  display: inline-flex;
  align-items: center;
  color: var(--fg-subtle);
}
.quick-kind.pinned {
  color: var(--accent);
}
.quick-pin {
  flex: none;
  color: var(--accent);
}
.quick-badge {
  flex: none;
  padding: 1px 5px;
  border-radius: 5px;
  background: var(--bg-sunken);
  color: var(--fg-subtle);
  font-size: 11px;
  line-height: 1.35;
}
.quick-result strong {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-weight: 500;
}
.quick-result strong :deep(mark),
.quick-path :deep(mark) {
  background: transparent;
  color: var(--accent);
  font-weight: 650;
}
.quick-path {
  max-width: 34%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--fg-subtle);
  font-size: 12px;
}
.quick-size {
  flex: none;
  color: var(--fg-subtle);
  font: 11px var(--mono);
  font-variant-numeric: tabular-nums;
}
.quick-empty {
  padding: 20px 12px;
  text-align: center;
  color: var(--fg-muted);
  font-size: 13px;
}
.quick-more,
.quick-retry {
  border: 0;
  background: none;
  color: var(--accent);
  font: inherit;
  cursor: pointer;
}
.quick-more {
  width: 100%;
  padding: 10px;
}
.quick-hint {
  white-space: nowrap;
}
@media (pointer: coarse) {
  .quick-result {
    min-height: 44px;
  }
}
@media (max-width: 420px) {
  .quick-path,
  .quick-hint {
    display: none;
  }
}
</style>
