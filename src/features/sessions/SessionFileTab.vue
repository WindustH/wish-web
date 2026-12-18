<script setup lang="ts">
import { computed, nextTick, provide, ref, watch } from 'vue';
import type { BlobMetadata, LibraryBlob } from '../../core/api/types.ts';
import { pageActivityKey, usePageActivity } from '../../ui/composables/usePageActivity.ts';
import { blobUrl, linkSessionFile, updateBlobLibrary } from '../../core/api/endpoints.ts';
import type { StoredAttachmentReference } from '../../core/attachments.ts';
import { bus } from '../../core/bus.ts';
import { describeError } from '../../core/i18n/errorMessages.ts';
import { tr } from '../../core/i18n/tr.ts';
import { prefs } from '../../core/state/prefsSlice.ts';
import { copyText } from '../../ui/clipboard.ts';
import { saveApiFile } from '../../ui/download.ts';
import { toast } from '../../ui/toast.ts';
import Icon from '../../ui/components/Icon.vue';
import Menu from '../../ui/components/Menu.vue';
import type { MenuItem } from '../../ui/menuTypes.ts';
import FileBreadcrumbBar from './FileBreadcrumbBar.vue';
import SessionBlobPreview from './SessionBlobPreview.vue';
import { fileTabLabel, type FileTabNavigation, type SidebarFileData } from './sidebarTabs.ts';
import { rememberFileVisit } from './libraryQuickSwitch.ts';

const props = defineProps<{
  session: string;
  elicitEnabled?: boolean;
  headerActions?: HTMLElement;
  file: SidebarFileData;
  workingDirectory?: string | null;
  mobile: boolean;
  active: boolean;
  navigation?: FileTabNavigation;
}>();

const emit = defineEmits<{
  updateFile: [patch: Partial<SidebarFileData>];
  openFile: [file: SidebarFileData, options?: { background?: boolean }];
  openLibrary: [];
  mention: [files: StoredAttachmentReference[]];
}>();

const parentActive = usePageActivity();
const tabActive = computed(() => parentActive.value && props.active);
provide(pageActivityKey, tabActive);

const previewRef = ref<InstanceType<typeof SessionBlobPreview>>();
// The mobile sheet already displays the document title. Move just the file
// menu to its action slot and keep the preview mounted while tabs switch.
const menuHost = computed(() => (props.mobile && previewRef.value?.isElicit ? props.headerActions : undefined));
const mediaToolbar = ref<HTMLElement>();
const liveMeta = ref<BlobMetadata>();
const updatingVisibility = ref(false);

const previewBlob = computed<LibraryBlob & { version?: string }>(() => ({
  id: props.file.id,
  name: liveMeta.value?.name || props.file.name,
  mime_type: liveMeta.value?.mime_type || props.file.mime_type || 'application/octet-stream',
  byte_count: liveMeta.value?.byte_count ?? props.file.byte_count ?? 0,
  modified_at: 0,
  linked: props.file.linked,
  local_path: props.file.linked_path ?? props.file.localPath ?? null,
  version: liveMeta.value?.version,
}));

const displayName = computed(() => previewBlob.value.name || props.file.name || props.file.id);
const documentTitle = ref<string>();
function onDocumentTitle(title: string) {
  documentTitle.value = title;
  if (props.file.elicitTitle !== title) emit('updateFile', { elicitTitle: title });
}
const effectivePath = computed(() => previewBlob.value.local_path || props.file.localPath || null);
const isVisibleInLibrary = computed(() => (liveMeta.value?.visible ?? props.file.visible) !== false);

function onMetadata(meta: BlobMetadata) {
  liveMeta.value = meta;
  emit('updateFile', {
    name: meta.name || props.file.name,
    mime_type: meta.mime_type,
    byte_count: meta.byte_count,
    visible: meta.visible,
  });
  rememberFileVisit(props.file.owner, {
    id: props.file.id,
    name: meta.name || props.file.name,
    mime_type: meta.mime_type,
    byte_count: meta.byte_count,
    local_path: effectivePath.value,
    linked_folder: props.file.linkedFolder ?? null,
    linked_path: props.file.linkedPath ?? null,
    linked: props.file.linked,
    visible: meta.visible,
  });
}

