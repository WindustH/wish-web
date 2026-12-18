<script setup lang="ts">
import type { SessionPanel } from './sidebarViews.ts';
import type { SidebarFileData } from './sidebarTabs.ts';
import LibraryWebsiteDialog from './LibraryWebsiteDialog.vue';
import { bus } from '../../core/bus.ts';
import type { LibraryTarget } from './libraryTarget.ts';
import {
  forgetFileVisit,
  rememberFileVisit,
  shortLocalDir,
  updateRecentFile,
  updateRecentFiles,
} from './libraryQuickSwitch.ts';
import { useShortcutHint } from '../../ui/composables/useShortcutHint.ts';
import { tr } from '../../core/i18n/tr.ts';
import { useWorkspaceState } from '../../ui/composables/useWorkspaceState.ts';
import { useVirtualGrid } from '../../ui/composables/useVirtualGrid.ts';
import { computed, nextTick, onBeforeUnmount, provide, ref, shallowRef, useId, watch } from 'vue';
import {
  directoriesList,
  linkSessionFile,
  sessionBlobs,
  openLinkedFolderFile,
  renameLinkedFolderChild,
  blobUrl,
  uploadSessionBlob,
  linkLibraryPath,
  blobMetadata,
  updateBlobLibrary,
  moveLibraryItems,
  batchLibraryItems,
  MAX_BATCH_IDS,
  type BatchFailure,
  type LibraryBatchAction,
} from '../../core/api/endpoints.ts';
import type {
  DirectoryListing,
  LibraryBlob,
  LibraryBookmark,
  LibraryFolder,
  LinkedFolderChild,
} from '../../core/api/types.ts';
import type { StoredAttachmentReference } from '../../core/attachments.ts';
import type { EntryView } from '../../core/api/projections.ts';
import { i18n } from '../../core/i18n/index.ts';
import { describeError } from '../../core/i18n/errorMessages.ts';
import { elicitPathId } from '../../domain/media/fileKind.ts';
import { ApiError, post } from '../../core/api/client.ts';
import { mapConcurrent } from '../../core/util/mapConcurrent.ts';
import { fmtBytes, fmtDateTime } from '../../core/util/fmt.ts';
import { randomUuid as requestId } from '../../platform/uuid.ts';
import { useVisitHistory } from '../../ui/composables/useVisitHistory.ts';
import { useBackLayer } from '../../ui/composables/useBackLayer.ts';
import { pageActivityKey, usePageActivity } from '../../ui/composables/usePageActivity.ts';
import { saveApiFile } from '../../ui/download.ts';
import InlineImagePreview from '../../domain/media/InlineImagePreview.vue';
import { fileMentionKey, useFileMention } from '../../domain/references/useFileMention.ts';
import { inlineImageKey, type InlineImage } from '../../domain/media/useOpenImage.ts';
import Menu from '../../ui/components/Menu.vue';
import type { MenuItem } from '../../ui/menuTypes.ts';
import DirectoryPicker from '../../ui/components/DirectoryPicker.vue';
import Modal from '../../ui/components/Modal.vue';
import LibraryThumbnail from '../../domain/media/LibraryThumbnail.vue';
import LibraryDocumentThumbnail from '../../domain/media/LibraryDocumentThumbnail.vue';
import LibraryFolderThumbnail from './LibraryFolderThumbnail.vue';
import { platform } from '../../platform/index.ts';
import { prefs } from '../../core/state/prefsSlice.ts';
import { cfg } from '../../core/config.ts';
import { toast } from '../../ui/toast.ts';
import Icon from '../../ui/components/Icon.vue';
import FileTypeIcon from '../../ui/components/FileTypeIcon.vue';
import { nerdFileIcon, nerdFolderIcon } from '../../ui/nerdFileIcons.ts';
import SessionBlobPreview from './SessionBlobPreview.vue';
import { attachmentNames, blobKind, blobIcon, blobName, type BlobKind } from './libraryFiles.ts';
import LibraryRenameDialog from './LibraryRenameDialog.vue';
import LibraryLinkedFolder from './LibraryLinkedFolder.vue';
import { useLibraryBookmarks } from './useLibraryBookmarks.ts';
import LibraryFolderDialog from './LibraryFolderDialog.vue';
import LibraryCleanupDialog from './LibraryCleanupDialog.vue';
import { folderTrail, type LibraryFolderAction } from './libraryFolders.ts';
import { useListDrag } from './useListDrag.ts';
import { useTouchRangeSelection } from './useTouchRangeSelection.ts';

const inlineImage = shallowRef<InlineImage>();
const previewRef = ref<InstanceType<typeof SessionBlobPreview>>();
const mediaToolbar = ref<HTMLElement>();
const localTrail = ref<DirectoryListing[]>([]);
const localDirectory = computed(() => localTrail.value.at(-1));
let opening = 0;
async function openLocalChild(name: string, directory: boolean) {
  const parent = localDirectory.value;
  if (!parent) return;
  const separator = parent.path.startsWith('/') ? '/' : '\\';
  const path = parent.path.endsWith(separator) ? parent.path + name : parent.path + separator + name;
  const request = ++opening;
  try {
    if (directory) {
      const listing = await directoriesList(path, true);
      if (opening === request && active.value && localDirectory.value === parent)
        navigate(() => localTrail.value.push(listing));
    } else {
      const owner = props.session;
      const blob = await linkSessionFile(owner, path, true);
      if (opening === request && active.value && localDirectory.value === parent && props.session === owner)
        await openTarget({ owner, id: blob.id, name }, request);
    }
  } catch (cause) {
    if (opening === request && active.value) toast(describeError(cause).message, { tone: 'error' });
  }
}
async function openTarget(
  target: LibraryTarget['target'],
  childRequest?: number,
  view?: 'image',
  withinVisit = childRequest !== undefined,
) {
  const enter = (change: () => void) => (withinVisit ? navigate(change) : change());
  const { owner } = target;
  if ('image' in target) {
    if (owner !== props.session) return;
    opening++;
    enter(() => {
      stopSelecting();
      selectBlob(null);
      localTrail.value = [];
      inlineImage.value = target.image;
    });
    return;
  }
  if ('directory' in target) {
    if (owner !== props.session) return;
    opening++;
    enter(() => {
      stopSelecting();
      selectBlob(null);
      localTrail.value = [target.directory];
    });
    return;
  }
  const { id, name } = target;
  if (!id || owner !== props.session) return;
  const request = childRequest ?? ++opening;
  let blob;
  try {
    blob = await blobMetadata(`${owner}/${id}`);
  } catch (cause) {
    if (cause instanceof ApiError && cause.status === 404) {
      if (target.linkedFolder && target.linkedPath) {
        const reopened = await openLinkedFolderFile(owner, target.linkedFolder, target.linkedPath);
        blob = await blobMetadata(`${owner}/${reopened.id}`);
      } else if (target.localPath) {
        const relinked = await linkSessionFile(owner, target.localPath, true);
        blob = await blobMetadata(`${owner}/${relinked.id}`);
      } else {
        forgetFileVisit(owner, id);
        throw cause;
      }
    } else {
      throw cause;
    }
  }
  if (request !== opening || owner !== props.session) return;
  enter(() => {
    if (childRequest === undefined) localTrail.value = [];
    if (name) uploadedNames.value.set(blob.id, name);
    selectBlob(
      { ...blob, modified_at: 0 },
      target.linkedFolder && target.linkedPath
        ? { linkedFolder: target.linkedFolder, linkedPath: target.linkedPath }
        : undefined,
    );
    if (target.linkedFolder && target.linkedPath) {
      linkedSelection.value = { folder: target.linkedFolder, path: target.linkedPath };
    }
  });
  await nextTick();
  if (request !== opening || owner !== props.session) return;
  previewRef.value?.locateFile(target, view);
}

const linkFormId = useId();
const props = defineProps<{
  session: string;
  mobile: boolean;
  open: boolean;
  embedded?: boolean;
  headerActions?: HTMLElement;
  showHeaderActions?: boolean;
  entries: EntryView[];
  libraryRevision: number;
  pendingTarget?: LibraryTarget;
  elicitEnabled?: boolean;
}>();
const usesHostHeaderActions = computed(
  () => !!props.headerActions && !selected.value && !inlineImage.value && !localDirectory.value,
);
const emit = defineEmits<{
  close: [];
  navigate: [view: SessionPanel];
  targetHandled: [request: number];
  mention: [files: StoredAttachmentReference[]];
  openFileTab: [file: SidebarFileData, options?: { background?: boolean }];
}>();
const items = ref<LibraryBlob[]>([]),
  selected = ref<LibraryBlob | null>(null);
const next = ref<number | null>(null),
  total = ref(0),
  loading = ref(false),
  error = ref('');
type BlobEdit = { owner: string; value: Partial<LibraryBlob> | null };
const blobEdits = shallowRef(new Map<string, BlobEdit>());
function setBlobEdits(ids: string[], owner: string, value: BlobEdit['value']) {
  const edits = new Map<string, BlobEdit>();
  const map = new Map(blobEdits.value);
  for (const id of ids) {
    const edit = { owner, value };
    edits.set(id, edit);
    map.set(id, edit);
  }
  blobEdits.value = map;
  return () => {
    let changed = false;
    const next = new Map(blobEdits.value);
    for (const [id, edit] of edits) {
      if (next.get(id) === edit) {
        next.delete(id);
        changed = true;
      }
    }
    if (changed) blobEdits.value = next;
  };
}
function setBlobEdit(id: string, owner: string, value: BlobEdit['value']) {
  return setBlobEdits([id], owner, value);
}
function inFolder(blob: LibraryBlob) {
  return (blob.folder ?? null) === folder.value && (includeHidden.value || blob.visible !== false);
}
function applyCatalogChanges(owner: string, changes: Map<string, BlobEdit['value']>) {
  if (owner !== props.session || !changes.size) return;
  controller?.abort();
  const kept: LibraryBlob[] = [];
  let pinsChanged = false;
  for (const item of items.value) {
    const patch = changes.get(item.id);
    if (patch === undefined) {
      kept.push(item);
    } else if (patch) {
      const updated = { ...item, ...patch };
      if (inFolder(updated)) {
        kept.push(updated);
        if (updated.pinned !== item.pinned) pinsChanged = true;
      }
    }
  }
  if (pinsChanged) kept.sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || b.modified_at - a.modified_at);
  const removed = items.value.length - kept.length;
  if (next.value !== null) next.value = Math.max(0, next.value - removed);
  total.value = Math.max(0, total.value - removed);
  items.value = kept;
  const preview = selected.value;
  const patch = preview && changes.get(preview.id);
  if (preview && patch) selected.value = { ...preview, ...patch };
}

