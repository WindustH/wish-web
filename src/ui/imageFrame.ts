import { createBoundedCache } from '../core/util/boundedCache.ts';
import { getConnectionScope } from '../core/api/client.ts';
import {
  readStoredImageSize,
  storedImageKey,
  storeImageSize,
  type ImageSize,
  type ImageSizeIdentity,
} from './imageSizeStorage.ts';
export type { ImageSizeIdentity } from './imageSizeStorage.ts';

const sizes = createBoundedCache(1024, 256 * 1024);
const key = (src: string, preview: boolean, identity?: ImageSizeIdentity) =>
  JSON.stringify([
    getConnectionScope(),
    preview ? (identity?.previewWidth ?? 'preview') : 'original',
    identity?.immutable ? 'immutable' : (identity?.version ?? ''),
    src,
  ]);
function valid(size?: readonly number[]): ImageSize | undefined {
  const [w, h] = size ?? [];
  return w && h && Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0 ? [w, h] : undefined;
}
function remembered(src: string, preview: boolean, identity?: ImageSizeIdentity) {
  if (!src || src.length >= 2048) return;
  const stored = storedImageKey(src, preview, identity);
  const memory = valid(
    sizes
      .get(key(src, preview, identity))
      ?.split('x')
      .map(Number),
  );
  if (memory) return memory;
  if (stored) {
    const previous = readStoredImageSize(stored);
    if (previous) return previous;
  }
}
function remember(src: string, size: ImageSize, preview: boolean, identity?: ImageSizeIdentity) {
  if (!src || src.length >= 2048) return;
  sizes.set(key(src, preview, identity), size.join('x'));
  const stored = storedImageKey(src, preview, identity);
  if (stored) storeImageSize(stored, size);
}
/** An original's intrinsic size. A resized thumbnail is not evidence that the original is that small. */
export function imageDimensions(
  src: string,
  declared?: readonly number[],
  identity?: ImageSizeIdentity,
): ImageSize | undefined {
  return valid(declared) ?? remembered(src, false, identity);
}
export function rememberImageDimensions(src: string, size?: readonly number[], identity?: ImageSizeIdentity) {
  const original = valid(size);
  if (original) remember(src, original, false, identity);
}
export function rememberPreviewDimensions(src: string, size?: readonly number[], identity?: ImageSizeIdentity) {
  const preview = valid(size);
  if (preview) remember(src, preview, true, identity);
}
export function imagePreviewDimensions(src: string, identity?: ImageSizeIdentity) {
  return remembered(src, true, identity);
}
export function frameSize(src: string, dimensions?: readonly number[], identity?: ImageSizeIdentity) {
  const size = imageDimensions(src, dimensions, identity) ?? imagePreviewDimensions(src, identity);
  return size ? { '--image-ratio': String(size[0] / size[1]), '--image-width': size[0] + 'px' } : {};
}
export function rememberImage(
  src: string,
  img: HTMLImageElement,
  preview = false,
  dimensions?: readonly number[],
  identity?: ImageSizeIdentity,
) {
  const measured = valid([img.naturalWidth, img.naturalHeight]);
  const original = valid(dimensions) ?? (!preview ? measured : undefined);
  if (original) remember(src, original, false, identity);
  if (preview && measured) remember(src, measured, true, identity);
}
