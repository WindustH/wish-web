// The existing preview GET returns WebP. Its first 30 bytes describe the raster,
// even on servers that do not yet send the original dimensions in response headers.
export type PixelSize = readonly [number, number];
export function originalSize(headers: Headers): PixelSize | undefined {
  const w = Number(headers.get('X-Wish-Image-Width')),
    h = Number(headers.get('X-Wish-Image-Height'));
  if ([w, h].every((n) => Number.isSafeInteger(n) && n > 0 && n <= 32768)) return [w, h];
}
function webpSize(b: Uint8Array, count: number): PixelSize | undefined {
  if (
    count < 21 ||
    String.fromCharCode(...b.subarray(0, 4)) !== 'RIFF' ||
    String.fromCharCode(...b.subarray(8, 12)) !== 'WEBP'
  )
    return;
  const u24 = (i: number) => b[i]! + (b[i + 1]! << 8) + (b[i + 2]! << 16);
  switch (String.fromCharCode(...b.subarray(12, 16))) {
    case 'VP8L':
      if (count >= 25 && b[20] === 0x2f)
        return [1 + b[21]! + ((b[22]! & 63) << 8), 1 + (b[22]! >> 6) + (b[23]! << 2) + ((b[24]! & 15) << 10)];
      break;
    case 'VP8X':
      if (count >= 30) return [1 + u24(24), 1 + u24(27)];
      break;
    case 'VP8 ':
      if (count >= 30 && b[23] === 0x9d && b[24] === 1 && b[25] === 0x2a) {
        const w = (b[26]! + (b[27]! << 8)) & 0x3fff,
          h = (b[28]! + (b[29]! << 8)) & 0x3fff;
        if (w && h) return [w, h];
      }
  }
}
export function previewBlob(response: Response, measured: (size: PixelSize) => void): Promise<Blob> {
  if (!response.body || !/^image\/webp\b/i.test(response.headers.get('content-type') ?? '')) return response.blob();
  const prefix = new Uint8Array(30);
  let used = 0;
  const body = response.body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        if (used < prefix.length) {
          const n = Math.min(prefix.length - used, chunk.length);
          prefix.set(chunk.subarray(0, n), used);
          used += n;
          const size = webpSize(prefix, used);
          if (size) {
            used = prefix.length;
            measured(size);
          }
        }
        controller.enqueue(chunk);
      },
    }),
  );
  return new Response(body, { headers: response.headers }).blob();
}