function applyLibraryActions(owner: string, changes: Map<string, BlobEdit['value']>) {
  applyCatalogChanges(owner, changes);
  updateRecentFiles(
    owner,
    Array.from(changes, ([id, patch]) => {
      if (!patch) return [id, null] as const;
      const name = patch.display_name || patch.name;
      return [id, { visible: patch.visible, pinned: patch.pinned, ...(name && { name }) }] as const;
    }),
  );
}
const saved = useWorkspaceState('library', () => props.session, {
  filter: 'all',
  selected: '',
  name: '',
  scroll: 0,
  loaded: 0,
  folder: '',
});
const folder = computed(() => saved.value.folder || null);
const folders = ref<LibraryFolder[]>([]);
const folderAction = ref<LibraryFolderAction>();
const linkedFolder = computed(() => folders.value.find((item) => item.id === folder.value && item.linked_path));
const linkedLocation = useWorkspaceState('linked-folder', () => `${props.session}/${folder.value ?? ''}`, { path: '' });
const linkedRevision = ref(0);
const renameTarget = ref<LibraryBlob>();
const linkedSelection = ref<{ folder: string; path: string }>();
let linkedOpenController: AbortController | undefined;
async function renameFile(name: string, signal: AbortSignal) {
  const blob = renameTarget.value;
  if (!blob) return;
  const owner = props.session;
  const child = selected.value?.id === blob.id ? linkedSelection.value : undefined;
  if (child) {
    await renameLinkedFolderChild(owner, child.folder, child.path, name, { signal });
    linkedRevision.value++;
  }
  if (signal.aborted || owner !== props.session) return;
  const previous = selected.value?.id === blob.id ? selected.value : null;
  const clear = setBlobEdit(blob.id, owner, { display_name: name });
  updating.value.add(blob.id);
  if (previous) selected.value = { ...previous, display_name: name };
  void updateBlobLibrary(`${owner}/${blob.id}`, { display_name: name })
    .then((state) => {
      applyCatalogChanges(owner, new Map([[blob.id, state]]));
      updateRecentFile(owner, blob.id, { name: state.display_name || state.name || name });
    })
    .catch((cause) => {
      if (previous && owner === props.session && selected.value?.id === blob.id) selected.value = previous;
      toast(describeError(cause).message, { tone: 'error' });
    })
    .finally(() => {
      clear();
      updating.value.delete(blob.id);
    });
}
async function openLinkedChild(child: LinkedFolderChild, options?: { background?: boolean }) {
  const folderId = linkedFolder.value?.id;
  if (!folderId) return;
  const background = Boolean(options?.background && props.embedded);
  const request = background ? opening : ++opening;
  const owner = props.session;
  let controller: AbortController;
  if (background) {
    controller = new AbortController();
  } else {
    linkedOpenController?.abort();
    controller = new AbortController();
    linkedOpenController = controller;
  }
  try {
    const opts = { signal: controller.signal };
    const blob = await openLinkedFolderFile(owner, folderId, child.path, opts);
    const metadata = await blobMetadata(`${owner}/${blob.id}`, opts);
    if (
      controller.signal.aborted ||
      (!background && request !== opening) ||
      props.session !== owner ||
      folder.value !== folderId ||
      !active.value
    )
      return;
    const childDir = shortLocalDir('/' + child.path);
    const folderLabel = [linkedFolder.value?.name, childDir].filter(Boolean).join(' / ');
    const open = () => {
      selectBlob(
        { ...metadata, linked: true, local_path: blob.path, modified_at: 0 },
        { folderLabel, linkedFolder: folderId, linkedPath: child.path, background },
      );
      if (!background) linkedSelection.value = { folder: folderId, path: child.path };
    };
    if (background) open();
    else navigate(open);
  } catch (cause) {
    if (!controller.signal.aborted && (background || request === opening) && props.session === owner)
      toast(describeError(cause).message, { tone: 'error' });
  } finally {
    if (!background && linkedOpenController === controller) linkedOpenController = undefined;
  }
}
const cleanupOpen = ref(false);
const trail = computed(() => folderTrail(folders.value, folder.value));
const childFolders = computed(() =>
  folders.value.filter((item) => item.parent === folder.value).sort((a, b) => a.name.localeCompare(b.name)),
);
const viewState = useWorkspaceState('library-view', () => 'all', { mode: 'icons' });
const view = computed(() => (['compact', 'details'].includes(viewState.value.mode) ? viewState.value.mode : 'icons'));
function openFolder(id: string | null) {
  saved.value = { ...saved.value, folder: id ?? '', selected: '', name: '', scroll: 0, loaded: 0 };
}
async function moveFiles(ids: string[], into: string | null) {
  if (!ids.length || folders.value.some((item) => item.id === into && item.linked_path)) return;
  const owner = props.session;
  const idSet = new Set(ids);
  const movedFolders = folders.value.some((item) => idSet.has(item.id));
  const previousFolders = movedFolders ? folders.value : null;
  if (movedFolders) {
    folders.value = folders.value.map((item) => (idSet.has(item.id) ? { ...item, parent: into } : item));
  }
  const blobIds = ids.filter((id) => !folders.value.some((item) => item.id === id));
  const clear = blobIds.length ? setBlobEdits(blobIds, owner, { folder: into }) : () => {};
  stopSelecting();
  try {
    await moveLibraryItems(owner, ids, into);
    if (blobIds.length) {
      applyCatalogChanges(owner, new Map(blobIds.map((id) => [id, { folder: into }])));
    }
  } catch (cause) {
    if (previousFolders && props.session === owner) folders.value = previousFolders;
    toast(describeError(cause).message, { tone: 'error' });
  } finally {
    clear();
  }
}
const drag = useListDrag(
  (ids, into) => void moveFiles(ids, into),
  openFolder,
  (into) => !folders.value.some((item) => item.id === into && item.linked_path),
  () =>
    toast(
      tr(
        '链接文件夹仅映射本地目录，无法移入库文件',
        'Linked folders mirror a local directory and cannot accept moved items',
      ),
      { tone: 'warning' },
    ),
);
function isDragging(id: string) {
  return !!drag.dragging.value?.ids.includes(id);
}
function dragIds(blob: LibraryBlob) {
  return chosen.value.has(blob.id) ? [...chosen.value] : [blob.id];
}
function dragFile(blob: LibraryBlob, event: DragEvent) {
  const name = filename(blob);
  const icon = nerdFileIcon(name, blob.mime_type);
  drag.start(event, dragIds(blob), folder.value, undefined, { label: name, ...icon });
}
function pressFile(blob: LibraryBlob, event: TouchEvent) {
  if (selecting.value) return;
  const name = filename(blob);
  const icon = nerdFileIcon(name, blob.mime_type);
  drag.press(event, [blob.id], folder.value, name, icon);
}
function dragFolder(item: LibraryFolder, event: DragEvent) {
  const icon = nerdFolderIcon(item.name);
  drag.start(event, [item.id], folder.value, undefined, { label: item.name, ...icon });
}
function pressFolder(item: LibraryFolder, event: TouchEvent) {
  if (selecting.value) return;
  const icon = nerdFolderIcon(item.name);
  drag.press(event, [item.id], folder.value, item.name, icon);
}
function folderMenu(item?: LibraryFolder) {
  return [
    { key: 'rename', label: tr('重命名', 'Rename'), icon: 'pencil' },
    { key: 'move', label: tr('移动到…', 'Move to…'), icon: 'folder' },
    {
      key: 'delete',
      label: item?.linked_path ? tr('移除链接', 'Remove link') : tr('删除文件夹', 'Delete folder'),
      icon: 'trash-2',
      danger: true,
      separator: true,
    },
  ];
}
function actFolder(key: string, item: LibraryFolder) {
  if (key === 'move') folderAction.value = { kind: 'move', ids: [item.id], from: item.parent };
  else if (key === 'rename' || key === 'delete') folderAction.value = { kind: key, folder: item };
}
function folderChanged() {
  stopSelecting();
  void reload();
}
const filter = ref<BlobKind | 'all' | 'bookmarks'>('all');
const includeHidden = ref(false);
const updating = ref(new Set<string>());
const selecting = ref(false);
const chosen = ref(new Set<string>());
let selectionAnchor: string | undefined;
const deleteTargets = ref<LibraryBlob[]>([]);
let batchScope = new AbortController();
onBeforeUnmount(() => batchScope.abort());
const visit = useVisitHistory(
  () => props.mobile && props.open && props.session,
  () => [
    folder.value,
    linkedLocation.value.path,
    localDirectory.value?.path,
    saved.value.selected,
    inlineImage.value,
    filter.value === 'bookmarks',
    selecting.value,
  ],
);
function navigate(change: () => void) {
  if (!props.mobile || !props.open) return change();
  // Capture the actual source, not a computed parent: e.g. a breadcrumb can skip
  // several folders and a quick switch can start from another preview.
  const state = { ...saved.value },
    path = linkedLocation.value.path,
    local = [...localTrail.value];
  const blob = selected.value,
    image = inlineImage.value,
    linked = linkedSelection.value;
  const kind = filter.value,
    multi = selecting.value,
    checks = new Set(chosen.value),
    anchor = selectionAnchor;
  visit.go(change, () => {
    opening++;
    filter.value = kind;
    saved.value = { ...state };
    linkedLocation.value.path = path;
    localTrail.value = local;
    selected.value = blob;
    inlineImage.value = image;
    linkedSelection.value = linked;
    selecting.value = multi;
    chosen.value = checks;
    selectionAnchor = anchor;
  });
}
const openMention = useFileMention();
if (openMention) provide(fileMentionKey, (file, view) => openMention(file, view, 'library'));
// Images opened by Library content belong to this visit, unlike chat mentions.
provide(inlineImageKey, (image) => {
  void openTarget({ owner: props.session, image }, undefined, 'image', true);
});
function startSelecting() {
  if (!selecting.value)
    navigate(() => {
      selecting.value = true;
    });
}
function stopSelecting() {
  selecting.value = false;
  chosen.value = new Set();
  selectionAnchor = undefined;
}
function selectBlob(
  blob: LibraryBlob | null,
  context?: { folderLabel?: string; linkedFolder?: string; linkedPath?: string; background?: boolean },
) {
  if (!context?.background) {
    inlineImage.value = undefined;
    linkedSelection.value = undefined;
    if (blob) stopSelecting();
  }
  if (blob) {
    rememberFileVisit(props.session, {
      id: blob.id,
      name: filename(blob),
      mime_type: blob.mime_type,
      byte_count: blob.byte_count,
      local_path: blob.local_path ?? null,
      folder: blob.folder ?? null,
      folder_label: context?.folderLabel ?? null,
      linked_folder: context?.linkedFolder ?? null,
      linked_path: context?.linkedPath ?? null,
      visible: blob.visible,
      linked: blob.linked,
      pinned: blob.pinned,
    });
    if (props.embedded) {
      emit(
        'openFileTab',
        {
          owner: props.session,
          id: blob.id,
          name: filename(blob),
          mime_type: blob.mime_type,
          byte_count: blob.byte_count,
          visible: blob.visible,
          linked: blob.linked,
          linked_path: blob.local_path ?? null,
          localPath: blob.local_path ?? undefined,
          linkedFolder: context?.linkedFolder,
          linkedPath: context?.linkedPath,
          folderName: context?.folderLabel || trail.value.at(-1)?.name,
        },
        context?.background ? { background: true } : undefined,
      );
      return;
    }
  }
  selected.value = blob;
  saved.value.selected = blob?.id ?? '';
  saved.value.name = blob ? filename(blob) : '';
}
const quickFilesHint = useShortcutHint('quickSwitchFiles');
const parentActive = usePageActivity();
const active = computed(() => parentActive.value && props.open);
provide(pageActivityKey, active);
const bookmarks = useLibraryBookmarks(
  computed(() => props.session),
  computed(() => active.value && !folder.value),
);
watch(active, (visible) => {
  if (!visible) {
    opening++;
    cancelOperations();
    drag.cancel();
    folderAction.value = undefined;
    cleanupOpen.value = false;
    renameTarget.value = undefined;
    linkOpen.value = false;
    deleteTargets.value = [];
  }
});
const uploadedNames = ref(new Map<string, string>());
const names = computed(() => new Map([...attachmentNames(props.entries), ...uploadedNames.value]));
const uploading = ref(false);
const addingWebsite = ref(false);
const linkOpen = ref(false),
  localPath = ref(''),
  linking = ref(false),
  linkError = ref('');
