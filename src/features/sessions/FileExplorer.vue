<script setup lang="ts">
import { type Ref, computed, nextTick, onBeforeUnmount, provide, ref, shallowReactive, shallowRef, watch } from 'vue';
import { useVirtualizer } from '@tanstack/vue-virtual';
import { directoriesList, linkSessionFile } from '../../core/api/endpoints.ts';
import type { DirectoryListing } from '../../core/api/types.ts';
import type { StoredAttachmentReference } from '../../core/attachments.ts';
import { describeError } from '../../core/i18n/errorMessages.ts';
import { tr } from '../../core/i18n/tr.ts';
import { copyText } from '../../ui/clipboard.ts';
import { toast } from '../../ui/toast.ts';
import { useIsMobile } from '../../ui/composables/useMedia.ts';
import { pageActivityKey } from '../../ui/composables/usePageActivity.ts';
import { useWorkspaceState } from '../../ui/composables/useWorkspaceState.ts';
import Icon from '../../ui/components/Icon.vue';
import FileTypeIcon from '../../ui/components/FileTypeIcon.vue';
import Menu from '../../ui/components/Menu.vue';
import type { SidebarFileData } from './sidebarTabs.ts';

const props = defineProps<{ session: string; workingDirectory?: string | null; active: boolean }>();
const emit = defineEmits<{
  openFile: [file: SidebarFileData, options?: { background?: boolean }];
  mention: [files: StoredAttachmentReference[]];
  mentionDirectory: [path: string];
}>();
provide(
  pageActivityKey,
  computed(() => props.active),
);
const saved = useWorkspaceState('file-explorer', () => props.session, { path: '', hidden: false });
const mobile = useIsMobile();
const current = shallowRef<DirectoryListing>();
const root = ref('');
const query = ref('');
const error = ref('');
const loading = ref(false);
const edit = ref<string>();
const address = ref<HTMLInputElement>();
const history = ref<string[]>([]);
const position = ref(-1);
const children = shallowReactive(new Map<string, string[]>());
const expanded = shallowReactive(new Set<string>());
const branches = shallowReactive(new Map<string, AbortController>());
let navigation: AbortController | undefined;
let opening: AbortController | undefined;
let awaitingWorkspace = !saved.value.path && !props.workingDirectory;
const workspace = computed(() => props.workingDirectory || '~');
const join = (base: string, name: string) =>
  base + (/[\\/]$/.test(base) ? '' : base.startsWith('/') ? '/' : '\\') + name;
const leaf = (path: string) =>
  path
    .split(path.startsWith('/') ? '/' : '\\')
    .filter(Boolean)
    .at(-1) || path;
type Row = { name: string; path: string; folder: boolean; depth: number };
function row(path: string, folder = true, depth = 0): Row {
  return { path, name: leaf(path), folder, depth };
}
const tree = computed(() => {
  const rows: Row[] = [];
  function visit(path: string, depth: number) {
    rows.push(row(path, true, depth));
    if (!expanded.has(path)) return;
    for (const name of children.get(path) ?? []) {
      if (saved.value.hidden || !name.startsWith('.') || current.value?.path === join(path, name))
        visit(join(path, name), depth + 1);
    }
  }
  if (root.value) visit(root.value, 0);
  return rows;
});
const entries = computed(() => {
  const dir = current.value;
  const term = query.value.trim().toLowerCase();
  if (!dir) return [];
  const visible = (name: string) =>
    (saved.value.hidden || term.startsWith('.') || !name.startsWith('.')) && name.toLowerCase().includes(term);
  return [
    ...dir.directories.filter(visible).map((name) => row(join(dir.path, name))),
    ...(dir.files ?? []).filter(visible).map((name) => row(join(dir.path, name), false)),
  ];
});
const pathActions = computed(() => [
  { key: 'copy', label: tr('复制路径', 'Copy path'), icon: 'copy' },
  { key: 'mention', label: tr('提及', 'Mention'), icon: 'at-sign' },
]);
const fileActions = computed(() => [
  { key: 'background', label: tr('打开', 'Open'), icon: 'plus' },
  ...pathActions.value,
]);

