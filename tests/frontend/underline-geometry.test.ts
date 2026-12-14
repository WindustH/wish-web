import test from 'node:test';
import assert from 'node:assert/strict';
import { underlineGeometry } from '@wish-web/src/ui/underlineGeometry.ts';

test('mixed font sizes and overlapping fragments share one underline below the row', () => {
  const rects = [
    { x: 0, y: 10, width: 30, height: 20 },
    { x: 30, y: 4, width: 35, height: 30 },
    { x: 65, y: 11, width: 20, height: 19 },
    { x: 30, y: 4, width: 35, height: 30 },
  ];
  const saved = structuredClone(rects);
  assert.deepEqual(underlineGeometry(rects), [{ x: 0, y: 36, width: 85 }]);
  assert.deepEqual(rects, saved, 'hit-test rectangles remain unchanged');
});

test('disjoint references on a row align vertically without marking the gap', () => {
  assert.deepEqual(underlineGeometry([
    { x: 50, y: 14, width: 20, height: 18 },
    { x: 0, y: 10, width: 25, height: 20 },
  ]), [{ x: 0, y: 34, width: 25 }, { x: 50, y: 34, width: 20 }]);
});

test('tall fragments cannot chain neighboring wrapped rows together', () => {
  assert.deepEqual(underlineGeometry([
    { x: 0, y: 0, width: 25, height: 20 },
    { x: 25, y: 5, width: 25, height: 35 },
    { x: 0, y: 32, width: 50, height: 20 },
  ]), [{ x: 0, y: 42, width: 50 }, { x: 0, y: 54, width: 50 }]);
});

test('subpixel seams merge, zero-size fragments are ignored, RTL positions stay ordered', () => {
  assert.deepEqual(underlineGeometry([
    { x: 80, y: 0, width: 0, height: 20 },
    { x: 20.5, y: 0, width: 20, height: 20 },
    { x: 0, y: 0, width: 20, height: 20 },
    { x: 60, y: 0, width: 30, height: 0 },
  ]), [{ x: 0, y: 22, width: 40.5 }]);
});