const linkPaths = computed(() => [
  ...new Set(
    localPath.value
      .split(/\r?\n/)
      .map((path) => path.trim())
      .filter(Boolean),
  ),
]);
function chooseLinks(paths: string[]) {
  localPath.value = paths.join('\n');
}
let linkController: AbortController | undefined;
onBeforeUnmount(() => linkController?.abort());
async function addLink() {
  const paths = linkPaths.value;
  if (!paths.length || linking.value) return;
  if (paths.length > 100) {
    linkError.value = tr('一次最多链接 100 项', 'Link up to 100 items at a time');
    return;
  }
  const owner = props.session;
  const destination = folder.value;
  const request = new AbortController();
  linkController = request;
  linking.value = true;
  linkError.value = '';
  const failures: { path: string; error: string }[] = [];
  try {
    await mapConcurrent(paths, 4, async (path) => {
      if (request.signal.aborted || owner !== props.session) return;
      try {
        await linkLibraryPath(owner, path, destination, { signal: request.signal });
      } catch (cause) {
        if (request.signal.aborted || owner !== props.session) return;
        failures.push({ path, error: describeError(cause).message });
      }
    });
    if (request.signal.aborted || owner !== props.session) return;
    localPath.value = failures.map((item) => item.path).join('\n');
    linkError.value = failures.map((item) => `${item.path}: ${item.error}`).join('\n');
    if (!failures.length) linkOpen.value = false;
    await reload();
  } finally {
    if (linkController === request) {
      linkController = undefined;
      linking.value = false;
    }
  }
}

let uploadController: AbortController | undefined;
type UploadPlaceholder = {
  upload: true;
  id: string;
  owner: string;
  folder: string | null;
  name: string;
  mime: string;
  preview?: string;
};
const pendingUploads = ref<UploadPlaceholder[]>([]);
function removeUpload(item: UploadPlaceholder) {
  if (item.preview) URL.revokeObjectURL(item.preview);
  pendingUploads.value = pendingUploads.value.filter((row) => row.id !== item.id);
}
onBeforeUnmount(() => {
  uploadController?.abort();
  pendingUploads.value.forEach(removeUpload);
});
function cancelOperations() {
  linkedOpenController?.abort();
  linkedOpenController = undefined;
  batchScope.abort();
  batchScope = new AbortController();
  for (const request of [linkController, uploadController]) request?.abort();
  linkController = uploadController = undefined;
  linking.value = uploading.value = false;
}
async function upload() {
  if (uploading.value) return;
  const owner = props.session;
  const destination = folder.value;
  const request = new AbortController();
  uploadController = request;
  uploading.value = true;
  try {
    const files = await platform('fs').pickFiles({ multiple: true });
    if (request.signal.aborted || owner !== props.session) return;
    const staged = files.map((file): UploadPlaceholder => ({
      upload: true,
      id: requestId(),
      owner,
      folder: destination,
      name: file.name,
      mime: file.mime,
      preview: file.body && file.mime.startsWith('image/') ? URL.createObjectURL(file.body) : undefined,
    }));
    pendingUploads.value = [...pendingUploads.value, ...staged];
    const failures: string[] = [];
    try {
      await mapConcurrent([...files.entries()], 4, async ([index, file]) => {
        const stagedFile = staged[index]!;
        try {
          if (request.signal.aborted || props.session !== owner) return;
          const limit = file.mime.startsWith('image/') ? cfg.composer.maxImageBytes : cfg.composer.maxAttachmentBytes;
          if (file.size > limit) throw new Error(i18n.t('library.tooLarge', { size: fmtBytes(limit) }));
          const bytes = file.body ?? (await file.read());
          if (request.signal.aborted || props.session !== owner) return;
          const blob = await uploadSessionBlob(owner, bytes, { signal: request.signal, query: { name: file.name } });
          if (destination) await moveLibraryItems(owner, [blob.id], destination, { signal: request.signal });
          if (request.signal.aborted || props.session !== owner) return;
          if (file.name) uploadedNames.value.set(blob.id, file.name);
          if (folder.value === destination) {
            controller?.abort();
            const existing = items.value.find((item) => item.id === blob.id);
            const saved: LibraryBlob = {
              ...existing,
              ...blob,
              name: existing?.name ?? file.name,
              folder: destination,
              modified_at: Date.now(),
              visible: existing?.visible ?? true,
            };
            items.value = [...items.value.filter((item) => item.id !== blob.id), saved].sort(
              (a, b) => Number(!!b.pinned) - Number(!!a.pinned) || b.modified_at - a.modified_at,
            );
            if (!existing) {
              total.value++;
              if (next.value !== null) next.value++;
            }
          }
        } catch (cause) {
          if (request.signal.aborted || props.session !== owner) return;
          failures.push(`${file.name}: ${describeError(cause).message}`);
        } finally {
          removeUpload(stagedFile);
        }
      });
    } finally {
      for (const item of staged) if (pendingUploads.value.some((row) => row.id === item.id)) removeUpload(item);
    }
    if (failures.length) toast(failures.join('\n'), { tone: 'error' });
  } catch (cause) {
    if (!request.signal.aborted) toast(describeError(cause).message, { tone: 'error' });
  } finally {
    if (uploadController === request) {
      uploadController = undefined;
      uploading.value = false;
    }
  }
}
const canFilterHidden = computed(() => !linkedFolder.value && filter.value !== 'bookmarks');
const hiddenFilesLabel = computed(() => tr('显示隐藏文件', 'Show hidden files'));
const filterSummary = computed(() =>
  [
    filter.value !== 'all' && filterOptions.value.find((item) => item.value === filter.value)?.label,
    canFilterHidden.value && includeHidden.value && hiddenFilesLabel.value,
  ]
    .filter(Boolean)
    .join(' · '),
);
function clearFilters() {
  filter.value = 'all';
  includeHidden.value = false;
}
const filterMenu = computed<MenuItem>(() => ({
  key: 'filter',
  label: tr('筛选', 'Filter'),
  icon: 'filter',
  children: [
    ...filterOptions.value.map((item) => ({
      key: `filter:${item.value}`,
      label: item.label,
      icon: item.icon,
      checked: filter.value === item.value,
    })),
    ...(canFilterHidden.value
      ? [
          {
            key: 'include-hidden',
            label: hiddenFilesLabel.value,
            icon: 'eye',
            role: 'menuitemcheckbox' as const,
            checked: includeHidden.value,
            separator: true,
          },
        ]
      : []),
  ],
}));
const libraryActions = computed<MenuItem[]>(() =>
  linkedFolder.value && filter.value !== 'bookmarks'
    ? [
        filterMenu.value,
        { key: 'refresh', label: i18n.t('library.refresh'), icon: 'refresh-cw' },
        ...folderMenu(linkedFolder.value),
      ]
    : [
        filterMenu.value,
        {
          key: 'select',
          label: selecting.value ? tr('退出多选', 'Stop selecting') : tr('多选文件', 'Select files'),
          icon: 'check-square',
          checked: selecting.value,
        },
        ...(selecting.value
          ? []
          : [
              ...(linkedFolder.value
                ? []
                : [
                    { key: 'link', label: i18n.t('library.linkFile'), icon: 'link', disabled: linking.value },
                    { key: 'website', label: tr('添加本地网站', 'Add local website'), icon: 'globe' },
                    { key: 'upload', label: i18n.t('library.upload'), icon: 'upload', disabled: uploading.value },
                    { key: 'new-folder', label: tr('新建文件夹', 'New folder'), icon: 'folder-plus' },
                  ]),
              {
                key: 'refresh',
                label: i18n.t('library.refresh'),
                icon: 'refresh-cw',
                disabled: loading.value,
                separator: true,
              },
              {
                key: 'cleanup',
                label: tr('清理文件库…', 'Clean up Library…'),
                icon: 'eraser',
                disabled: uploading.value || linking.value,
              },
            ]),
        {
          key: 'view',
          label: tr('视图', 'View'),
          icon: 'grid',
          separator: true,
          children: [
            { key: 'icons', label: tr('图标视图', 'Icons'), icon: 'grid', checked: view.value === 'icons' },
            { key: 'compact', label: tr('紧凑列表', 'Compact list'), icon: 'list', checked: view.value === 'compact' },
            {
              key: 'details',
              label: tr('详细列表', 'Details'),
              icon: 'list-details',
              checked: view.value === 'details',
            },
          ],
        },
      ],
);
function libraryAction(key: string) {
  if (key.startsWith('filter:')) return selectFilter(key.slice(7));
  if (linkedFolder.value && filter.value !== 'bookmarks') {
    if (key === 'refresh') linkedRevision.value++;
    else actFolder(key, linkedFolder.value);
    return;
  }
  if (key === 'select') selecting.value ? stopSelecting() : startSelecting();
  else if (key === 'include-hidden') includeHidden.value = !includeHidden.value;
  else if (key === 'website') addingWebsite.value = true;
  else if (key === 'link') {
    linkError.value = '';
    linkOpen.value = true;
  } else if (key === 'upload') void upload();
  else if (key === 'refresh') {
    void load();
    void bookmarks.load();
  } else if (key === 'new-folder') folderAction.value = { kind: 'create' };
  else if (key === 'cleanup') cleanupOpen.value = true;
  else if (['icons', 'compact', 'details'].includes(key)) viewState.value.mode = key;
}
const menuItems = (blob: LibraryBlob) => [
  { key: 'rename', label: tr('重命名', 'Rename'), icon: 'pencil' },
  ...(blobKind(blob) === 'website'
    ? []
    : [{ key: 'download', label: i18n.t('library.download'), icon: 'download', disabled: !!downloading.value }]),
  { key: 'select', label: tr('多选文件', 'Select files'), icon: 'check' },
  { key: 'mention', label: i18n.t('library.mention'), icon: 'at-sign' },
  { key: 'move', label: tr('移动到…', 'Move to…'), icon: 'folder' },
  {
    key: blob.visible === false ? 'show' : 'hide',
    label: blob.visible === false ? tr('在文件库中显示', 'Show in Library') : tr('从库中隐藏', 'Hide from Library'),
    icon: blob.visible === false ? 'eye' : 'eye-off',
  },
  {
    key: blob.pinned ? 'unpin' : 'pin',
    label: blob.pinned ? tr('取消置顶', 'Unpin') : tr('置顶', 'Pin to top'),
    icon: 'pin',
    checked: !!blob.pinned,
  },
  { key: 'delete', label: tr('删除文件', 'Delete file'), icon: 'trash-2', danger: true, separator: true },
];
const previewActions = computed(() =>
  selected.value
    ? [
        { key: 'refresh', label: tr('刷新', 'Refresh'), icon: 'refresh-cw' },
        ...(previewRef.value?.jsonAction ? [previewRef.value.jsonAction] : []),
        ...(previewRef.value?.canCopy ? [{ key: 'copy', label: tr('复制全文', 'Copy all text'), icon: 'copy' }] : []),
        ...(previewRef.value?.canWrap
          ? [{ key: 'wrap', label: tr('自动换行', 'Wrap lines'), icon: 'wrap-text', checked: prefs.sourceWrap.value }]
          : []),
        ...menuItems(selected.value).filter((item) => item.key !== 'select'),
      ]
    : [],
);
const downloading = ref<string>();
const previewBusy = computed(
  () =>
    !!previewRef.value?.loading || !!downloading.value || (!!selected.value && updating.value.has(selected.value.id)),
);
let downloadController: AbortController | undefined;
watch([() => props.session, active, () => selected.value?.id], () => {
  downloadController?.abort();
  downloadController = undefined;
  downloading.value = undefined;
});
onBeforeUnmount(() => downloadController?.abort());
async function downloadPreview(blob: LibraryBlob) {
  if (downloadController) return;
  const request = new AbortController();
  downloadController = request;
  downloading.value = blob.id;
  try {
    await saveApiFile(blobUrl(`${props.session}/${blob.id}`), blob.name || filename(blob), {
      signal: request.signal,
      size: blob.byte_count,
    });
  } finally {
    if (downloadController === request) {
      downloadController = undefined;
      downloading.value = undefined;
    }
  }
}
function previewAction(key: string) {
  const blob = selected.value;
  if (!blob || previewBusy.value) return;
  if (key === 'raw-json') previewRef.value?.showJson();
  else if (key === 'refresh') previewRef.value?.refresh();
  else if (key === 'copy')
    void previewRef.value?.copy().then((copied) => {
      if (copied) toast(tr('已复制', 'Copied'));
    });
  else if (key === 'wrap') prefs.setSourceWrap(!prefs.sourceWrap.value);
  else void act(key, blob);
}
async function changeBlob(key: Exclude<LibraryBatchAction, 'delete'>, blob: LibraryBlob, owner: string) {
  const change = key === 'pin' || key === 'unpin' ? { pinned: key === 'pin' } : { visible: key === 'show' };
  const clear = setBlobEdit(blob.id, owner, change);
  try {
    const updated = await updateBlobLibrary(`${owner}/${blob.id}`, change);
    applyLibraryActions(owner, new Map([[blob.id, updated]]));
  } finally {
    clear();
  }
}

