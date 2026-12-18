import { computed, shallowRef, onBeforeUnmount, onScopeDispose, ref, watch, type Ref } from 'vue';
import { folderPathLabels } from '../../core/util/folderPaths.ts';
import { sessionBlobs } from '../../core/api/endpoints.ts';
import type { BlobPage, LibraryBlob, LibraryFolder } from '../../core/api/types.ts';
import type { EntryView } from '../../core/api/projections.ts';
import { bus } from '../../core/bus.ts';
import { tr } from '../../core/i18n/tr.ts';
import { peekCached, writeCached } from '../../core/util/responseCache.ts';
import { attachmentNames, blobKind, blobName } from './libraryFiles.ts';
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

export function usePaletteFiles(
  query: Ref<string>,
  open: Readonly<Ref<boolean>>,
  owner: Readonly<Ref<string>>,
  entries: Readonly<Ref<EntryView[]>>,
) {
  const rows = shallowRef<LibraryBlob[]>([]);
  const folders = shallowRef<LibraryFolder[]>([]);
  const recent = ref<Record<string, RecentFileRecord>>({});
  const loading = ref(false);
  const failed = ref(false);

  const names = computed(() => attachmentNames(entries.value));
  const folderPaths = computed(() => folderPathLabels(folders.value));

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
    elicit: tr('意图探索 决策树 elicit', 'Elicit decision tree'),
    'side-chat': tr('临时对话 btw', 'side chat btw'),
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
  type QuickFilesSnapshot = { rows: LibraryBlob[]; folders: LibraryFolder[] };
  const cacheKey = (session: string) => `quick-files:${session}`;
  let controller: AbortController | undefined;

  async function load() {
    const session = owner.value;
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
        if (request.signal.aborted || session !== owner.value) return;
        latestFolders = page.folders;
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
      if (session === owner.value && open.value) void load();
    }),
  );
  watch(
    () => [open.value, owner.value] as const,
    ([isOpen, session]) => {
      controller?.abort();
      if (!isOpen || !session) return;
      recent.value = recentFiles(session);
      void load();
    },
    { immediate: true },
  );
  onScopeDispose(() => controller?.abort());

  function choose(entry: QuickFileEntry): QuickFileSelection {
    rememberFileVisit(owner.value, {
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
    return {
      id: entry.id,
      name: entry.name,
      localPath: entry.blob.local_path ?? null,
      linkedFolder: entry.linkedFolder ?? null,
      linkedPath: entry.linkedPath ?? null,
    };
  }
  return { matches, loading, failed, load, choose };
}