watch(
  () => props.navigation?.request,
  async () => {
    const nav = props.navigation;
    if (!nav) return;
    await nextTick();
    if (nav.focusReference) {
      previewRef.value?.locate(nav.focusReference);
    } else if (nav.location) {
      previewRef.value?.locateFile(nav.location, nav.view);
    }
  },
  { immediate: true, flush: 'post' },
);

async function selectLocalFile(path: string, name: string, background = false) {
  try {
    const owner = props.file.owner || props.session;
    const linked = await linkSessionFile(owner, path, true);
    emit(
      'openFile',
      {
        owner,
        id: linked.id,
        name,
        mime_type: linked.mime_type,
        byte_count: linked.byte_count,
        visible: false,
        linked: true,
        linked_path: path,
        localPath: path,
      },
      background ? { background: true } : undefined,
    );
  } catch (err) {
    toast(describeError(err).message, { tone: 'error' });
  }
}

function mentionCurrent() {
  emit('mention', [
    {
      owner: props.file.owner,
      id: props.file.id,
      name: displayName.value,
      mime: previewBlob.value.mime_type,
      size: previewBlob.value.byte_count,
    },
  ]);
}

const moreItems = computed<MenuItem[]>(() => {
  const items: MenuItem[] = [];
  if (previewRef.value?.jsonAction) items.push(previewRef.value.jsonAction);
  if (previewRef.value?.canCopy) {
    items.push({ key: 'copy-content', icon: 'copy', label: tr('复制全文', 'Copy content') });
  }
  if (previewRef.value?.canWrap) {
    items.push({
      key: 'wrap',
      icon: 'wrap-text',
      label: tr('自动换行', 'Wrap lines'),
      checked: prefs.sourceWrap.value,
    });
  }
  if (effectivePath.value) {
    items.push({ key: 'copy-path', icon: 'link', label: tr('复制文件路径', 'Copy file path') });
  }
  if (props.mobile) {
    items.push({ key: 'mention', icon: 'at-sign', label: tr('提及', 'Mention') });
  }
  items.push({
    key: 'toggle-visible',
    icon: isVisibleInLibrary.value ? 'eye-off' : 'eye',
    label: isVisibleInLibrary.value ? tr('从库中隐藏', 'Hide from Library') : tr('在文件库中显示', 'Show in Library'),
    disabled: updatingVisibility.value,
  });
  if (previewBlob.value.mime_type !== 'application/vnd.wish.website') {
    items.push({ key: 'download', icon: 'download', label: tr('下载', 'Download') });
  }
  return items;
});