async function act(key: string, blob: LibraryBlob) {
  if (key === 'download') return downloadPreview(blob);
  if (key === 'select') {
    startSelecting();
    chosen.value = new Set([blob.id]);
    selectionAnchor = blob.id;
    return;
  }
  if (key === 'rename') {
    renameTarget.value = blob;
    return;
  }
  if (key === 'mention') return mention(blob);
  if (key === 'move') {
    folderAction.value = { kind: 'move', ids: [blob.id], from: blob.folder ?? null };
    return;
  }
  if (updating.value.has(blob.id) || blobEdits.value.has(blob.id)) return;
  if (key === 'delete') {
    deleteTargets.value = [blob];
    return;
  }
  if (key !== 'pin' && key !== 'unpin' && key !== 'show' && key !== 'hide') return;
  const owner = props.session;
  updating.value.add(blob.id);
  try {
    await changeBlob(key, blob, owner);
  } catch (cause) {
    toast(describeError(cause).message, { tone: 'error' });
  } finally {
    updating.value.delete(blob.id);
  }
}
function mention(blob: LibraryBlob) {
  emit('mention', [attachmentReference(blob)]);
}
function attachmentReference(blob: LibraryBlob): StoredAttachmentReference {
  return { owner: props.session, id: blob.id, mime: blob.mime_type, name: filename(blob), size: blob.byte_count };
}
const filename = (blob: LibraryBlob) => blobName(blob, names.value);
const title = computed(() =>
  inlineImage.value
    ? inlineImage.value.name || tr('图片', 'Image')
    : selected.value
      ? filename(selected.value)
      : i18n.t('library.title'),
);
const shown = computed(() => {
  const visible: LibraryBlob[] = [];
  let reordered = false;
  for (const item of items.value) {
    const edit = blobEdits.value.get(item.id);
    const change = edit?.owner === props.session ? edit.value : undefined;
    if (change === null) continue;
    const blob = change ? { ...item, ...change } : item;
    if (inFolder(blob) && (filter.value === 'all' || blobKind(blob) === filter.value)) visible.push(blob);
    reordered ||= blob.pinned !== item.pinned;
  }
  return reordered
    ? visible.sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || b.modified_at - a.modified_at)
    : visible;
});
// All visible covers share one lightweight summary request. Avoid opening a
// document per tile or downloading a decision history just to show two counts.
type Summary = { id: string; answered: number; total: number; revision: number };
const summaries = shallowRef(new Map<string, Summary>());
const hasTrees = computed(
  () => active.value && props.elicitEnabled && shown.value.some((b) => blobKind(b) === 'elicit'),
);
let summaryRequest: AbortController | undefined;
async function loadTrees() {
  summaryRequest?.abort();
  if (!hasTrees.value) return;
  const controller = (summaryRequest = new AbortController());
  try {
    const rows: Summary[] = await post(
      `/sessions/${encodeURIComponent(props.session)}/elicit`,
      { action: 'list' },
      { signal: controller.signal },
    );
    if (!controller.signal.aborted) summaries.value = new Map(rows.map((d) => [d.id, d]));
  } catch {
    /* Covers remain usable when the summary is unavailable. */
  }
}
watch(
  [hasTrees, () => props.session],
  () => {
    summaries.value = new Map();
    void loadTrees();
  },
  { immediate: true },
);
const offTrees = bus.on('elicit.changed', (event) => {
  if (event.session === props.session && hasTrees.value) void loadTrees();
});
onBeforeUnmount(() => {
  summaryRequest?.abort();
  offTrees();
});
function summary(blob: LibraryBlob) {
  return summaries.value.get(elicitPathId(blob.local_path) ?? '');
}
type LibraryItem = LibraryBlob | LibraryBookmark | UploadPlaceholder;
function isUpload(item: LibraryItem): item is UploadPlaceholder {
  return 'upload' in item;
}
function isBookmark(item: LibraryItem): item is LibraryBookmark {
  return 'seq' in item;
}
const shownBookmarks = computed(() =>
  !folder.value && (filter.value === 'all' || filter.value === 'bookmarks') ? bookmarks.items.value : [],
);
const gridFolders = computed(() => (filter.value === 'bookmarks' ? [] : childFolders.value));
const catalogItems = computed<LibraryItem[]>(() => {
  const saved = [...shownBookmarks.value].sort((a, b) => b.created_at - a.created_at);
  const combined: LibraryItem[] = [];
  let index = 0;
  // Keep server file order intact: pagination and file range selection use that same order.
  for (const blob of shown.value) {
    if (!blob.pinned)
      while (index < saved.length && saved[index]!.created_at >= blob.modified_at) combined.push(saved[index++]!);
    combined.push(blob);
  }
  const uploading =
    filter.value === 'bookmarks'
      ? []
      : pendingUploads.value.filter((row) => row.owner === props.session && row.folder === folder.value);
  return [...uploading, ...combined, ...saved.slice(index)];
});
const chosenFiles = computed(() => shown.value.filter((blob) => chosen.value.has(blob.id)));
const allChosen = computed(() => shown.value.length > 0 && shown.value.every((blob) => chosen.value.has(blob.id)));
const allPinned = computed(() => chosenFiles.value.length > 0 && chosenFiles.value.every((blob) => blob.pinned));
const allHidden = computed(
  () => chosenFiles.value.length > 0 && chosenFiles.value.every((blob) => blob.visible === false),
);
function auxActivateBlob(blob: LibraryBlob, event: MouseEvent) {
  if (event.button !== 1 || selecting.value || !props.embedded) return;
  event.preventDefault();
  selectBlob(blob, { background: true });
}
function activateBlob(blob: LibraryBlob, event: MouseEvent) {
  if (event.button !== 0) return;
  if (!selecting.value && !event.shiftKey) return navigate(() => selectBlob(blob));
  startSelecting();
  (event.currentTarget as HTMLElement).focus({ preventScroll: true });
  if (event.shiftKey && selectionAnchor) {
    const ids = shown.value.map((item) => item.id);
    const start = ids.indexOf(selectionAnchor),
      end = ids.indexOf(blob.id);
    if (start >= 0 && end >= 0) {
      chosen.value = new Set([...chosen.value, ...ids.slice(Math.min(start, end), Math.max(start, end) + 1)]);
      return;
    }
  }
  const next = new Set(chosen.value);
  if (next.has(blob.id)) next.delete(blob.id);
  else next.add(blob.id);
  chosen.value = next;
  selectionAnchor = blob.id;
}
function chooseAll() {
  chosen.value = allChosen.value ? new Set() : new Set(shown.value.map((blob) => blob.id));
  selectionAnchor = undefined;
}
function mentionChosen() {
  const files = chosenFiles.value.map(attachmentReference);
  stopSelecting();
  emit('mention', files);
}
// A resumed catalog is briefly empty, then grows as its saved pages reload.
// Reconcile checked IDs only after that listing is ready.
const restoringListing = ref(false);
watch([shown, restoringListing], () => {
  if (!selecting.value || restoringListing.value || !active.value) return;
  const ids = new Set(shown.value.map((blob) => blob.id));
  chosen.value = new Set([...chosen.value].filter((id) => ids.has(id)));
  if (selectionAnchor && !ids.has(selectionAnchor)) selectionAnchor = undefined;
});
async function actOnChosen(key: LibraryBatchAction, targets = [...chosenFiles.value]) {
  if (!targets.length) return;
  const owner = props.session;
  const byId = new Map(targets.map((blob) => [blob.id, blob]));
  const ids = [...byId.keys()];
  const optimistic: BlobEdit['value'] =
    key === 'delete'
      ? null
      : key === 'pin'
        ? { pinned: true, visible: true }
        : key === 'unpin'
          ? { pinned: false }
          : { visible: key === 'show' };
  if (key === 'delete') deleteTargets.value = [];
  const preview = key === 'delete' && selected.value && byId.has(selected.value.id) ? selected.value : null;
  if (preview) selectBlob(null);
  const clear = setBlobEdits(ids, owner, optimistic);
  const wasSelecting = selecting.value;
  stopSelecting();
  const clearedSelection = chosen.value;
  const signal = batchScope.signal;
  try {
    const failed: BatchFailure[] = [];
    for (let start = 0; start < ids.length; start += MAX_BATCH_IDS) {
      const result = await batchLibraryItems(owner, ids.slice(start, start + MAX_BATCH_IDS), key, { signal });
      if (signal.aborted) return;
      failed.push(...result.failed);
      applyLibraryActions(owner, new Map(result.succeeded.map((item) => [item.id, item.entry ?? optimistic])));
    }
    if (preview && failed.some((item) => item.id === preview.id) && owner === props.session && !selected.value) {
      selectBlob(preview);
    }
    if (failed.length) {
      if (wasSelecting && chosen.value === clearedSelection && !selecting.value && !selected.value) {
        selecting.value = true;
        chosen.value = new Set(failed.map((item) => item.id));
      }

      const lines = failed.map((item) => {
        const blob = byId.get(item.id);
        return `${blob ? filename(blob) : item.id}: ${describeError(item).message}`;
      });
      toast(
        lines.length <= 3
          ? lines.join('\n')
          : tr(
              `有 ${lines.length} 个文件未能处理：${lines[0]}`,
              `${lines.length} files could not be updated: ${lines[0]}`,
            ),
        { tone: 'error' },
      );
    }
  } catch (cause) {
    if (signal.aborted) return;
    if (preview && owner === props.session && !selected.value) selectBlob(preview);
    toast(describeError(cause).message, { tone: 'error' });
  } finally {
    clear();
  }
}
const gridViewport = ref<HTMLElement>();
const gridRef = ref<HTMLElement>();
const grid = useVirtualGrid(
  gridViewport,
  computed(() => catalogItems.value.length + gridFolders.value.length),
  view,
);
useTouchRangeSelection(gridViewport, selecting, () => shown.value.map((item) => item.id), chosen, 'data-blob-id');
const visibleFolders = computed(() => gridFolders.value.slice(grid.start.value, grid.end.value));
const visibleItems = computed(() =>
  catalogItems.value.slice(
    Math.max(0, grid.start.value - gridFolders.value.length),
    Math.max(0, grid.end.value - gridFolders.value.length),
  ),
);

// Smooth FLIP reflow + enter/leave animations whenever items or folders are added, removed, or reordered.
const itemKey = (item: LibraryItem) =>
  isUpload(item) ? `u:${item.id}` : isBookmark(item) ? `b:${item.id}` : `i:${item.id}`;
