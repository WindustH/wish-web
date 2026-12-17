import type { QueuedAttachment } from '../../core/api/types.ts';
import { imageFormat, supportedImageMime, supportedModelImageMime } from '../../core/imageFormat.ts';
import { tr } from '../../core/i18n/tr.ts';
import { shouldAttachPastedText, pastedTextFile } from '../../core/pastedText.ts';
import { draftId, draftTokens, persistDraftFiles, readDraftFile } from '../../core/attachmentDraftStorage.ts';
import { getConnectionScope } from '../../core/connectionScope.ts';
import { attachmentDigest } from '../../core/attachmentDigest.ts';
import { ref, watch, onBeforeUnmount, type Ref } from 'vue';
import {
  attachmentDraftsFor,
  saveAttachmentDrafts as storeAttachmentDrafts,
  type AttachmentInput,
  type StoredAttachmentReference,
  type PickedAttachment,
} from '../../core/attachments.ts';
import { fmtBytes } from '../../core/util/fmt.ts';
import { blobUrl, imagePreviewUrl } from '../../core/api/endpoints.ts';
import { createAbortScope } from '../../core/util/abortScope.ts';
import { apiFetch } from '../../core/api/client.ts';
import { platform } from '../../platform/index.ts';
import { showError } from '../../ui/errorDialog.ts';
import { toast } from '../../ui/toast.ts';

// Keep browser memory bounded; large documents can be uploaded directly to the Library and referenced.
const MAX_BUFFERED_ATTACHMENT = 50 * 1024 * 1024;

export interface Attachment extends AttachmentInput {
  localUrl: string;
}

export interface AttachmentLimits {
  imageBytes: number;
  fileBytes: number;
  imageCount: number;
  fileCount: number;
}

// Unlike the explicit file picker, neither paste nor drop chooses an attachment mode.
export function transferAttachment(file: File): PickedAttachment {
  return {
    kind: supportedModelImageMime(file.type) ? 'image' : 'file',
    name: file.name || undefined,
    mime: file.type || 'application/octet-stream',
    size: file.size,
    read: () => file.arrayBuffer(),
  };
}

function attachmentUrl(item: AttachmentInput) {
  if (item.unavailable || (!item.previewBlob && !item.bytes.byteLength && (item.stored || item.reply))) return '';
  return URL.createObjectURL(item.previewBlob ?? new Blob([item.bytes], { type: item.mime }));
}

