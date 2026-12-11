<script setup lang="ts">
import { computed, nextTick, provide, ref, watch } from 'vue';
import type { BlobMetadata, LibraryBlob } from '../../core/api/types.ts';
import { pageActivityKey, usePageActivity } from '../../ui/composables/usePageActivity.ts';
import { blobUrl, linkSessionFile } from '../../core/api/endpoints.ts';
import type { StoredAttachmentReference } from '../../core/attachments.ts';
import { describeError } from '../../core/i18n/errorMessages.ts';
import { i18n } from '../../core/i18n/index.ts';
import { tr } from '../../core/i18n/tr.ts';
import { copyText } from '../../ui/clipboard.ts';
import { saveApiFile } from '../../ui/download.ts';
import { toast } from '../../ui/toast.ts';
import Icon from '../../ui/components/Icon.vue';
import Menu from '../../ui/components/Menu.vue';
import type { MenuItem } from '../../ui/menuTypes.ts';
import FileBreadcrumbBar from './FileBreadcrumbBar.vue';
import SessionBlobPreview from './SessionBlobPreview.vue';
import type { FileTabNavigation, SidebarFileData } from './sidebarTabs.ts';
import { rememberFileVisit } from './libraryQuickSwitch.ts';

const props = defineProps<{
  session: string;
  file: SidebarFileData;
  workingDirectory?: string | null;
  mobile: boolean;
  active: boolean;
  navigation?: FileTabNavigation;
}>();

const emit = defineEmits<{
  updateFile: [patch: Partial<SidebarFileData>];
  openFile: [file: SidebarFileData];
  openLibrary: [];
  mention: [files: StoredAttachmentReference[]];
}>();

const parentActive = usePageActivity();
const tabActive = computed(() => parentActive.value && props.active);
provide(pageActivityKey, tabActive);

const previewRef = ref<InstanceType<typeof SessionBlobPreview>>();
const mediaToolbar = ref<HTMLElement>();
const liveMeta = ref<BlobMetadata>();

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
const effectivePath = computed(() => previewBlob.value.local_path || props.file.localPath || null);

function onMetadata(meta: BlobMetadata) {
  liveMeta.value = meta;
  emit('updateFile', {
    name: meta.name || props.file.name,
    mime_type: meta.mime_type,
    byte_count: meta.byte_count,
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

async function selectLocalFile(path: string, name: string) {
  try {
    const owner = props.file.owner || props.session;
    const linked = await linkSessionFile(owner, path, true);
    emit('openFile', {
      owner,
      id: linked.id,
      name,
      mime_type: linked.mime_type,
      byte_count: linked.byte_count,
      linked: true,
      linked_path: path,
      localPath: path,
    });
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
  if (previewRef.value?.canCopy) {
    items.push({ key: 'copy-content', icon: 'copy', label: tr('复制全文', 'Copy content') });
  }
  if (effectivePath.value) {
    items.push({ key: 'copy-path', icon: 'link', label: tr('复制文件路径', 'Copy file path') });
  }
  items.push({ key: 'mention', icon: 'at-sign', label: tr('引用到输入框', 'Reference in input') });
  items.push({ key: 'download', icon: 'download', label: i18n.t('common.download') });
  items.push({ key: 'library', icon: 'library', label: tr('在文件库中查看', 'Open Library') });
  return items;
});

async function onMoreSelect(key: string) {
  if (key === 'copy-content') {
    const ok = await previewRef.value?.copy();
    toast(ok ? i18n.t('common.copied') : tr('无法复制内容', 'Could not copy content'), {
      tone: ok ? undefined : 'error',
    });
    return;
  }
  if (key === 'copy-path' && effectivePath.value) {
    await copyText(effectivePath.value);
    toast(i18n.t('common.copied'));
    return;
  }
  if (key === 'mention') {
    mentionCurrent();
    return;
  }
  if (key === 'download') {
    try {
      await saveApiFile(blobUrl(`${props.file.owner}/${props.file.id}`), displayName.value);
    } catch (err) {
      toast(describeError(err).message, { tone: 'error' });
    }
    return;
  }
  if (key === 'library') {
    emit('openLibrary');
  }
}
</script>

<template>
  <section class="file-tab-pane">
    <FileBreadcrumbBar
      :name="displayName"
      :mime="previewBlob.mime_type"
      :linked-path="effectivePath"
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
          :title="tr('引用到输入框', 'Reference in input')"
          :aria-label="tr('引用到输入框', 'Reference in input')"
          @click="mentionCurrent"
        >
          <Icon name="at-sign" />
        </button>
        <Menu :label="tr('文件操作', 'File actions')" :items="moreItems" align="end" @select="onMoreSelect">
          <template #trigger>
            <button type="button" class="btn ghost icon-only" :aria-label="tr('更多操作', 'More actions')">
              <Icon name="ellipsis-vertical" />
            </button>
          </template>
        </Menu>
      </template>
    </FileBreadcrumbBar>
    <div class="file-tab-body">
      <SessionBlobPreview
        ref="previewRef"
        :session="file.owner"
        :blob="previewBlob"
        :name="displayName"
        :toolbar="mediaToolbar"
        @metadata="onMetadata"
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