const gridKeys = computed(() => [
  ...gridFolders.value.map((item) => `f:${item.id}`),
  ...catalogItems.value.map(itemKey),
]);
let lastGridContext = '';
let flipSeq = 0;
watch(
  gridKeys,
  (nextKeys, prevKeys) => {
    const ctx = `${props.session}\0${folder.value ?? ''}\0${view.value}`;
    const sameContext = ctx === lastGridContext;
    lastGridContext = ctx;
    if (
      !sameContext ||
      !prevKeys ||
      (prevKeys.length === 0 && loading.value) ||
      !active.value ||
      !gridRef.value ||
      !gridViewport.value ||
      restoringListing.value ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }
    const nextSet = new Set(nextKeys);
    const prevSet = new Set(prevKeys);
    if (nextKeys.length === prevKeys.length && nextKeys.every((key, i) => key === prevKeys[i])) return;

    const seq = ++flipSeq;
    const viewport = gridViewport.value;
    const vpRect = viewport.getBoundingClientRect();
    const beforeRects = new Map<string, DOMRect>();
    const leavingClones: Array<{ el: HTMLElement; rect: DOMRect }> = [];
    for (const node of gridRef.value.querySelectorAll<HTMLElement>('[data-grid-key]')) {
      const key = node.dataset.gridKey;
      if (!key) continue;
      const rect = node.getBoundingClientRect();
      beforeRects.set(key, rect);
      if (!nextSet.has(key) && leavingClones.length < 12 && rect.width > 0 && rect.height > 0) {
        const clone = node.cloneNode(true) as HTMLElement;
        clone.removeAttribute('data-grid-key');
        clone.classList.add('library-leaving-ghost');
        clone.style.left = `${rect.left - vpRect.left + viewport.scrollLeft}px`;
        clone.style.top = `${rect.top - vpRect.top + viewport.scrollTop}px`;
        clone.style.width = `${rect.width}px`;
        clone.style.height = `${rect.height}px`;
        leavingClones.push({ el: clone, rect });
      }
    }

    void nextTick(() => {
      if (seq !== flipSeq || !gridRef.value || !gridViewport.value) return;
      for (const { el } of leavingClones) {
        gridViewport.value.append(el);
        const anim = el.animate(
          [
            { opacity: 0.85, transform: 'scale(1)' },
            { opacity: 0, transform: 'scale(0.86)' },
          ],
          { duration: 180, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)', fill: 'forwards' },
        );
        anim.onfinish = () => el.remove();
        anim.oncancel = () => el.remove();
      }
      for (const node of gridRef.value.querySelectorAll<HTMLElement>('[data-grid-key]')) {
        const key = node.dataset.gridKey;
        if (!key) continue;
        const old = beforeRects.get(key);
        if (old) {
          const now = node.getBoundingClientRect();
          const dx = old.left - now.left;
          const dy = old.top - now.top;
          if (Math.abs(dx) > 1 || Math.abs(dy) > 1) {
            node.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'translate(0, 0)' }], {
              duration: 240,
              easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)',
            });
          }
        } else if (!prevSet.has(key)) {
          node.animate(
            [
              { opacity: 0, transform: 'scale(0.92) translateY(6px)' },
              { opacity: 1, transform: 'scale(1) translateY(0)' },
            ],
            { duration: 220, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' },
          );
        }
      }
    });
  },
  { flush: 'pre' },
);
watch(
  filter,
  (value) => {
    stopSelecting();
    grid.reset();
    saved.value.filter = value;
    saved.value.scroll = 0;
  },
  { flush: 'sync' },
);
watch(
  [() => props.session, folder],
  () => {
    grid.reset();
    stopSelecting();
    renameTarget.value = undefined;
    opening++;
  },
  { flush: 'sync' },
);
watch(includeHidden, () => {
  loadedKey = '';
  stopSelecting();
  controller?.abort();
  loading.value = false;
  items.value = [];
  next.value = null;
  total.value = 0;
  grid.reset();
  saved.value.scroll = 0;
  void load();
});
function rememberGrid() {
  if (gridViewport.value?.clientHeight && active.value) saved.value.scroll = gridViewport.value.scrollTop;
}
function restoreGrid() {
  if (gridViewport.value) {
    gridViewport.value.scrollTop = Math.max(0, saved.value.scroll);
    gridViewport.value.dispatchEvent(new Event('scroll'));
  }
}
watch(gridViewport, restoreGrid, { flush: 'post' });
const filters = [
  'all',
  'bookmarks',
  'image',
  'video',
  'audio',
  'pdf',
  'text',
  'elicit',
  'side-chat',
  'website',
  'file',
] as const;
const filterOptions = computed(() =>
  filters.map((kind) => ({
    value: kind,
    label:
      kind === 'bookmarks'
        ? tr('书签', 'Bookmarks')
        : kind === 'all'
          ? i18n.t('library.kind.all')
          : i18n.t(`library.kind.${kind}`),
    icon: kind === 'bookmarks' ? 'bookmark' : kind === 'all' ? 'library' : kind === 'pdf' ? 'file-pdf' : blobIcon(kind),
  })),
);
function selectFilter(value: string) {
  const kind = filters.find((kind) => kind === value);
  if (kind === 'bookmarks')
    navigate(() => {
      filter.value = kind;
    });
  else if (kind) filter.value = kind;
}
function parentFolder() {
  if (linkedFolder.value && linkedLocation.value.path) {
    linkedLocation.value.path = linkedLocation.value.path.split('/').slice(0, -1).join('/');
    return;
  }
  if (folder.value) openFolder(trail.value.at(-1)?.parent ?? null);
}
function tryStepBack(): boolean {
  if (visit.back()) return true;
  if (selecting.value) {
    stopSelecting();
    return true;
  }
  if (selected.value || inlineImage.value) {
    selectBlob(null);
    return true;
  }
  if (localDirectory.value) {
    opening++;
    localTrail.value.pop();
    return true;
  }
  if (filter.value === 'bookmarks') {
    filter.value = 'all';
    return true;
  }
  if (folder.value) {
    parentFolder();
    return true;
  }
  return false;
}
function back() {
  if (!tryStepBack()) emit('close');
}
defineExpose({ goBack: tryStepBack });
// Native Back never invents a parent for a direct chat target.
useBackLayer(
  () => !props.embedded && props.open && props.mobile,
  () => {
    if (!visit.back()) emit('close');
  },
  () => 45,
);
watch(
  () => props.libraryRevision,
  () => {
    visit.reset();
    localTrail.value = [];
    selectBlob(null);
  },
);
watch(
  () => props.session,
  () => {
    inlineImage.value = undefined;
    localTrail.value = [];
  },
);
let controller: AbortController | undefined;
function reload(quiet = false) {
  controller?.abort();
  loading.value = false;
  return load(false, quiet);
}
onBeforeUnmount(
  bus.on('library.files.changed', ({ session }) => {
    if (session === props.session) {
      if (active.value) void reload(true);
      else loadedKey = '';
    }
  }),
);
async function load(more = false, quiet = false) {
  if (loading.value || !active.value) return;
  const request = new AbortController();
  controller = request;
  const owner = props.session;
  const origin = folder.value;
  loading.value = true;
  if (!quiet) error.value = '';
  try {
    const page = await sessionBlobs(owner, more ? (next.value ?? 0) : 0, {
      signal: request.signal,
      query: { include_hidden: includeHidden.value, folder: origin ?? '/' },
    });
    if (request.signal.aborted || owner !== props.session || origin !== folder.value) return;
    const known = new Map((more ? items.value : []).map((blob) => [blob.id, blob]));
    for (const blob of page.items) known.set(blob.id, blob);
    items.value = [...known.values()];
    next.value = page.next;
    total.value = page.total;
    folders.value = page.folders;
    saved.value.loaded = items.value.length;
    error.value = '';
  } catch (cause) {
    if (request.signal.aborted || owner !== props.session || origin !== folder.value) return;
    if (origin && cause instanceof ApiError && cause.status === 404) openFolder(null);
    else if (!quiet) error.value = describeError(cause).message;
  } finally {
    if (controller === request) {
      controller = undefined;
      loading.value = false;
    }
  }
}
let loadedKey = '';
watch(
  [() => props.session, folder, active],
  (_, previous, onCleanup) => {
    const owner = props.session;
    const ownerChanged = owner !== previous?.[0];
    const folderChanged = folder.value !== previous?.[1];
    let disposed = false;
    controller?.abort();
    cancelOperations();
    loading.value = false;

    if (!active.value) return;
    drag.cancel();
    folderAction.value = undefined;
    cleanupOpen.value = false;
    if (ownerChanged) {
      loadedKey = '';
      folders.value = [];
      uploadedNames.value.clear();
    }
    deleteTargets.value = [];
    linkOpen.value = false;
    localPath.value = '';
    linkError.value = '';
    if (ownerChanged || folderChanged) selected.value = null;

    const currentKey = `${owner}\0${folder.value ?? ''}\0${includeHidden.value}`;
    const reuseLoaded = !ownerChanged && !folderChanged && loadedKey === currentKey;

    if (reuseLoaded) {
      if (props.embedded && saved.value.selected) saved.value.selected = '';
      if (!selected.value && !selecting.value && next.value === null) {
        void load(false, true);
        void bookmarks.load();
      }
    } else {
      restoringListing.value = true;
      loading.value = false;
      items.value = [];
      next.value = null;
      total.value = 0;
      const restored = { ...saved.value };
      filter.value = filters.includes(restored.filter as (typeof filters)[number])
        ? (restored.filter as (typeof filters)[number])
        : 'all';
      void (async () => {
        await load();
        if (disposed) return;
        while (
          !disposed &&
          props.session === owner &&
          next.value !== null &&
          items.value.length < Math.min(restored.loaded, 2000)
        ) {
          const before = items.value.length;
          await load(true);
          if (items.value.length === before) break;
        }
        if (disposed || props.session !== owner) return;
        loadedKey = `${owner}\0${folder.value ?? ''}\0${includeHidden.value}`;
        restoringListing.value = false;
        saved.value.scroll = restored.scroll;
        if (restored.selected && !props.embedded) {
          try {
            const blob = items.value.find((item) => item.id === restored.selected) ?? {
              ...(await blobMetadata(`${owner}/${restored.selected}`)),
              modified_at: 0,
              name: restored.name,
            };
            if (!disposed && props.session === owner && saved.value.selected === restored.selected)
              selected.value = blob;
          } catch {
            if (!disposed && props.session === owner && saved.value.selected === restored.selected) {
              saved.value.selected = '';
            }
          }
        } else if (props.embedded && saved.value.selected) {
          saved.value.selected = '';
        }
        await nextTick();
        restoreGrid();
      })();
    }
    const timer = setInterval(() => {
      if (
        active.value &&
        document.visibilityState !== 'hidden' &&
        !selected.value &&
        !selecting.value &&
        next.value === null
      ) {
        void load(false, true);
        void bookmarks.load();
      }
    }, 15000);
    onCleanup(() => {
      disposed = true;
      clearInterval(timer);
      controller?.abort();
    });
  },
  { immediate: true },
);
watch(
  [() => props.pendingTarget, () => props.open],
  async ([pending, open], _, cleanup) => {
    if (!pending || !open) return;
    let current = true;
    cleanup(() => {
      current = false;
      opening++;
    });
    try {
      if (!pending.withinVisit) visit.reset();
      await openTarget(pending.target, undefined, pending.view, !!pending.withinVisit);
    } catch (cause) {
      if (current) toast(describeError(cause).message, { tone: 'error' });
    } finally {
      if (current) emit('targetHandled', pending.request);
    }
  },
  { immediate: true, flush: 'post' },
);
</script>