// Keep only the visible slice of each column mounted, including its context menus.
function column(rows: Readonly<{ value: Row[] }>, element: Ref<HTMLElement | undefined>) {
  const virtual = useVirtualizer(
    computed(() => {
      const list = rows.value;
      const height = mobile.value ? 42 : 34;
      return {
        count: list.length,
        getScrollElement: () => element.value ?? null,
        estimateSize: () => height,
        getItemKey: (i: number) => list[i].path,
        overscan: 5,
      };
    }),
  );
  const visible = computed(() =>
    virtual.value
      .getVirtualItems()
      .filter((item) => item.index < rows.value.length)
      .map((item) => ({ item, entry: rows.value[item.index] })),
  );
  function reveal(index: number) {
    if (index >= 0) virtual.value.scrollToIndex(index, { align: 'auto' });
  }
  async function move(event: KeyboardEvent) {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    const target = (event.target as HTMLElement).closest<HTMLElement>('[data-index]');
    if (!target) return;
    event.preventDefault();
    const i = Number(target.dataset.index);
    const next =
      event.key === 'Home' ? 0 : event.key === 'End' ? rows.value.length - 1 : i + (event.key === 'ArrowUp' ? -1 : 1);
    if (next < 0 || next >= rows.value.length) return;
    reveal(next);
    await nextTick();
    requestAnimationFrame(() =>
      element.value?.querySelector<HTMLElement>(`[data-index="${next}"] .explore-item`)?.focus({ preventScroll: true }),
    );
  }
  return { visible, height: computed(() => virtual.value.getTotalSize() + 'px'), reveal, move };
}
const treeEl = ref<HTMLElement>();
const listEl = ref<HTMLElement>();
const { visible: treeRows, height: treeHeight, reveal, move: moveTree } = column(tree, treeEl);
const { visible: fileRows, height: listHeight, move: moveList } = column(entries, listEl);
watch(query, () => {
  if (listEl.value) listEl.value.scrollTop = 0;
});
function abort() {
  navigation?.abort();
  opening?.abort();
  for (const controller of branches.values()) controller.abort();
  branches.clear();
  loading.value = false;
}
onBeforeUnmount(abort);
async function navigate(path: string, index?: number) {
  if (!props.active || !path) return;
  navigation?.abort();
  const controller = (navigation = new AbortController());
  loading.value = true;
  error.value = '';
  edit.value = undefined;
  try {
    const dir = await directoriesList(path, true, { signal: controller.signal });
    if (controller.signal.aborted) return;
    // Re-root for a typed path, a symlink outside the tree, or navigation above the root.
    if (!tree.value.some((node) => node.path === dir.path)) {
      for (const request of branches.values()) request.abort();
      branches.clear();
      children.clear();
      expanded.clear();
      root.value = dir.path;
    }
    branches.get(dir.path)?.abort();
    branches.delete(dir.path);
    children.set(dir.path, dir.directories);
    expanded.add(dir.path);
    if (index !== undefined) position.value = index;
    else if (dir.path !== current.value?.path) {
      history.value = [...history.value.slice(0, position.value + 1), dir.path].slice(-80);
      position.value = history.value.length - 1;
    }
    if (dir.path !== current.value?.path) {
      query.value = '';
      if (listEl.value) listEl.value.scrollTop = 0;
    }
    current.value = dir;
    saved.value.path = dir.path;
    await nextTick();
    if (!controller.signal.aborted) reveal(tree.value.findIndex((node) => node.path === dir.path));
  } catch (cause) {
    if (!controller.signal.aborted) error.value = describeError(cause).message;
  } finally {
    if (!controller.signal.aborted) loading.value = false;
  }
}
watch(
  () => [props.active, props.workingDirectory] as const,
  ([active, cwd]) => {
    if (!active) return abort();
    if (awaitingWorkspace && cwd && history.value.length <= 1 && !query.value) {
      awaitingWorkspace = false;
      void navigate(cwd);
    } else if (!current.value) void navigate(saved.value.path || workspace.value);
  },
  { immediate: true },
);
async function toggle(path: string) {
  if (expanded.delete(path)) return;
  if (children.has(path)) {
    expanded.add(path);
    return;
  }
  if (branches.has(path)) return;
  const controller = new AbortController();
  branches.set(path, controller);
  try {
    const dir = await directoriesList(path, false, { signal: controller.signal });
    if (controller.signal.aborted) return;
    children.set(path, dir.directories);
    expanded.add(path);
  } catch (cause) {
    if (!controller.signal.aborted) toast(describeError(cause).message, { tone: 'error' });
  } finally {
    if (branches.get(path) === controller) branches.delete(path);
  }
}
function editPath() {
  edit.value = current.value?.path || workspace.value;
  void nextTick(() => {
    address.value?.focus();
    address.value?.select();
  });
}
async function action(key: string, entry: Row) {
  if (key === 'copy') {
    if (await copyText(entry.path)) toast(tr('已复制路径', 'Path copied'));
    return;
  }
  if (entry.folder) {
    if (key === 'mention') emit('mentionDirectory', entry.path);
    else void navigate(entry.path);
    return;
  }
  opening?.abort();
  const controller = (opening = new AbortController());
  try {
    const file = await linkSessionFile(props.session, entry.path, true, { signal: controller.signal });
    if (controller.signal.aborted) return;
    const owner = props.session;
    if (key === 'mention')
      emit('mention', [{ owner, id: file.id, name: entry.name, mime: file.mime_type, size: file.byte_count }]);
    else
      emit(
        'openFile',
        {
          owner,
          id: file.id,
          name: entry.name,
          mime_type: file.mime_type,
          byte_count: file.byte_count,
          linked: true,
          visible: false,
          linked_path: entry.path,
          localPath: entry.path,
        },
        { background: key === 'background' },
      );
  } catch (cause) {
    if (!controller.signal.aborted) toast(describeError(cause).message, { tone: 'error' });
  }
}
</script>
<template>
  <section class="file-explorer">
    <div class="explore-bar">
      <button
        :disabled="position <= 0"
        :aria-label="tr('后退', 'Back')"
        @click="navigate(history[position - 1], position - 1)"
      >
        <Icon name="chevron-left" />
      </button>
      <button
        :disabled="position + 1 >= history.length"
        :aria-label="tr('前进', 'Forward')"
        @click="navigate(history[position + 1], position + 1)"
      >
        <Icon name="chevron-right" />
      </button>
      <button
        :disabled="!current?.parent"
        :aria-label="tr('上级目录', 'Parent folder')"
        @click="current?.parent && navigate(current.parent)"
      >
        <Icon name="arrow-up" />
      </button>
      <input
        v-if="edit !== undefined"
        ref="address"
        v-model="edit"
        class="address"
        :aria-label="tr('目录路径', 'Directory path')"
        spellcheck="false"
        autocapitalize="none"
        @keydown.enter.prevent="navigate(edit)"
        @keydown.esc.stop="edit = undefined"
        @blur="edit = undefined"
      />
      <Menu v-else context :items="pathActions" @select="action($event, row(current?.path || workspace))">
        <button class="address" :title="current?.path || workspace" @click="editPath">
          <bdi>{{ current?.path || workspace }}</bdi>
        </button>
      </Menu>
      <button :aria-label="tr('刷新', 'Refresh')" @click="navigate(current?.path || workspace)">
        <Icon name="refresh-cw" :class="{ spin: loading }" />
      </button>
    </div>
    <div class="explore-bar">
      <button
        :aria-label="tr('工作目录', 'Working directory')"
        :title="tr('工作目录', 'Working directory')"
        @click="navigate(workspace)"
      >
        <Icon name="briefcase" />
      </button>
      <button
        :aria-label="tr('主目录', 'Home directory')"
        :title="tr('主目录', 'Home directory')"
        @click="navigate('~')"
      >
        <Icon name="house" />
      </button>
      <label class="filter"
        ><Icon name="search" /><input
          v-model="query"
          :placeholder="tr('筛选当前目录', 'Filter folder')"
          :aria-label="tr('筛选当前目录', 'Filter folder')"
          spellcheck="false"
          @keydown.esc.stop="query = ''"
      /></label>
      <button
        :aria-label="tr('显示隐藏文件', 'Show hidden files')"
        :title="tr('显示隐藏文件', 'Show hidden files')"
        :aria-pressed="saved.hidden"
        @click="saved.hidden = !saved.hidden"
      >
        <Icon :name="saved.hidden ? 'eye' : 'eye-off'" />
      </button>
    </div>
    <p v-if="error" role="alert" class="explore-error">{{ error }}</p>
    <div class="explore-columns" :aria-busy="loading">
      <nav ref="treeEl" class="explore-tree" :aria-label="tr('目录树', 'Folder tree')" @keydown="moveTree">
        <div :style="{ height: treeHeight }">
          <Menu
            v-for="{ entry, item } in treeRows"
            :key="entry.path"
            context
            :items="pathActions"
            @select="action($event, entry)"
          >
            <div
              class="explore-line"
              :class="{ selected: current?.path === entry.path }"
              :data-index="item.index"
              :style="{
                top: item.start + 'px',
                height: item.size + 'px',
                paddingLeft: Math.min(entry.depth * 11, 48) + 'px',
              }"
            >
              <button
                class="explore-expand"
                :aria-label="entry.name"
                :aria-expanded="expanded.has(entry.path)"
                @click="toggle(entry.path)"
              >
                <Icon
                  :name="
                    branches.has(entry.path)
                      ? 'loader-circle'
                      : expanded.has(entry.path)
                        ? 'chevron-down'
                        : 'chevron-right'
                  "
                  :class="{ spin: branches.has(entry.path) }"
                  :size="13"
                />
              </button>
              <button
                data-workspace-item
                class="explore-item"
                :aria-current="current?.path === entry.path ? 'location' : undefined"
                :title="entry.path"
                @click="navigate(entry.path)"
              >
                <FileTypeIcon folder :open="expanded.has(entry.path)" :name="entry.name" /><span>{{ entry.name }}</span>
              </button>
            </div>
          </Menu>
        </div>
      </nav>
      <div ref="listEl" class="explore-list" @keydown="moveList">
        <div :style="{ height: listHeight }">
          <Menu
            v-for="{ entry, item } in fileRows"
            :key="entry.path"
            context
            :items="entry.folder ? pathActions : fileActions"
            @select="action($event, entry)"
          >
            <div
              class="explore-line"
              :data-index="item.index"
              :style="{ top: item.start + 'px', height: item.size + 'px' }"
            >
              <button
                data-workspace-item
                class="explore-item"
                :title="entry.path"
                @click="action($event.ctrlKey || $event.metaKey ? 'background' : 'open', entry)"
                @auxclick.middle.prevent="action('background', entry)"
              >
                <FileTypeIcon :folder="entry.folder" :name="entry.name" /><span>{{ entry.name }}</span
                ><Icon v-if="entry.folder" name="chevron-right" :size="13" />
              </button>
            </div>
          </Menu>
        </div>
        <p v-if="!loading && current && !entries.length">
          {{ query ? tr('没有匹配项', 'No matches') : tr('空目录', 'Empty folder') }}
        </p>
      </div>
    </div>
  </section>
