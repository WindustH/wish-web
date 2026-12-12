import { tryPlatform } from '../platform/index.ts';
import type { AttachmentInput } from './attachments.ts';
import { getConnectionScope } from './connectionScope.ts';
import { validReference } from './replyReferences.ts';

export const draftId = (owner: string) => JSON.stringify([getConnectionScope(), owner]);
const manifest = (id: string) => `draft.files.${id}`;
const fileKey = (id: string, token: string) => `${id}:${token}`;

// The manifest distinguishes real draft attachments from token-shaped text. Keep
// binary data in IndexedDB, never in localStorage or a page-specific blob URL.
export function draftTokens(id: string): string[] {
  const raw = tryPlatform('storage')?.get(manifest(id));
  if (!raw) return [];
  try {
    const tokens = JSON.parse(raw);
    return Array.isArray(tokens)
      ? tokens.filter((t) => typeof t === 'string' && /^<(image|file|paste|reply)-[a-f0-9]{64}>$/.test(t))
      : [];
  } catch {
    return [];
  }
}

export async function persistDraftFiles(id: string, items: readonly AttachmentInput[]) {
  const files = tryPlatform('draftFiles');
  const storage = tryPlatform('storage');
  if (!files || !storage) return;
  const previous = new Set(draftTokens(id));
  const next = new Map(items.filter((a) => a.placeholder).map((a) => [a.placeholder!, a]));
  if (!previous.size && !next.size) return;
  const changes: Promise<void>[] = [];
  for (const token of previous) {
    if (!next.has(token)) changes.push(files.remove(fileKey(id, token)));
  }
  for (const [token, item] of next) {
    // Tokens identify immutable content. Adding a second file or editing text
    // must not copy the first file's potentially large buffer again.
    if (previous.has(token) || item.unavailable || item.restoring) continue;
    const { localUrl, bytes, previewBlob, ...metadata } = item;
    // Nested reply/region and stored references can be Vue proxies, which
    // structured clone rejects. Only plain metadata needs conversion.
    changes.push(files.write(fileKey(id, token), { ...JSON.parse(JSON.stringify(metadata)), bytes, previewBlob }));
  }
  const value = next.size ? JSON.stringify([...next.keys()]) : null;
  if (value) storage.set(manifest(id), value);
  else storage.remove(manifest(id));
  const recorded = storage.get(manifest(id)) === value;
  await Promise.all(changes);
  if (!recorded) throw new Error('Draft manifest unavailable');
}

export async function readDraftFile(id: string, owner: string, token: string): Promise<AttachmentInput | undefined> {
  const item = (await tryPlatform('draftFiles')
    ?.read(fileKey(id, token))
    .catch(() => undefined)) as AttachmentInput | undefined;
  if (
    !item ||
    item.placeholder !== token ||
    !(item.bytes instanceof ArrayBuffer) ||
    (item.kind !== 'image' && item.kind !== 'file') ||
    typeof item.mime !== 'string' ||
    (item.previewBlob && !(item.previewBlob instanceof Blob)) ||
    (item.stored && item.stored.owner !== owner) ||
    (item.reply && (!validReference(item.reply) || item.reply.session !== owner))
  )
    return;
  return item;
}