export function useComposerAttachments(sessionId: Ref<string>, limits: Ref<AttachmentLimits>) {
  let attachmentEpoch = 0;
  let reads = new AbortController();
  let pastedTextNumber = 0;
  const attachmentsOwnerId = ref(sessionId.value);

  const attachments = ref<Attachment[]>(attachmentDraftsFor<Attachment>(sessionId.value));
  const readingAttachments = ref(0);
  const deletedAttachments = new Map<string, Attachment>();

  function invalidateReads() {
    attachmentEpoch++;
    reads.abort();
    reads = new AbortController();
    readingAttachments.value = 0;
  }
  function beginRead() {
    const epoch = attachmentEpoch;
    readingAttachments.value++;
    return () => {
      if (epoch === attachmentEpoch) readingAttachments.value--;
    };
  }

  const revokeAll = (items: Attachment[]) => {
    for (const i of items) {
      if (i?.localUrl) URL.revokeObjectURL(i.localUrl);
    }
  };

  let warned = false;
  function saveAttachmentDrafts(owner: string, items: readonly Attachment[]) {
    storeAttachmentDrafts(owner, items, revokeAll);
    void persistDraftFiles(draftId(owner), items).catch(() => {
      if (warned) return;
      warned = true;
      toast(
        tr(
          '无法保存附件草稿，刷新后可能需要重新添加。',
          'Could not save draft attachments. You may need to reattach them after reloading.',
        ),
        { tone: 'warning' },
      );
    });
  }

  async function restoreDraftFiles(text: string) {
    const owner = attachmentsOwnerId.value;
    const id = draftId(owner);
    if (!attachments.value.length) {
      // Render atomic chips immediately. A user can keep typing or remove a
      // chip while IndexedDB opens, but cannot submit an incomplete draft.
      attachments.value = draftTokens(id)
        .filter((token) => text.includes(token))
        .map((placeholder) => ({
          placeholder,
          kind: placeholder.startsWith('<image-') ? 'image' : 'file',
          mime: '',
          bytes: new ArrayBuffer(0),
          localUrl: '',
          restoring: true,
        }));
    }
    const pending = attachments.value.filter((item) => item.restoring);
    if (!pending.length) return;
    const epoch = attachmentEpoch;
    const complete = beginRead();
    try {
      const files = await Promise.all(pending.map((item) => readDraftFile(id, owner, item.placeholder!)));
      if (epoch !== attachmentEpoch || id !== draftId(attachmentsOwnerId.value)) return;
      for (const [index, slot] of pending.entries()) {
        const active = attachments.value.includes(slot);
        const file = files[index];
        delete slot.restoring;
        if (!file) {
          slot.unavailable = true;
          slot.name = tr('附件不可用，请重新添加', 'Unavailable; attach again');
          continue;
        }
        Object.assign(slot, file, { localUrl: active ? attachmentUrl(file) : '' });
      }
      storeAttachmentDrafts(owner, attachments.value, revokeAll);
    } finally {
      complete();
    }
  }

  function hasAttachmentSpace(kind: 'image' | 'file') {
    const isImage = kind === 'image';
    const count = isImage ? limits.value.imageCount : limits.value.fileCount;
    if (attachments.value.filter((item) => item.kind === kind && !(item.reply && kind === 'file')).length >= count) {
      toast(
        tr(
          `最多添加 ${count} 个${isImage ? '图片' : '文件'}附件`,
          `Too many ${isImage ? 'images' : 'files'} (limit: ${count})`,
        ),
        { tone: 'warning' },
      );
      return false;
    }
    return true;
  }

  function attachmentAccepted(file: Pick<PickedAttachment, 'kind' | 'size'>) {
    const isImage = file.kind === 'image';
    const bytes = isImage ? limits.value.imageBytes : limits.value.fileBytes;
    if (file.size > bytes) {
      toast(tr(`附件超过大小限制（${fmtBytes(bytes)}）`, `Attachment exceeds size limit (${fmtBytes(bytes)})`), {
        tone: 'warning',
      });
      return false;
    }
    return hasAttachmentSpace(file.kind);
  }

  async function referenceAttachment(reference: StoredAttachmentReference, inserted: (token: string) => void) {
    if (reference.owner !== attachmentsOwnerId.value) return;
    const kind = supportedModelImageMime(reference.mime) ? 'image' : 'file';
    const existing = attachments.value.find(
      (item) => item.stored?.owner === reference.owner && item.stored.id === reference.id,
    );
    if (existing?.placeholder) {
      inserted(existing.placeholder);
      return;
    }
    const file = { kind, name: reference.name, mime: reference.mime, size: reference.size } as const;
    if (!attachmentAccepted(file)) return;
    const placeholder = `<${kind}-${reference.id}>`;
    const epoch = attachmentEpoch;
    const complete = beginRead();
    const scope = createAbortScope([reads.signal], 60_000);
    let localUrl = '';
    let previewBlob: Blob | undefined;
    try {
      if (kind === 'image') {
        const response = await apiFetch(imagePreviewUrl(blobUrl(`${reference.owner}/${reference.id}`), 384, false), {
          signal: scope.signal,
        });
        if (response.ok) {
          previewBlob = await response.blob();
          localUrl = URL.createObjectURL(previewBlob);
        }
      }
      if (epoch !== attachmentEpoch || scope.signal.aborted || reference.owner !== attachmentsOwnerId.value) {
        if (localUrl) URL.revokeObjectURL(localUrl);
        return;
      }
      if (attachments.value.some((item) => item.placeholder === placeholder) || !hasAttachmentSpace(kind)) {
        if (localUrl) URL.revokeObjectURL(localUrl);
        return;
      }
      attachments.value = [
        ...attachments.value,
        {
          ...file,
          bytes: new ArrayBuffer(0),
          previewBlob,
          localUrl,
          placeholder,
          stored: { owner: reference.owner, id: reference.id },
        },
      ];
      saveAttachmentDrafts(attachmentsOwnerId.value, attachments.value);
      inserted(placeholder);
    } catch (error) {
      if (epoch === attachmentEpoch) throw error;
    } finally {
      scope.dispose();
      complete();
    }
  }

  async function refillAttachments(items: QueuedAttachment[]) {
    deletedAttachments.clear();
    invalidateReads();
    const epoch = attachmentEpoch;
    const signal = reads.signal;
    revokeAll(attachments.value);
    attachments.value = [];
    saveAttachmentDrafts(attachmentsOwnerId.value, []);
    const complete = beginRead();
    try {
      for (const item of items) {
        if (signal.aborted) return;
        if (item.reply) {
          const placeholder = item.placeholder ?? `<reply-${item.reply.id}>`;
          if (!item.reply.imageId) {
            attachments.value = [
              ...attachments.value,
              {
                reply: item.reply,
                kind: 'file',
                name: item.reply.label,
                placeholder,
                mime: 'text/plain',
                bytes: new ArrayBuffer(0),
                localUrl: '',
              },
            ];
            saveAttachmentDrafts(attachmentsOwnerId.value, attachments.value);
            continue;
          }
          try {
            const scope = createAbortScope([signal], 60_000);
            let previewBlob: Blob;
            try {
              const response = await apiFetch(imagePreviewUrl(blobUrl(item.blob_id), 384, false), {
                signal: scope.signal,
              });
              if (!response.ok) throw new Error(`blob ${item.blob_id}: ${response.status}`);
              previewBlob = await response.blob();
            } finally {
              scope.dispose();
            }
            if (epoch !== attachmentEpoch || !hasAttachmentSpace('image')) continue;
            attachments.value = [
              ...attachments.value,
              {
                reply: item.reply,
                kind: 'image',
                name: item.reply.label,
                mime: item.mime_type || previewBlob.type || 'image/png',
                stored: { owner: item.blob_id.split('/')[0], id: item.reply.imageId },
                placeholder,
                bytes: new ArrayBuffer(0),
                previewBlob,
                localUrl: URL.createObjectURL(previewBlob),
              },
            ];
            saveAttachmentDrafts(attachmentsOwnerId.value, attachments.value);
          } catch {
            if (epoch === attachmentEpoch) {
              attachments.value = [
                ...attachments.value,
                {
                  reply: item.reply,
                  kind: 'image',
                  name: item.reply.label,
                  placeholder,
                  stored: { owner: item.blob_id.split('/')[0], id: item.reply.imageId },
                  mime: item.mime_type || 'image/png',
                  bytes: new ArrayBuffer(0),
                  localUrl: '',
                  unavailable: true,
                },
              ];
              saveAttachmentDrafts(attachmentsOwnerId.value, attachments.value);
              toast(
                tr(
                  '附件无法恢复，可能已被清理。请移除或重新添加原文件。',
                  'Attachment unavailable; it may have been cleaned up. Remove it or attach the original file again.',
                ),
                { tone: 'warning' },
              );
            }
          }
          continue;
        }
        const kind = item.kind;
        if (kind !== 'image' && kind !== 'file') continue;
        try {
          if (kind === 'file') {
            if (!hasAttachmentSpace('file')) continue;
            attachments.value.push({
              kind: 'file',
              perceive: item.perceive,
              name: item.filename ?? undefined,
              placeholder: item.placeholder,
              size: item.byte_count,
              mime: item.mime_type || 'application/octet-stream',
              stored: { owner: item.blob_id.split('/')[0], id: item.blob_id.split('/').at(-1)! },
              bytes: new ArrayBuffer(0),
              localUrl: '',
            });
            saveAttachmentDrafts(attachmentsOwnerId.value, attachments.value);
            continue;
          }
          const scope = createAbortScope([signal], 60_000);
          let previewBlob: Blob;
          try {
            const response = await apiFetch(imagePreviewUrl(blobUrl(item.blob_id), 384, false), {
              signal: scope.signal,
            });
            if (!response.ok) throw new Error(`blob ${item.blob_id}: ${response.status}`);
            previewBlob = await response.blob();
          } finally {
            scope.dispose();
          }
          if (epoch !== attachmentEpoch || !hasAttachmentSpace(kind)) continue;
          const mime = item.mime_type || 'image/png';
          attachments.value = [
            ...attachments.value,
            {
              kind,
              name: item.filename ?? undefined,
              mime,
              stored: { owner: item.blob_id.split('/')[0], id: item.blob_id.split('/').at(-1)! },
              placeholder: item.placeholder,
              bytes: new ArrayBuffer(0),
              size: item.byte_count,
              previewBlob,
              localUrl: URL.createObjectURL(previewBlob),
            },
          ];
          saveAttachmentDrafts(attachmentsOwnerId.value, attachments.value);
        } catch (error) {
          if (epoch === attachmentEpoch) {
            attachments.value.push({
              kind,
              name: item.filename ?? undefined,
              placeholder: item.placeholder,
              stored: { owner: item.blob_id.split('/')[0], id: item.blob_id.split('/').at(-1)! },
              mime: item.mime_type || 'application/octet-stream',
              bytes: new ArrayBuffer(0),
              localUrl: '',
              unavailable: true,
            });
            saveAttachmentDrafts(attachmentsOwnerId.value, attachments.value);
            toast(
              tr(
                '附件无法恢复，可能已被清理。请移除或重新添加原文件。',
                'Attachment unavailable; it may have been cleaned up. Remove it or attach the original file again.',
              ),
              { tone: 'warning' },
            );
          }
        }
      }
    } finally {
      complete();
    }
  }

  function replaceAttachments(items: AttachmentInput[]) {
    invalidateReads();
    deletedAttachments.clear();
    revokeAll(attachments.value);
    attachments.value = items.map((item) => ({
      ...item,
      localUrl: attachmentUrl(item),
    }));
    saveAttachmentDrafts(attachmentsOwnerId.value, attachments.value);
  }

  async function attach(
    action: 'image' | 'file' | 'camera' | 'video' | 'audio',
    inserted?: (placeholder: string) => void,
  ) {
    const epoch = attachmentEpoch;
    try {
      const kind = action === 'camera' || action === 'image' ? 'image' : 'file';
      const picked = await platform('fs').pickFiles(
        // Native WebViews dispatch still and video capture as distinct system intents.
        action === 'camera' || action === 'video'
          ? { accept: action === 'video' ? 'video/*' : 'image/*', capture: 'environment' }
          : action === 'audio'
            ? { accept: 'audio/*' }
            : {
                multiple: true,
                accept:
                  kind === 'image' ? 'image/png,image/jpeg,image/gif,image/webp,image/bmp,image/tiff,.tif,.tiff' : '',
              },
      );
      if (epoch !== attachmentEpoch) return;
      await readAttachments(
        picked.map((file: Omit<PickedAttachment, 'kind'>) => ({ ...file, kind })),
        inserted,
      );
    } catch (error) {
      if (epoch === attachmentEpoch) showError({ title: tr('无法读取附件', 'Could not read attachment'), error });
    }
  }

  async function onPaste(event: ClipboardEvent, inserted?: (placeholder: string) => void) {
    const text = event.clipboardData?.getData('text/plain') ?? '';
    const files = Array.from(event.clipboardData?.files ?? [], transferAttachment);
    if (shouldAttachPastedText(text)) {
      for (const item of [...attachments.value, ...deletedAttachments.values()]) {
        const match = /^Pasted Text (\d+)$/.exec(item.name ?? '');
        if (match) pastedTextNumber = Math.max(pastedTextNumber, Number(match[1]));
      }
      const attachment = pastedTextFile(text, `Pasted Text ${++pastedTextNumber}`);
      // If limits prevent attachment creation, keep the normal text paste.
      if (attachmentAccepted(attachment)) {
        event.preventDefault();
        files.unshift(attachment);
      }
    }
    if (!files.length) return;
    if (!text) event.preventDefault();
    await readAttachments(files, inserted);
  }

  async function readAttachments(files: PickedAttachment[], inserted?: (placeholder: string) => void) {
    const epoch = attachmentEpoch;
    const complete = beginRead();
    try {
      for (const file of files) {
        if (epoch !== attachmentEpoch) return;
        if (file.size > Math.max(limits.value.imageBytes, limits.value.fileBytes)) {
          toast(
            tr(
              `附件超过大小限制（${fmtBytes(Math.max(limits.value.imageBytes, limits.value.fileBytes))}）`,
              `Attachment exceeds size limit (${fmtBytes(Math.max(limits.value.imageBytes, limits.value.fileBytes))})`,
            ),
            { tone: 'warning' },
          );
          continue;
        }
        if (file.size > MAX_BUFFERED_ATTACHMENT) {
          toast(
            tr(
              '超过 50 MiB 的附件请上传到库，再提及到消息中。',
              'Upload attachments larger than 50 MiB to the Library, then mention them in the message.',
            ),
            { tone: 'warning' },
          );
          continue;
        }
        const bytes = await file.read();
        if (epoch !== attachmentEpoch) return;
        const imageMime = supportedImageMime(bytes);
        const kind = file.kind === 'image' && !imageMime ? 'file' : file.kind;
        const mime = imageMime || imageFormat(bytes) || file.mime;
        if (!attachmentAccepted({ ...file, kind, size: bytes.byteLength })) continue;
        if (kind !== file.kind) {
          toast(
            tr('此图片格式不受支持，已转为文件附件。', 'This image format is unsupported; added as a file attachment.'),
            { tone: 'warning' },
          );
        }
        const placeholder = `<${file.pastedText ? 'paste' : kind}-${await attachmentDigest(bytes)}>`;
        if (epoch !== attachmentEpoch) return;
        if (placeholder && attachments.value.some((item) => item.placeholder === placeholder)) {
          inserted?.(placeholder);
          continue;
        }
        if (placeholder) deletedAttachments.delete(placeholder);
        attachments.value = [
          ...attachments.value,
          {
            placeholder,
            kind,
            pastedText: file.pastedText,
            name: file.name,
            mime,
            bytes,
            localUrl: URL.createObjectURL(new Blob([bytes], { type: mime })),
          },
        ];
        saveAttachmentDrafts(attachmentsOwnerId.value, attachments.value);
        if (placeholder) inserted?.(placeholder);
      }
    } catch (error) {
      if (epoch === attachmentEpoch) showError({ title: tr('无法读取附件', 'Could not read attachment'), error });
    } finally {
      complete();
    }
  }

  function syncAttachmentTags(previous: string, next: string) {
    for (let i = attachments.value.length - 1; i >= 0; i--) {
      const attachment = attachments.value[i]!;
      const token = attachment.placeholder;
      if (token && previous.includes(token) && !next.includes(token)) {
        deletedAttachments.set(token, attachment);
        removeAttachment(i);
      }
    }
    let restored = false;
    for (const [token, attachment] of deletedAttachments) {
      if (!previous.includes(token) && next.includes(token)) {
        if (!attachment.restoring) attachment.localUrl = attachmentUrl(attachment);
        attachments.value.push(attachment);
        deletedAttachments.delete(token);
        restored = true;
      }
    }
    if (restored) {
      const position = (attachment: Attachment) => (attachment.placeholder ? next.indexOf(attachment.placeholder) : -1);
      attachments.value.sort((a, b) => {
        const left = position(a),
          right = position(b);
        return (left < 0 ? Number.MAX_SAFE_INTEGER : left) - (right < 0 ? Number.MAX_SAFE_INTEGER : right);
      });
    }
    while (deletedAttachments.size > 100) deletedAttachments.delete(deletedAttachments.keys().next().value!);
    if (restored) saveAttachmentDrafts(attachmentsOwnerId.value, attachments.value);
  }

  function removeAttachment(i: number) {
    const attachment = attachments.value[i];
    if (attachment?.localUrl) URL.revokeObjectURL(attachment.localUrl);
    attachments.value = attachments.value.filter((_, j) => j !== i);
    saveAttachmentDrafts(attachmentsOwnerId.value, attachments.value);
  }

  watch(
    [sessionId, getConnectionScope],
    ([id]) => {
      deletedAttachments.clear();
      pastedTextNumber = 0;
      invalidateReads();
      attachmentsOwnerId.value = id;
      attachments.value = attachmentDraftsFor<Attachment>(id);
    },
    { flush: 'sync' },
  );

  onBeforeUnmount(invalidateReads);

  return {
    attachments,
    readingAttachments,
    attachmentsOwnerId,
    attachmentAccepted,
    attach,
    readAttachments,
    onPaste,
    removeAttachment,
    restoreDraftFiles,
    refillAttachments,
    referenceAttachment,
    replaceAttachments,
    syncAttachmentTags,
    clearAttachmentUndo: () => deletedAttachments.clear(),
    revokeAll,
    saveAttachmentDrafts,
  };
}