</template>
<style scoped>
.file-explorer {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-height: 0;
  min-width: 0;
  font-size: 13px;
  container-type: inline-size;
}
.explore-bar {
  display: flex;
  align-items: center;
  padding: 6px 9px 0;
  gap: 2px;
}
.explore-bar + .explore-bar {
  padding-bottom: 9px;
}
button {
  display: flex;
  align-items: center;
  justify-content: center;
  border: none;
  background: transparent;
  color: var(--fg-muted);
  padding: 0;
  cursor: pointer;
  border-radius: 7px;
}
button:disabled {
  cursor: default;
  opacity: 0.35;
}
.explore-bar > button:not(.address) {
  flex: none;
  width: 30px;
  height: 32px;
}
.explore-bar .icon {
  width: 16px;
  height: 16px;
}
.address,
.filter {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 6px;
  height: 32px;
  padding: 0 9px;
  background: var(--bg-hover);
  border: 1px solid transparent;
  border-radius: 8px;
  color: var(--fg);
  font-size: 13px;
}
.address {
  justify-content: flex-end;
  direction: rtl;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  display: block;
  text-align: left;
}
input.address {
  direction: ltr;
}
.filter {
  margin-left: 6px;
  color: var(--fg-subtle);
}
.filter input {
  min-width: 0;
  width: 100%;
  background: none;
  color: var(--fg);
  border: 0;
  outline: none;
  font: inherit;
}
.filter:focus-within,
input.address:focus {
  outline: none;
  border-color: var(--accent);
}
.explore-columns {
  display: grid;
  grid-template-columns: minmax(0, 38fr) minmax(0, 62fr);
  flex: 1;
  min-height: 0;
  border-top: 1px solid var(--line);
}
.explore-tree,
.explore-list {
  min-width: 0;
  overflow: auto;
  overscroll-behavior: contain;
  padding: 5px;
}
.explore-tree {
  border-right: 1px solid var(--line);
}
.explore-tree > div,
.explore-list > div {
  position: relative;
}
.explore-line {
  position: absolute;
  left: 0;
  right: 0;
  display: flex;
  align-items: stretch;
  border-radius: 7px;
}
.explore-line.selected,
.explore-bar button[aria-pressed='true'] {
  background: var(--accent-soft);
  color: var(--accent);
}
.explore-line.selected button {
  color: inherit;
  --file-icon-color: currentColor;
}
.explore-expand {
  flex: none;
  width: 21px;
  color: var(--fg-subtle);
}
.explore-item {
  flex: 1;
  min-width: 0;
  justify-content: flex-start;
  gap: 7px;
  padding-right: 6px;
  color: var(--fg);
  font: inherit;
}
.explore-list .explore-item {
  padding-left: 8px;
}
.explore-item span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.explore-item > .icon {
  margin-left: auto;
  color: var(--fg-subtle);
}
.explore-line[data-state='open'] {
  background: var(--bg-active);
}
p {
  font-size: 13px;
  color: var(--fg-subtle);
  margin: 14px;
  text-align: center;
  overflow-wrap: anywhere;
}
p.explore-error {
  margin: 0 12px 8px;
  color: var(--danger);
  text-align: left;
}
@media (hover: hover) {
  .explore-bar button:hover:not(:disabled),
  .explore-line:not(.selected):hover,
  .explore-expand:hover {
    background: var(--bg-hover);
  }
}
@media (max-width: 899px) {
  .explore-bar > button:not(.address) {
    height: 36px;
    width: 33px;
  }
  .explore-expand {
    width: 25px;
  }
  .filter input,
  input.address {
    font-size: 16px;
  }
}
@container (max-width:405px) {
  .explore-tree :deep(.nf-file-icon) {
    display: none;
  }
  .explore-tree {
    padding-inline: 2px;
  }
  .explore-list {
    padding-inline: 3px;
  }
}
</style>
