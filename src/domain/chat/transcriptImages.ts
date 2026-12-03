// The strip and TanStack estimates share the same intrinsic sizing. Decoding a
// legacy image must not change either one; only authoritative sizes affect it.
export const STRIP_GAP = 8;
export const STRIP_ASSISTANT_PADDING = 16;
export const STRIP_CAPTION_HEIGHT = 18;
export interface TranscriptImage {
  dimensions?: readonly number[];
  filename?: string | null;
}
export function transcriptImageSize(image: TranscriptImage, count: number) {
  const [w, h] = image.dimensions ?? [];
  const known = w != null && h != null && Number.isFinite(w / h) && w > 0 && h > 0 && w / h > 0;
  const ratio = known ? w / h : 1.5;
  const maxWidth = count > 1 ? 152 : 248;
  const maxHeight = count > 1 ? 156 : 204;
  // Keep naturally smaller images at their original scale.
  const width = Math.max(1, Math.floor(Math.min(known ? w : maxWidth, maxWidth, maxHeight * ratio)));
  return { ratio, width };
}
export function transcriptStripHeight(images: readonly TranscriptImage[], available: number, user: boolean) {
  const limit = Math.max(1, available);
  let height = 0;
  let rowHeight = 0;
  let used = 0;
  for (const image of images) {
    const { width, ratio } = transcriptImageSize(image, images.length);
    const w = Math.min(limit, width);
    const h = w / ratio + (user && image.filename ? STRIP_CAPTION_HEIGHT : 0);
    if (used && used + STRIP_GAP + w > limit) {
      height += rowHeight + STRIP_GAP;
      rowHeight = 0;
      used = 0;
    }
    rowHeight = Math.max(rowHeight, h);
    used += (used ? STRIP_GAP : 0) + w;
  }
  return height + rowHeight + (user || !images.length ? 0 : STRIP_ASSISTANT_PADDING);
}