<template>
  <div class="library-embedded">
    <Teleport v-if="usesHostHeaderActions && (showHeaderActions ?? open)" :to="headerActions!">
      <button
        type="button"
        class="btn ghost icon-only library-quick-switch-trigger"
        :aria-label="tr('快速切换文件', 'Quick switch files')"
        :title="
          quickFilesHint.label.value
            ? `${tr('快速切换文件', 'Quick switch files')} (${quickFilesHint.label.value})`
            : tr('快速切换文件', 'Quick switch files')
        "
        :aria-keyshortcuts="quickFilesHint.aria.value"
        @click="bus.emit('library.quick-switch', { session })"
      >
        <Icon name="search" />
      </button>
      <Menu :items="libraryActions" content-class="library-menu" @select="libraryAction">
        <template #trigger>
          <button
            type="button"
            class="btn ghost icon-only library-menu-trigger"
            :class="{ active: selecting || filterSummary }"
            :aria-label="tr('文件库操作', 'Library actions')"
            :title="tr('文件库操作', 'Library actions')"
            :aria-busy="uploading"
          >
            <Icon :name="uploading ? 'loader-circle' : 'ellipsis-vertical'" :class="{ spin: uploading }" />
          </button>
        </template>
      </Menu>
    </Teleport>
    <header v-if="!usesHostHeaderActions" class="library-embedded-bar" data-sheet-drag-ignore>
      <button
        v-if="
          selected ||
          inlineImage ||
          localDirectory ||
          (mobile && (visit.canBack.value || selecting || folder || filter === 'bookmarks'))
        "
        type="button"
        class="btn ghost icon-only"
        :aria-label="i18n.t('library.back')"
        @click="back"
      >
        <Icon name="arrow-left" />
      </button>
      <span v-if="inlineImage" class="library-file-title">{{ title }}</span>
      <span v-else-if="!selected && localDirectory" class="library-file-title" :title="localDirectory.path"
        ><span>{{ localDirectory.path }}</span></span
      >
      <span v-else-if="!selected" class="library-bar-label">
        {{
          filter === 'bookmarks'
            ? tr('书签', 'Bookmarks')
            : trail.length
              ? trail.at(-1)?.name
              : total
                ? tr(`${total} 项`, `${total} items`)
                : i18n.t('library.title')
        }}
      </span>
      <span
        v-else
        class="library-file-title"
        :title="`${filename(selected)} · ${selected.mime_type} · ${fmtBytes(selected.byte_count)}`"
      >
        <span>{{ filename(selected) }}</span>
        <small v-if="selected.mime_type !== 'application/pdf' && !['side-chat', 'elicit'].includes(blobKind(selected))"
          >{{ selected.mime_type }} · {{ fmtBytes(selected.byte_count) }}</small
        >
      </span>
      <div v-if="selected || inlineImage" ref="mediaToolbar" class="library-media-toolbar" />
      <div class="library-bar-actions">
        <button
          v-if="!selected && !inlineImage && !localDirectory"
          type="button"
          class="btn ghost icon-only library-quick-switch-trigger"
          :aria-label="tr('快速切换文件', 'Quick switch files')"
          :title="
            quickFilesHint.label.value
              ? `${tr('快速切换文件', 'Quick switch files')} (${quickFilesHint.label.value})`
              : tr('快速切换文件', 'Quick switch files')
          "
          :aria-keyshortcuts="quickFilesHint.aria.value"
          @click="bus.emit('library.quick-switch', { session })"
        >
          <Icon name="search" />
        </button>
        <Menu
          v-if="!selected && !inlineImage && !localDirectory"
          :items="libraryActions"
          content-class="library-menu"
          @select="libraryAction"
        >
          <template #trigger>
            <button
              type="button"
              class="btn ghost icon-only library-menu-trigger"
              :class="{ active: selecting || filterSummary }"
              :aria-label="tr('文件库操作', 'Library actions')"
              :title="tr('文件库操作', 'Library actions')"
              :aria-busy="uploading"
            >
              <Icon :name="uploading ? 'loader-circle' : 'ellipsis-vertical'" :class="{ spin: uploading }" />
            </button>
          </template>
        </Menu>
        <Menu
          v-if="selected"
          :items="previewActions"
          :disabled="previewBusy"
          content-class="library-preview-menu"
          @select="previewAction"
        >
          <template #trigger>
            <button
              type="button"
              class="btn ghost icon-only library-preview-menu-trigger"
              :aria-label="tr('文件操作', 'File actions')"
              :title="tr('文件操作', 'File actions')"
              :aria-busy="previewBusy"
            >
              <Icon :name="previewBusy ? 'loader-circle' : 'ellipsis-vertical'" :class="{ spin: previewBusy }" />
            </button>
          </template>
        </Menu>
      </div>
    </header>
    <InlineImagePreview v-if="inlineImage" :image="inlineImage" :toolbar="mediaToolbar" />
    <template v-else-if="selected">
      <SessionBlobPreview
        ref="previewRef"
        :key="`${session}/${selected.id}`"
        :session="session"
        :blob="selected"
        :elicit-enabled="elicitEnabled"
        :name="filename(selected)"
        :toolbar="mediaToolbar"
        @metadata="
          (metadata) => {
            if (selected?.id === metadata.id) {
              selected = { ...selected, ...metadata };
              updateRecentFile(session, metadata.id, {
                name: filename(selected),
                mime_type: metadata.mime_type,
                byte_count: metadata.byte_count,
              });
            }
          }
        "
      />
    </template>
    <div v-else-if="localDirectory" class="library-scroll local-directory">
      <button
        data-workspace-item
        v-for="name in localDirectory.directories"
        :key="name"
        @click="openLocalChild(name, true)"
      >
        <FileTypeIcon :name="name" folder :size="16" /><span>{{ name }}</span
        ><Icon name="chevron-right" :size="14" />
      </button>
      <button data-workspace-item v-for="name in localDirectory.files" :key="name" @click="openLocalChild(name, false)">
        <FileTypeIcon :name="name" :size="16" /><span>{{ name }}</span>
      </button>
      <p v-if="!localDirectory.directories.length && !localDirectory.files?.length" class="library-empty">
        {{ tr('文件夹为空', 'Folder is empty') }}
      </p>
    </div>
    <template v-else>
      <div v-if="filterSummary" class="library-filter-status">
        <span><Icon name="filter" :size="14" />{{ filterSummary }}</span>
        <button class="btn ghost icon-only sm" :aria-label="tr('清除筛选', 'Clear filter')" @click="clearFilters">
          <Icon name="x" :size="14" />
        </button>
      </div>
      <nav v-if="folder" class="library-path" :aria-label="tr('文件夹路径', 'Folder path')">
        <button
          v-if="folder"
          type="button"
          class="btn ghost icon-only sm library-parent"
          :aria-label="tr('到父目录', 'Go to parent folder')"
          :title="tr('到父目录', 'Go to parent folder')"
          @click="navigate(parentFolder)"
        >
          <Icon name="arrow-left" />
        </button>
        <button
          type="button"
          class="btn ghost sm"
          data-drop-place="/"
          :class="{ 'drop-target': drag.over.value === null }"
          @click="navigate(() => openFolder(null))"
          @dragenter="drag.hover($event, null)"
          @dragover="drag.hover($event, null)"
          @dragleave="drag.leave($event, null)"
          @drop="drag.drop($event, null)"
        >
          <Icon name="library" :size="14" />{{ i18n.t('library.title') }}
        </button>
        <template v-for="part in trail" :key="part.id">
          <Icon name="chevron-right" :size="12" />
          <button
            type="button"
            class="btn ghost sm"
            :data-drop-place="part.id"
            :class="{ 'drop-target': drag.over.value === part.id }"
            @click="navigate(() => openFolder(part.id))"
            @dragenter="drag.hover($event, part.id)"
            @dragover="drag.hover($event, part.id)"
            @dragleave="drag.leave($event, part.id)"
            @drop="drag.drop($event, part.id)"
          >
            {{ part.name }}
          </button>
        </template>
      </nav>
      <LibraryLinkedFolder
        v-if="linkedFolder"
        :path="linkedLocation.path"
        @browse="
          (path) =>
            navigate(() => {
              linkedLocation.path = path;
            })
        "
        :session="session"
        :folder="linkedFolder"
        :filter="filter"
        :revision="linkedRevision"
        @open="openLinkedChild"
      />
      <Menu v-else context :items="libraryActions" content-class="library-menu" @select="libraryAction">
        <div
          ref="gridViewport"
          class="library-scroll"
          :class="[{ selecting }, `library-view-${view}`]"
          :data-drop-place="folder ?? '/'"
          @scroll.passive="rememberGrid"
          @dragover="!$event.defaultPrevented && drag.hover($event, folder)"
          @drop="!$event.defaultPrevented && drag.drop($event, folder)"
        >
          <div
            v-if="bookmarks.error.value && !folder && (filter === 'all' || filter === 'bookmarks')"
            class="library-empty"
            role="alert"
          >
            <p>{{ bookmarks.error.value }}</p>
            <button class="btn sm" @click="bookmarks.load()">{{ i18n.t('common.retry') }}</button>
          </div>
          <div v-if="error" class="library-empty" role="alert">
            <p>{{ error }}</p>
            <button class="btn sm" @click="load()">{{ i18n.t('common.retry') }}</button>
          </div>
          <p
            v-else-if="(loading || bookmarks.loading.value) && !catalogItems.length"
            class="library-empty"
            role="status"
          >
            {{ i18n.t('common.loading') }}
          </p>
          <p v-else-if="!catalogItems.length && !gridFolders.length" class="library-empty">
            {{ i18n.t(items.length || bookmarks.items.value.length ? 'library.noMatches' : 'library.empty') }}
          </p>
          <div ref="gridRef" class="library-grid" :style="grid.style.value">
            <Menu
              v-for="item in visibleFolders"
              :key="item.id"
              context
              :items="folderMenu(item)"
              :disabled="selecting"
              @select="actFolder($event, item)"
            >
              <div
                class="library-card library-folder"
                :data-grid-key="`f:${item.id}`"
                :class="{
                  'drop-target': drag.over.value === item.id,
                  'drop-rejected': drag.rejectedOver.value === item.id,
                  'is-dragging': isDragging(item.id),
                }"
                :data-drop-place="item.id"
                :data-drop-opens="item.linked_path ? undefined : ''"
                @dragenter="drag.hover($event, item.id, !item.linked_path)"
                @dragover="drag.hover($event, item.id)"
                @dragleave="drag.leave($event, item.id)"
                @drop="drag.drop($event, item.id)"
              >
                <span v-if="drag.rejectedOver.value === item.id" class="library-drop-hint" aria-hidden="true">
                  {{ tr('链接目录只读', 'Read-only link') }}
                </span>
                <button
                  type="button"
                  data-workspace-item
                  class="library-item"
                  :data-folder-id="item.id"
                  draggable="true"
                  @click="navigate(() => openFolder(item.id))"
                  @dragstart="dragFolder(item, $event)"
                  @touchstart.passive="!selecting && pressFolder(item, $event)"
                >
                  <LibraryFolderThumbnail v-if="view === 'icons'" />
                  <FileTypeIcon
                    v-else
                    :name="item.name"
                    folder
                    class="library-file-icon"
                    :size="view === 'compact' ? 19 : 26"
                  />
                  <span class="library-filename">{{ item.name }}</span>
                  <span class="library-filesize"
                    ><Icon v-if="item.linked_path" name="link" :size="12" />{{
                      item.linked_path ? tr('链接文件夹', 'Linked folder') : tr('文件夹', 'Folder')
                    }}</span
                  >
                </button>
                <Menu :items="folderMenu(item)" @select="actFolder($event, item)">
                  <template #trigger
                    ><button
                      type="button"
                      class="library-item-menu btn ghost icon-only"
                      :aria-label="tr('文件夹操作', 'Folder actions')"
                    >
                      <Icon name="ellipsis-vertical" :size="16" /></button
                  ></template>
                </Menu>
              </div>
            </Menu>
            <template v-for="blob in visibleItems" :key="blob.id">
              <div
                v-if="isUpload(blob)"
                class="library-card library-uploading"
                :data-grid-key="`u:${blob.id}`"
                role="status"
              >
                <div class="library-item">
                  <img v-if="blob.preview && view === 'icons'" :src="blob.preview" alt="" />
                  <Icon v-else name="loader-circle" class="library-file-icon spin" />
                  <span class="library-filename">{{ blob.name }}</span>
                  <span class="library-filesize">{{ tr('正在上传…', 'Uploading…') }}</span>
                </div>
              </div>
              <Menu
                v-else-if="isBookmark(blob)"
                context
                :items="bookmarks.actions()"
                :disabled="selecting || bookmarks.busy.value.has(blob.id) || bookmarks.pending(blob.id)"
                @select="bookmarks.action($event, blob)"
              >
                <div class="library-card library-bookmark" :data-grid-key="`b:${blob.id}`">
                  <button
                    type="button"
                    data-workspace-item
                    class="library-item bookmark-open"
                    :data-bookmark-id="blob.id"
                    :aria-label="blob.name"
                    :disabled="selecting || bookmarks.busy.value.has(blob.id) || bookmarks.pending(blob.id)"
                    @click="bookmarks.locate(blob)"
                  >
                    <LibraryDocumentThumbnail v-if="view === 'icons'" :text="blob.text" bookmark />
                    <Icon v-else class="library-file-icon" name="bookmark" :size="view === 'compact' ? 22 : 32" />
                    <span class="library-filename" :title="blob.name">{{ blob.name }}</span>
                    <span v-if="view === 'details'" class="library-file-details">{{
                      fmtDateTime(blob.created_at)
                    }}</span>
                    <span class="library-filesize">{{
                      bookmarks.pending(blob.id)
                        ? tr('正在添加…', 'Adding…')
                        : blob.block == null
                          ? tr('消息书签', 'Message bookmark')
                          : tr('片段书签', 'Excerpt bookmark')
                    }}</span>
                  </button>
                  <Menu
                    v-if="!selecting && !bookmarks.pending(blob.id)"
                    :items="bookmarks.actions()"
                    :disabled="bookmarks.busy.value.has(blob.id)"
                    @select="bookmarks.action($event, blob)"
                  >
                    <template #trigger
                      ><button
                        class="library-item-menu btn ghost icon-only"
                        :aria-label="tr('书签操作', 'Bookmark actions')"
                      >
                        <Icon name="ellipsis-vertical" :size="16" /></button
                    ></template>
                  </Menu>
                </div>
              </Menu>
              <Menu
                v-else
                context
                :items="menuItems(blob)"
                :disabled="selecting || updating.has(blob.id)"
                @select="act($event, blob)"
              >
                <div
                  class="library-card"
                  :data-grid-key="`i:${blob.id}`"
                  :class="{
                    'library-hidden': blob.visible === false,
                    chosen: chosen.has(blob.id),
                    'is-dragging': isDragging(blob.id),
                  }"
                >
                  <div v-if="blob.pinned || blob.visible === false" class="library-badges">
                    <span v-if="blob.pinned" :title="tr('已置顶', 'Pinned')"><Icon name="pin" :size="13" /></span>
                    <span v-if="blob.visible === false" :title="tr('未在库中展示', 'Hidden from Library')"
                      ><Icon name="eye-off" :size="13"
                    /></span>
                  </div>
                  <button
                    type="button"
                    data-workspace-item
                    class="library-item"
                    :data-blob-id="blob.id"
                    draggable="true"
                    :aria-pressed="selecting ? chosen.has(blob.id) : undefined"
                    :aria-label="filename(blob)"
                    :title="blob.local_path || undefined"
                    @mousedown="($event.shiftKey || $event.button === 1) && $event.preventDefault()"
                    @dragstart="dragFile(blob, $event)"
                    @touchstart.passive="pressFile(blob, $event)"
                    @auxclick="auxActivateBlob(blob, $event)"
                    @click="activateBlob(blob, $event)"
                  >
                    <LibraryThumbnail v-if="view === 'icons'" :session="session" :blob="blob" :elicit="summary(blob)" />
                    <FileTypeIcon
                      v-else
                      class="library-file-icon"
                      :name="filename(blob)"
                      :mime="blob.mime_type"
                      :size="view === 'compact' ? 19 : 26"
                    />
                    <span v-if="selecting" class="library-check" aria-hidden="true"
                      ><Icon v-if="chosen.has(blob.id)" name="check" :size="14"
                    /></span>
                    <span class="library-filename" :title="filename(blob)">{{
                      blobKind(blob) === 'elicit' ? filename(blob).replace(/\.elicit\.json$/, '') : filename(blob)
                    }}</span>
                    <span v-if="view === 'details'" class="library-file-details"
                      >{{
                        blobKind(blob) === 'elicit'
                          ? i18n.t('library.kind.elicit')
                          : blobKind(blob) === 'side-chat'
                            ? i18n.t('library.kind.side-chat')
                            : blob.mime_type
                      }}
                      · {{ fmtDateTime(blob.modified_at) }}</span
                    >
                    <span class="library-filesize"
                      ><Icon v-if="blobKind(blob) === 'elicit'" name="elicit" :size="13" /><Icon
                        v-else-if="blob.linked"
                        name="link"
                        :size="12"
                      />{{
                        blobKind(blob) === 'elicit'
                          ? i18n.t('library.kind.elicit')
                          : blobKind(blob) === 'side-chat'
                            ? i18n.t('library.kind.side-chat')
                            : blobKind(blob) === 'website'
                              ? tr('本地网站', 'Local website')
                              : blob.available === false
                                ? i18n.t('library.unavailable')
                                : fmtBytes(blob.byte_count)
                      }}</span
                    >
                  </button>
                  <Menu
                    v-if="!selecting"
                    :items="menuItems(blob)"
                    :disabled="updating.has(blob.id)"
                    :label="i18n.t('library.fileActions')"
                    @select="act($event, blob)"
                  >
                    <template #trigger>
                      <button
                        type="button"
                        class="library-item-menu btn ghost icon-only"
                        :aria-label="i18n.t('library.fileActions')"
                      >
                        <Icon name="ellipsis-vertical" :size="16" />
                      </button>
                    </template>
                  </Menu>
                </div>
              </Menu>
            </template>
          </div>
          <button
            v-if="next !== null && filter !== 'bookmarks'"
            type="button"
            data-workspace-item
            class="btn library-more"
            :disabled="loading"
            @click="load(true)"
          >
            {{ i18n.t(loading ? 'common.loading' : 'library.more') }}
          </button>
        </div>
      </Menu>
    </template>
    <div v-if="selecting && !selected" class="library-selection-wrap">
      <div class="library-selection" role="toolbar" :aria-label="tr('已选文件操作', 'Selected file actions')">
        <div class="library-selection-head">
          <button
            type="button"
            class="btn ghost icon-only"
            :aria-label="tr('退出多选', 'Stop selecting')"
            :title="tr('退出多选（Esc）', 'Stop selecting (Esc)')"
            @click="stopSelecting"
          >
            <Icon name="x" />
          </button>
          <span role="status">{{
            tr(`已选 ${chosenFiles.length} 个文件`, `${chosenFiles.length} files selected`)
          }}</span>
          <button type="button" class="btn ghost library-select-all" :disabled="!shown.length" @click="chooseAll">
            {{
              allChosen
                ? tr('取消全选', 'Clear all')
                : next !== null
                  ? tr('全选已加载', 'Select loaded')
                  : tr('全选', 'Select all')
            }}
          </button>
        </div>
        <div class="library-selection-actions">
          <button
            type="button"
            class="btn library-batch-move"
            :disabled="!chosenFiles.length"
            @click="folderAction = { kind: 'move', ids: [...chosen], from: folder }"
          >
            <Icon name="folder" />{{ tr('移动', 'Move') }}
          </button>
          <button
            type="button"
            class="btn library-batch-mention"
            :disabled="!chosenFiles.length"
            :title="i18n.t('library.mention')"
            @click="mentionChosen"
          >
            <Icon name="at-sign" />{{ tr('提及', 'Mention') }}
          </button>
          <button
            type="button"
            class="btn library-batch-pin"
            :disabled="!chosenFiles.length"
            @click="actOnChosen(allPinned ? 'unpin' : 'pin')"
          >
            <Icon name="pin" />{{ allPinned ? tr('取消置顶', 'Unpin') : tr('置顶', 'Pin') }}
          </button>
          <button
            type="button"
            class="btn library-batch-visible"
            :disabled="!chosenFiles.length"
            @click="actOnChosen(allHidden ? 'show' : 'hide')"
          >
            <Icon :name="allHidden ? 'eye' : 'eye-off'" />{{ allHidden ? tr('显示', 'Show') : tr('隐藏', 'Hide') }}
          </button>
          <button
            type="button"
            class="btn danger library-batch-delete"
            :disabled="!chosenFiles.length"
            @click="deleteTargets = [...chosenFiles]"
          >
            <Icon name="trash-2" />{{ tr('删除', 'Delete') }}
          </button>
        </div>
      </div>
    </div>
  </div>
  <LibraryRenameDialog
    :open="!!bookmarks.editing.value"
    :name="bookmarks.editing.value?.name ?? ''"
    :save="bookmarks.rename"
    @close="bookmarks.editing.value = undefined"
    @saved="bookmarks.load()"
  />
  <LibraryRenameDialog
    :open="!!renameTarget"
    :name="renameTarget ? filename(renameTarget) : ''"
    :save="renameFile"
    @close="renameTarget = undefined"
  />
  <LibraryFolderDialog
    :session="session"
    :parent="folder"
    :folders="folders"
    :action="folderAction"
    :move-files="
      folderAction?.kind === 'move' && folderAction.ids.every((id) => items.some((item) => item.id === id))
        ? moveFiles
        : undefined
    "
    @close="folderAction = undefined"
    @changed="folderChanged"
  />
  <LibraryWebsiteDialog
    v-if="addingWebsite"
    :key="session"
    :session="session"
    :parent="folder"
    @close="addingWebsite = false"
    @saved="
      addingWebsite = false;
      reload();
    "
  />
  <LibraryCleanupDialog :session="session" :open="cleanupOpen" @close="cleanupOpen = false" @cleaned="folderChanged" />
  <Teleport to="body">
    <div
      v-if="drag.ghost.value"
      class="sl-touch-ghost"
      :style="{ transform: `translate(${drag.ghost.value.x}px, ${drag.ghost.value.y}px)` }"
      aria-hidden="true"
    >
      <i
        v-if="drag.ghost.value.glyph"
        class="sl-drag-glyph"
        :style="drag.ghost.value.color ? { color: drag.ghost.value.color } : undefined"
        >{{ drag.ghost.value.glyph }}</i
      >
      <Icon v-else name="folder" />
      <span class="sl-touch-ghost-label">{{ drag.ghost.value.label }}</span>
      <span v-if="drag.ghost.value.count > 1" class="sl-drag-count">{{ drag.ghost.value.count }}</span>
    </div>
  </Teleport>
  <Modal
    compact
    :open="deleteTargets.length > 0"
    :title="
      deleteTargets.length === 1
        ? tr(`删除「${filename(deleteTargets[0]!)}」？`, `Delete “${filename(deleteTargets[0]!)}”?`)
        : tr(`删除 ${deleteTargets.length} 个文件？`, `Delete ${deleteTargets.length} files?`)
    "
    @close="deleteTargets = []"
  >
    <p>
      {{
        tr(
          '文件将从此会话的库中永久删除；链接文件的原文件会保留。',
          'Files will be permanently removed from this session’s Library. Linked originals will be kept.',
        )
      }}
    </p>
    <template #footer>
      <button type="button" class="btn ghost" @click="deleteTargets = []">
        {{ tr('取消', 'Cancel') }}
      </button>
      <button
        type="button"
        class="btn danger solid library-confirm-delete"
        @click="actOnChosen('delete', [...deleteTargets])"
      >
        {{ tr('删除', 'Delete') }}
      </button>
    </template>
  </Modal>
  <Modal
    compact
    :open="linkOpen"
    :sheet="mobile"
    :dismissable="!linking"
    :title="i18n.t('library.linkFile')"
    @close="linkOpen = false"
  >
    <form :id="linkFormId" class="library-link-form" @submit.prevent="addLink">
      <p>
        {{ i18n.t('library.linkHint') }}
      </p>
      <div class="library-path-picker">
        <textarea
          v-model="localPath"
          rows="4"
          class="input"
          data-initial-focus
          :aria-label="i18n.t('library.localPath')"
          :placeholder="
            tr('文件或文件夹路径，每行一个（最多 100 项）', 'File or folder paths, one per line (up to 100)')
          "
          :disabled="linking"
        />
        <DirectoryPicker
          :model-value="linkPaths[0] ?? ''"
          :selected-paths="linkPaths"
          multiple
          mode="entry"
          side="bottom"
          :disabled="linking"
          @select-paths="chooseLinks"
        >
          <template #trigger
            ><button
              type="button"
              class="btn ghost icon-only"
              :disabled="linking"
              :aria-label="i18n.t('library.browseFiles')"
              :title="i18n.t('library.browseFiles')"
            >
              <Icon name="folder" /></button
          ></template>
        </DirectoryPicker>
      </div>
      <p v-if="linkError" role="alert" class="library-link-error">{{ linkError }}</p>
    </form>
    <template #footer>
      <button type="button" class="btn ghost" :disabled="linking" @click="linkOpen = false">
        {{ tr('取消', 'Cancel') }}
      </button>
      <button
        :form="linkFormId"
        type="submit"
        class="btn primary"
        :disabled="linking || !linkPaths.length || linkPaths.length > 100"
      >
        {{ linking ? i18n.t('common.loading') : tr(`链接 ${linkPaths.length} 项`, `Link ${linkPaths.length} items`) }}
      </button>
    </template>
  </Modal>
