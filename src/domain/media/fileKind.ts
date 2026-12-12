import type { LibraryBlob } from '../../core/api/types.ts';
import { codeLanguage } from '../../ui/codeLanguage.ts';

export const sideChatMime = 'application/vnd.wish.side-chat+json';
export type BlobKind = 'image' | 'video' | 'audio' | 'pdf' | 'text' | 'website' | 'side-chat' | 'file';
/** Linked directory listings provide filenames without opening files to sniff their contents. */
export function linkedFileKind(name: string): BlobKind {
  const extension = name.split('.').at(-1)?.toLowerCase() ?? '';
  if (['png', 'jpg', 'jpeg', 'webp', 'gif', 'avif', 'bmp', 'svg', 'heic', 'heif'].includes(extension)) return 'image';
  if (['mp4', 'webm', 'mkv', 'mov', 'avi', 'm4v'].includes(extension)) return 'video';
  if (['mp3', 'wav', 'flac', 'ogg', 'opus', 'm4a', 'aac'].includes(extension)) return 'audio';
  if (extension === 'wishchat') return 'side-chat';
  if (extension === 'pdf') return 'pdf';
  return codeLanguage(name) ? 'text' : 'file';
}
export function blobKind(blob: LibraryBlob): BlobKind {
  if (blob.mime_type === sideChatMime) return 'side-chat';
  if (blob.mime_type === 'application/vnd.wish.website') return 'website';
  for (const kind of ['image', 'video', 'audio', 'text'] as const)
    if (blob.mime_type.startsWith(`${kind}/`)) return kind;
  if (blob.mime_type === 'application/pdf') return 'pdf';
  return codeLanguage(blob.name ?? blob.local_path ?? '', blob.mime_type) ? 'text' : 'file';
}
export const blobIcon = (kind: BlobKind) =>
  ({
    'side-chat': 'side-question',
    website: 'globe',
    image: 'image',
    video: 'video',
    audio: 'music',
    pdf: 'instruction',
    text: 'instruction',
    file: 'paperclip',
  })[kind];
