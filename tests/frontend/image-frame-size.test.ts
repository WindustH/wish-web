import assert from 'node:assert/strict';
import test from 'node:test';
import { frameSize, imageDimensions, rememberImage, rememberImageDimensions } from '@wish-web/src/ui/imageFrame.ts';
import { getConnectionScope, setConnectionScope } from '@wish-web/src/core/connectionScope.ts';

const image = (naturalWidth: number, naturalHeight: number) => ({ naturalWidth, naturalHeight } as HTMLImageElement);
test('thumbnail geometry never masquerades as an original image size and is scoped to the account', () => {
  const previous = getConnectionScope(), src = '/fixture/photo';
  try {
    setConnectionScope('image-geometry-a');
    rememberImage(src, image(192, 384), true);
    assert.deepEqual(frameSize(src), { '--image-width': '192px', '--image-ratio': '0.5' });
    assert.equal(imageDimensions(src), undefined, 'full-size view uses the spinner instead of a 192px placeholder');
    rememberImageDimensions(src, [1000, 2000]);
    assert.deepEqual(imageDimensions(src), [1000, 2000]);
    rememberImage(src, image(384, 768), true);
    assert.deepEqual(imageDimensions(src), [1000, 2000], 'another thumbnail cannot replace original measurements');
    setConnectionScope('image-geometry-b');
    assert.deepEqual(frameSize(src), {});
    rememberImage(src, image(27, 38));
    assert.deepEqual(imageDimensions(src), [27, 38]);
    assert.deepEqual(imageDimensions(src, [41, 52]), [41, 52], 'declared dimensions win over older measurements');
  } finally { setConnectionScope(previous); }
});