</template>

<style scoped>
.library-embedded {
  flex: 1;
  min-height: 0;
  min-width: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.library-embedded-bar {
  flex: none;
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 40px;
  padding: 4px 10px 4px 14px;
  border-bottom: 1px solid var(--line);
}
.library-embedded-bar :deep(.btn.icon-only) {
  width: 30px;
  height: 30px;
  min-height: 30px;
  padding: 0;
  border-radius: 8px;
}
.library-embedded-bar :deep(.btn.icon-only .icon) {
  width: 16px;
  height: 16px;
}
@media (max-width: 899px) {
  .library-embedded-bar {
    min-height: 44px;
    padding: 4px 8px 4px 14px;
  }
  .library-embedded-bar :deep(.btn.icon-only) {
    width: 34px;
    height: 34px;
    min-height: 34px;
    border-radius: 9px;
  }
  .library-embedded-bar :deep(.btn.icon-only .icon) {
    width: 17px;
    height: 17px;
  }
}
.library-bar-label {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12.5px;
  font-weight: 500;
  color: var(--fg-muted);
}
.library-bar-actions {
  flex: none;
  display: flex;
  align-items: center;
  gap: 2px;
}
.library-uploading img {
  width: 100%;
  max-height: 88px;
  object-fit: contain;
}
.local-directory button {
  display: flex;
  width: 100%;
  align-items: center;
  gap: 10px;
  min-height: 40px;
  padding: 6px 12px;
  background: transparent;
  border: 0;
  border-bottom: 1px solid var(--line);
  color: var(--fg);
  text-align: start;
  cursor: pointer;
}
@media (hover: hover) {
  .local-directory button:hover {
    background: var(--bg-hover);
  }
}
.local-directory button span {
  flex: 1;
  overflow-wrap: anywhere;
}
.library-link-error {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.library-path-picker textarea {
  resize: vertical;
}
.library-path-picker {
  display: flex;
  align-items: center;
  gap: 8px;
}
.library-path-picker .input {
  flex: 1;
  min-width: 0;
}
.library-path-picker .btn {
  flex: none;
}
.library-filter-status {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 14px;
  border-bottom: 1px solid var(--line);
}
.library-filter-status > span {
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--fg-muted);
  font-size: 12px;
}
.library-menu-trigger.active {
  background: var(--accent-soft);
  color: var(--accent);
}
.library-badges {
  position: absolute;
  inset: 6px auto auto 6px;
  display: flex;
  gap: 4px;
  z-index: 1;
  pointer-events: none;
}
.library-badges span {
  display: flex;
  padding: 4px;
  border-radius: 5px;
  background: var(--bg-raised);
  color: var(--fg-muted);
}
.library-hidden :deep(.library-thumbnail) {
  opacity: 0.65;
}
.library-item-menu {
  position: absolute;
  bottom: 0;
  right: 0;
  width: 28px;
  height: 28px;
}
.library-scroll {
  position: relative;
  flex: 1;
  min-height: 0;
  overflow: auto;
  overscroll-behavior: contain;
  padding: 12px 14px 16px;
}
.library-card {
  width: 100%;
  max-width: 180px;
  position: relative;
  min-width: 0;
  transition:
    opacity 150ms ease,
    transform 150ms var(--ease-out),
    background 140ms ease;
}
.library-card.is-dragging {
  opacity: 0.36;
  transform: scale(0.96);
}
.library-leaving-ghost {
  position: absolute;
  pointer-events: none;
  z-index: 2;
  margin: 0;
}
.library-path {
  display: flex;
  align-items: center;
  gap: 2px;
  padding: 6px 10px;
  border-bottom: 1px solid var(--line);
  overflow-x: auto;
  flex: none;
}
.library-path .btn {
  flex: none;
  white-space: nowrap;
}
.library-path .drop-target {
  background: var(--accent-soft);
  color: var(--accent);
  border-radius: 10px;
}
.library-folder.drop-target {
  background: color-mix(in srgb, var(--accent-soft) 80%, transparent);
  color: var(--accent);
  border-radius: 12px;
  outline: 2px solid var(--accent);
  outline-offset: 2px;
  transform: scale(1.03);
}
.library-folder.drop-rejected {
  opacity: 0.55;
  border-radius: 12px;
  outline: 1.5px dashed var(--line-strong);
  outline-offset: 2px;
}
.library-drop-hint {
  position: absolute;
  inset: 8px 8px auto 8px;
  z-index: 2;
  padding: 3px 7px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--bg-overlay) 92%, transparent);
  border: 1px solid var(--line-strong);
  color: var(--fg-muted);
  font-size: 11px;
  font-weight: 500;
  text-align: center;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  pointer-events: none;
}
.library-file-icon {
  color: var(--fg-muted);
  grid-column: 1;
  grid-row: 1 / 3;
  place-self: center;
}
.library-file-details {
  font-size: 11px;
  line-height: 18px;
  color: var(--fg-subtle);
  grid-column: 2;
  grid-row: 2;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
:is(.library-view-compact, .library-view-details) .library-card {
  max-width: none;
  border-radius: 8px;
}
:is(.library-view-compact, .library-view-details) .library-item {
  display: grid;
  grid-template-columns: 32px minmax(0, 1fr) auto;
  column-gap: 8px;
  row-gap: 0;
  height: 100%;
  padding: 3px 34px 3px 6px;
  border-radius: 8px;
}
:is(.library-view-compact, .library-view-details) .library-filename {
  grid-column: 2;
  grid-row: 1;
}
:is(.library-view-compact, .library-view-details) .library-filesize {
  grid-column: 3;
  grid-row: 1 / 3;
  white-space: nowrap;
}
:is(.library-view-compact, .library-view-details) .library-item-menu {
  top: 50%;
  bottom: auto;
  transform: translateY(-50%);
}
:is(.library-view-compact, .library-view-details) .library-card.chosen {
  background: var(--accent-soft);
}
:is(.library-view-compact, .library-view-details) .library-check {
  top: 50%;
  right: 6px;
  transform: translateY(-50%);
}
:is(.library-view-compact, .library-view-details) .library-badges {
  inset: 2px auto auto 4px;
}
.library-view-compact .library-item {
  grid-template-rows: 1fr;
  grid-template-columns: 24px minmax(0, 1fr) auto;
}
.library-view-compact :is(.library-file-icon, .library-filesize) {
  grid-row: 1;
}
.library-view-details .library-item {
  grid-template-rows: 1fr 1fr;
}
.library-view-details .library-folder .library-filename {
  grid-row: 1 / 3;
}
@media (hover: hover) {
  :is(.library-view-compact, .library-view-details) .library-item:hover {
    background: var(--bg-hover);
  }
}
.library-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 112px), 1fr));
  gap: 18px 12px;
}
.library-item {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 5px;
  min-width: 0;
  width: 100%;
  padding: 0;
  border: 0;
  background: none;
  text-align: left;
  cursor: pointer;
  border-radius: 12px;
}
.library-item:focus-visible,
.local-directory button:focus-visible {
  outline: none;
  background: var(--bg-hover);
}
@media (forced-colors: active) {
  .library-item:focus-visible .library-filename,
  .local-directory button:focus-visible span {
    text-decoration: underline;
  }
}
.library-filename {
  width: 100%;
  padding: 0 2px;
  font-size: 12px;
  line-height: 18px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
/* The icon-grid overflow menu spans the lower edge of the filename too. */
.library-view-icons .library-card:has(.library-item-menu) .library-filename {
  padding-inline-end: 28px;
}
.library-link-form {
  display: grid;
  gap: 12px;
}
.library-link-form p {
  font-size: 12px;
  line-height: 1.6;
  margin: 0;
  color: var(--fg-muted);
}
.library-filesize {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 0 2px;
  font-size: 11px;
  line-height: 16px;
  color: var(--fg-muted);
}
.selecting .library-item {
  user-select: none;
}
.library-card.chosen :is(.library-file-icon, .library-filename, .library-filesize > .icon) {
  --file-icon-color: var(--accent);
  color: var(--accent);
}
.library-card.chosen :deep(.library-thumbnail) {
  color: var(--accent);
  background-color: var(--accent-soft);
}
.library-check {
  position: absolute;
  top: 8px;
  right: 8px;
  display: grid;
  place-items: center;
  width: 22px;
  height: 22px;
  border: 1px solid var(--fg-subtle);
  border-radius: 6px;
  background: var(--bg-raised);
  color: var(--bg);
  pointer-events: none;
}
.chosen .library-check {
  border-color: var(--accent);
  background: var(--accent);
}
.library-selection-wrap {
  flex: none;
  padding: 8px 12px max(12px, env(safe-area-inset-bottom));
}
.library-selection {
  width: 100%;
  max-width: 480px;
  margin-inline: auto;
  padding: 8px 10px 10px;
  border: 1px solid var(--line-strong);
  border-radius: 18px;
  background: var(--bg-raised);
  box-shadow: var(--shadow-pop);
}
.library-selection-head,
.library-selection-actions {
  display: flex;
  align-items: center;
  gap: 6px;
}
.library-selection-head {
  margin-bottom: 8px;
  font-size: 12px;
}
.library-selection-head > span {
  flex: 1;
  min-width: 0;
}
.library-selection-head .btn {
  flex: none;
}
.library-selection-actions {
  flex-wrap: wrap;
}
.library-selection-actions .btn {
  flex: 1 0 auto;
  min-height: 32px;
  padding: 6px 8px;
  font-size: 12px;
  gap: 4px;
}
.library-selection-actions .icon {
  width: 16px;
  height: 16px;
}
@media (hover: hover) {
  .library-item:hover :deep(.library-thumbnail) {
    border-color: var(--accent);
  }
}
.library-empty {
  padding: 24px 8px;
  color: var(--fg-muted);
  text-align: center;
  font-size: 13px;
}
.library-more {
  display: flex;
  margin: 20px auto 0;
}
.library-media-toolbar {
  flex: none;
  display: flex;
  align-items: center;
}
.library-media-toolbar:empty {
  display: none;
}
.library-file-title {
  display: flex;
  align-items: baseline;
  gap: 10px;
  min-width: 0;
}
.library-file-title > span {
  overflow: hidden;
  text-overflow: ellipsis;
}
.library-file-title small {
  flex: none;
  font-size: 11px;
  font-weight: 400;
  color: var(--fg-muted);
}
@container (max-width: 600px) {
  .library-file-title small {
    display: none;
  }
}
</style>
