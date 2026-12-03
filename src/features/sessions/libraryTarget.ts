import type { InlineImage } from '../../domain/media/useOpenImage.ts';
import { isApiError } from '../../core/api/client.ts';
import { directoriesList, linkSessionFile } from '../../core/api/endpoints.ts';
import type { DirectoryListing } from '../../core/api/types.ts';
import type { BlobMention, FileMention } from '../../core/blobMentions.ts';
import { tr } from '../../core/i18n/tr.ts';
import type { ReplyReference } from '../../core/replyReferences.ts';

type DirectoryTarget = { owner: string; directory: DirectoryListing };
export type QuickBlobTarget = BlobMention & {
  localPath?: string | null;
  linkedFolder?: string | null;
  linkedPath?: string | null;
};
export type LibraryTarget = {
  request: number;
  withinVisit?: boolean;
  view?: 'image';
  target: QuickBlobTarget | DirectoryTarget | ReplyReference | { owner: string; image: InlineImage };
};

export async function openLocalMention(
  owner: string,
  file: Extract<FileMention, { kind: 'local' }>,
): Promise<BlobMention | DirectoryTarget> {
  try {
    const blob = await linkSessionFile(owner, file.path, true);
    return { ...file, owner, id: blob.id };
  } catch (error) {
    if (!isApiError(error, 'library.link_is_directory', 400)) throw error;
    if (file.line !== undefined)
      throw new Error(tr('只有文本文件支持行定位。', 'Line links are only supported for text files.'));
    // Directory mentions are read-only previews. Browsing must not add a persistent Library link.
    return { owner, directory: await directoriesList(file.path, true) };
  }
}
