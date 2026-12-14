import test from 'node:test';
import assert from 'node:assert/strict';
import { closeSidebarImage, sidebarImage, showSidebarImage } from '@wish-web/src/ui/imageSidebar.ts';

test('the original viewer keeps its own authenticated image when a virtual thumbnail unmounts', t => {
  const revoked: string[] = [];
  t.mock.method(URL, 'createObjectURL', () => 'blob:viewer-owned');
  t.mock.method(URL, 'revokeObjectURL', (src: string) => { revoked.push(src); });
  showSidebarImage('blob:thumbnail', 'image', new Blob(['image']));
  URL.revokeObjectURL('blob:thumbnail'); // virtualized thumbnail cleanup
  assert.equal(sidebarImage.value?.src, 'blob:viewer-owned');
  assert.deepEqual(revoked, ['blob:thumbnail']);
  closeSidebarImage();
  assert.deepEqual(revoked, ['blob:thumbnail', 'blob:viewer-owned']);
});

test('switching to a public image releases only the viewer-owned URL', t => {
  const revoked: string[] = [];
  t.mock.method(URL, 'createObjectURL', () => 'blob:viewer-owned');
  t.mock.method(URL, 'revokeObjectURL', (src: string) => { revoked.push(src); });
  showSidebarImage('blob:thumbnail', '', new Blob(['image']));
  showSidebarImage('https://wish.test/image.png');
  assert.equal(sidebarImage.value?.src, 'https://wish.test/image.png');
  closeSidebarImage();
  assert.deepEqual(revoked, ['blob:viewer-owned']);
});
