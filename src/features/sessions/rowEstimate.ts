// A first guess at a conversation row's height, before the row is rendered
// and measured. Rows above the view are corrected as they are measured, and
// each correction shifts the scroll position; close guesses keep those shifts
// small, so scrolling up through history stays steady. The numbers come from
// measuring real conversations at desktop and phone widths.
import { fileCardsHeight } from './fileChanges.ts';
import { rowBlobMentions } from './rowBlobMentions.ts';
import type { GroupBlock, GroupItem } from '../../domain/chat/grouping.ts';
import { STRIP_GAP, transcriptStripHeight } from '../../domain/chat/transcriptImages.ts';
import { albumHeight, imageParts, type ImageAlbumItem, type ImageStripItem } from '../../domain/chat/imageAlbums.ts';

const LINE = 28.05; // message text: 17px at line-height 1.65
const PARAGRAPH = 18; // what each further source line adds in rendered Markdown (margins, lists, headings)
const WIDE = 17; // a CJK or full-width character at message size
const NARROW = 9.1; // the average of everything else
const WRAP = 1.06; // room lost to breaking at word boundaries
const MAX_LINES = 400;

const wide = /[　-鿿가-힯＀-￯]/g;

/** Wrapped lines and source lines of some text set `width` pixels wide. */
function textLines(text: string, width: number): { wrapped: number; source: number } {
  let wrapped = 0,
    source = 0;
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    const wideCount = line.match(wide)?.length ?? 0;
    const pixels = (wideCount * WIDE + (line.length - wideCount) * NARROW) * WRAP;
    wrapped += Math.max(1, Math.ceil(pixels / Math.max(width, 120)));
    if (++source >= MAX_LINES) break;
  }
  return { wrapped: Math.min(wrapped, MAX_LINES * 4), source };
}

const textOf = (blocks: readonly GroupBlock[]) =>
  blocks
    .filter((block) => block.type === 'text')
    .map((block) => block.text ?? '')
    .join('\n');
const mediaHeight = (blocks: readonly GroupBlock[], width: number, user = false) =>
  imageParts(blocks, true).reduce((height, part) => {
    if (part.type === 'album') return height + albumHeight(part.blocks.length, width) + (user ? 24 : 0);
    if (part.type === 'strip') return height + transcriptStripHeight(part.blocks, width, user);
    return height + ('block' in part && part.block.type === 'file' ? 44 : 0);
  }, 0);

/** `width` is the conversation column's; below 600px the phone layout's sizes apply. */
type EstimatedRow = GroupItem | ImageAlbumItem | ImageStripItem | { type: string; blocks?: readonly GroupBlock[] };

export function estimateRow(row: EstimatedRow, width: number, compactImages = width < 600): number {
  const mentions = rowBlobMentions(row);
  return (
    fileCardsHeight(row) +
    (mentions.length ? 18 + mentions.length * 58 : 0) +
    estimateContent(row, width, compactImages)
  );
}
function estimateContent(row: EstimatedRow, width: number, compactImages: boolean): number {
  const compact = width < 600;
  if (row.type === 'process') return compact ? 62 : 53;
  // A process-only row is an unseen host: its events ride the rail that floats beside the log,
  // so the row itself takes no height at all.
  if (row.type === 'chips') return 0;
  if (row.type === 'image_strip') {
    const strip = row as ImageStripItem;
    const user = strip.items[0]?.entry.kind === 'user_message';
    const blocks = strip.items.flatMap((item) => item.blocks.filter((block) => block.type === 'image'));
    return (user ? 24 : 20) + transcriptStripHeight(blocks, user && !compactImages ? width * 0.92 : width, user);
  }
  if (row.type === 'image_album') {
    const album = row as ImageAlbumItem;
    const user = album.items[0]?.entry.kind === 'user_message';
    return (
      (user ? 24 : 20) +
      albumHeight(
        album.items.reduce((n, item) => n + item.blocks.length, 0),
        user && !compact ? width * 0.92 : width,
      )
    );
  }
  if (row.type === 'question') {
    const questions = (row as { arguments?: { questions?: unknown[] } }).arguments?.questions?.length ?? 1;
    return 110 + 80 * questions;
  }
  if (row.type === 'pending_message')
    return estimateUser('blocks' in row ? (row.blocks ?? []) : [], width, compactImages);
  if (row.type !== 'entry') return 110;
  const { entry, blocks } = row as Extract<GroupItem, { type: 'entry' }>;
  if (entry.kind === 'assistant_message') {
    const text = textOf(blocks);
    // The rail floats in the margin beside the log: the words keep the whole column, and no
    // reply is taller or narrower for the events that came with it.
    const { wrapped, source } = textLines(text, width);
    return 20 + LINE * wrapped + PARAGRAPH * Math.max(0, source - 1) + mediaHeight(blocks, width);
  }
  if (entry.kind === 'user_message') {
    return estimateUser(blocks, width, compactImages);
  }
  return compact ? 62 : 53;
}
function estimateUser(blocks: readonly GroupBlock[], width: number, compactImages: boolean) {
  const available = compactImages ? width : width * 0.92;
  const { wrapped } = textLines(textOf(blocks), available - 32);
  const references = blocks.filter((block) => block.type === 'reply').length;
  const parts = imageParts(blocks, true);
  const onlyStrip = parts.length === 1 && parts[0]?.type === 'strip';
  const spacing = STRIP_GAP * Math.max(0, parts.length - 1);
  return (onlyStrip ? 0 : 48) + LINE * wrapped + references * 34 + spacing + mediaHeight(blocks, available, true);
}