async function onMoreSelect(key: string) {
  if (key === 'raw-json') return previewRef.value?.showJson();
  if (key === 'copy-content') {
    const ok = await previewRef.value?.copy();
    toast(ok ? tr('已复制', 'Copied') : tr('无法复制内容', 'Could not copy content'), {
      tone: ok ? undefined : 'error',
    });
    return;
  }
  if (key === 'wrap') {
    prefs.setSourceWrap(!prefs.sourceWrap.value);
    return;
  }
  if (key === 'copy-path' && effectivePath.value) {
    await copyText(effectivePath.value);
    toast(tr('已复制', 'Copied'));
    return;
  }
  if (key === 'mention') {
    mentionCurrent();
    return;
  }
  if (key === 'toggle-visible') {
    if (updatingVisibility.value) return;
    updatingVisibility.value = true;
    const nextVisible = !isVisibleInLibrary.value;
    try {
      const updated = await updateBlobLibrary(`${props.file.owner}/${props.file.id}`, { visible: nextVisible });
      if (liveMeta.value) liveMeta.value = { ...liveMeta.value, visible: updated.visible };
      emit('updateFile', { visible: updated.visible });
      rememberFileVisit(props.file.owner, {
        id: props.file.id,
        name: displayName.value,
        mime_type: previewBlob.value.mime_type,
        byte_count: previewBlob.value.byte_count,
        local_path: effectivePath.value,
        linked_folder: props.file.linkedFolder ?? null,
        linked_path: props.file.linkedPath ?? null,
        linked: props.file.linked,
        visible: updated.visible,
      });
      bus.emit('library.files.changed', { session: props.file.owner });
      toast(
        updated.visible === false
          ? tr('已从文件库隐藏', 'Hidden from Library')
          : tr('已在文件库中显示', 'Shown in Library'),
      );
    } catch (err) {
      toast(describeError(err).message, { tone: 'error' });
    } finally {
      updatingVisibility.value = false;
    }
    return;
  }
  if (key === 'download') {
    try {
      await saveApiFile(blobUrl(`${props.file.owner}/${props.file.id}`), displayName.value, {
        size: previewBlob.value.byte_count,
      });
    } catch (err) {
      toast(describeError(err).message, { tone: 'error' });
    }
  }
}
</script>

<template>
  <section class="file-tab-pane">
    <FileBreadcrumbBar
      v-show="!menuHost"
      :name="previewRef?.isElicit ? documentTitle || fileTabLabel(file, displayName) : displayName"
      :mime="previewBlob.mime_type"
      :linked-path="previewRef?.isElicit ? null : effectivePath"
      :working-directory="workingDirectory"
      :folder-name="file.folderName"
      :mobile="mobile"
      @select-local-file="selectLocalFile"
      @open-library="emit('openLibrary')"
    >
      <template #actions>
        <div ref="mediaToolbar" class="file-tab-media-tools" />
        <button
          type="button"
          class="btn ghost icon-only"
          v-if="!previewRef?.isElicit"
          :disabled="previewRef?.loading"
          :title="tr('刷新', 'Refresh')"
          :aria-label="tr('刷新', 'Refresh')"
          @click="previewRef?.refresh()"
        >
          <Icon name="refresh-cw" :class="{ spin: previewRef?.loading }" />
        </button>
        <button
          v-if="!mobile"
          type="button"
          class="btn ghost icon-only"
          :title="tr('提及', 'Mention')"
          :aria-label="tr('提及', 'Mention')"
          @click="mentionCurrent"
        >
          <Icon name="at-sign" />
        </button>
        <Teleport :to="menuHost || 'body'" :disabled="!menuHost">
          <Menu :label="tr('文件操作', 'File actions')" :items="moreItems" align="end" @select="onMoreSelect">
            <template #trigger>
              <button type="button" class="btn ghost icon-only" :aria-label="tr('更多操作', 'More actions')">
                <Icon name="ellipsis-vertical" />
              </button>
            </template>
          </Menu>
        </Teleport>
      </template>
    </FileBreadcrumbBar>
    <div class="file-tab-body">
      <SessionBlobPreview
        :elicit-enabled="elicitEnabled && file.owner === session"
        ref="previewRef"
        :session="file.owner"
        :blob="previewBlob"
        :name="displayName"
        :toolbar="mediaToolbar"
        @metadata="onMetadata"
        @document-title="onDocumentTitle"
      />
    </div>
  </section>
</template>

<style scoped>
.file-tab-pane {
  flex: 1;
  min-height: 0;
  min-width: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.file-tab-media-tools {
  display: inline-flex;
  align-items: center;
  gap: 2px;
}
.file-tab-media-tools:not(:empty)::after {
  content: '';
  width: 1px;
  height: 16px;
  margin: 0 3px;
  background: var(--line);
}
.file-tab-body {
  flex: 1;
  min-height: 0;
  min-width: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
</style>
