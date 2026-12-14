import test from 'node:test';
import assert from 'node:assert/strict';
import { encodeThumbnail } from '@wish-web/src/domain/media/encodeThumbnail.ts';

function canvas(responses: (Blob | null)[]) {
  const requested: string[] = [];
  return {
    requested,
    canvas: { toBlob(callback: BlobCallback, type: string) {
      requested.push(type);
      callback(responses.shift() ?? null);
    } } as unknown as HTMLCanvasElement,
  };
}
test('native WebP thumbnails require only one encode', async () => {
  const blob = new Blob(['webp'], { type: 'image/webp' });
  const fixture = canvas([blob]);
  assert.equal(await encodeThumbnail(fixture.canvas), blob);
  assert.deepEqual(fixture.requested, ['image/webp']);
});
test('engines substituting PNG keep the smaller supported encoding', async () => {
  const png = new Blob(['large lossless frame'], { type: 'image/png' });
  const jpeg = new Blob(['small'], { type: 'image/jpeg' });
  assert.equal(await encodeThumbnail(canvas([png, jpeg]).canvas), jpeg);
  const smallPng = new Blob(['line'], { type: 'image/png' });
  assert.equal(await encodeThumbnail(canvas([smallPng, jpeg]).canvas), smallPng);
  assert.equal(await encodeThumbnail(canvas([null, jpeg]).canvas), jpeg);
  assert.equal(await encodeThumbnail(canvas([png, null]).canvas), png);
});
test('failed thumbnail encoders report failure instead of caching an empty image', async () => {
  await assert.rejects(encodeThumbnail(canvas([null, null]).canvas), /encoding failed/);
});
