import { createBoundedCache } from '../core/util/boundedCache.ts';
import { getConnectionScope } from '../core/api/client.ts';

const sizes = createBoundedCache(1024, 256 * 1024);
const key = (src: string, preview: boolean) => `${getConnectionScope()}\n${preview ? 'preview' : 'original'}\n${src}`;
type Size = readonly [number, number];
function valid(size?: readonly number[]): Size | undefined {
  const [w, h] = size ?? [];
  return w && h && Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0 ? [w, h] : undefined;
}
function remembered(src: string, preview: boolean) {
  return src && src.length < 2048 ? valid(sizes.get(key(src, preview))?.split('x').map(Number)) : undefined;
}
/** An original's intrinsic size. A resized thumbnail is not evidence that the original is that small. */
export function imageDimensions(src: string, declared?: readonly number[]): Size | undefined {
  return valid(declared) ?? remembered(src, false);
}
export function rememberImageDimensions(src: string, size?: readonly number[]) {
  const original = valid(size);
  if (src && src.length < 2048 && original) sizes.set(key(src, false), original.join('x'));
}
export function frameSize(src: string, dimensions?: readonly number[]) {
  const size = imageDimensions(src, dimensions) ?? remembered(src, true);
  return size
    ? {
        '--image-ratio': String(size[0] / size[1]),
        '--image-width': size[0] + 'px',
      }
    : {};
}
export function rememberImage(src: string, img: HTMLImageElement, preview = false, dimensions?: readonly number[]) {
  if (!src || src.length >= 2048) return;
  const original = valid(dimensions) ?? (!preview ? valid([img.naturalWidth, img.naturalHeight]) : undefined);
  if (original) rememberImageDimensions(src, original);
  else if (img.naturalWidth && img.naturalHeight) sizes.set(key(src, true), `${img.naturalWidth}x${img.naturalHeight}`);
}
