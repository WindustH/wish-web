// Paint-based regression for real image viewers. The loopback server holds the
// original, authorization and/or metadata independently; there are no external requests.
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { crc32, deflateSync } from 'node:zlib';
import { browserFixture, reloadFixture } from './browserFixture.mjs';

const knownWide = [1040, 130], knownTall = [140, 912], tiny = [43, 27], unknown = [150, 280];
const id = 'a'.repeat(64);
const owner = '01111111-2222-4333-8444-555555555555';
const account = 'account:' + 'a'.repeat(32);
const original = `/api/sessions/${owner}/blobs/${id}`;
const linkedId = 'b'.repeat(64);
const linked = original.replace(id, linkedId);
const linkedVersion = `"${linkedId}-120-8"`;
const nextLinkedVersion = `"${linkedId}-120-9"`;
const oldLinkedSize = [170, 400];
const routes = new Map([
  ['/paint/wide', { size: knownWide }], ['/paint/tall', { size: knownTall }],
  ['/paint/tiny', { size: tiny }], ['/paint/unknown', { size: unknown }],
  ['/api/inline-fixture', { size: knownTall }], ['/api/paint/library', { size: knownWide }],
  [original + '/meta', { json: { id, mime_type: 'image/png', byte_count: 600, version: 'v1' } }],
  [original + '/playback', { json: { path: '/paint/library', expires_at: 4_000_000_000 } }],
  [linked, { size: oldLinkedSize, etag: linkedVersion }],
  [linked + '/meta', { json: { id: linkedId, mime_type: 'image/png', byte_count: 600, version: linkedVersion } }],
  [linked + '/playback', { json: { path: '/paint/linked-changed', expires_at: 4_000_000_000 } }],
  ['/api/paint/linked-changed', { size: knownWide, etag: nextLinkedVersion }],
]);
function chunk(tag, data) {
  const payload = Buffer.concat([Buffer.from(tag), data]);
  const frame = Buffer.alloc(8 + payload.length);
  frame.writeUInt32BE(data.length);
  payload.copy(frame, 4);
  frame.writeUInt32BE(crc32(payload), frame.length - 4);
  return frame;
}
function png(width, height) {
  const info = Buffer.alloc(13);
  info.writeUInt32BE(width); info.writeUInt32BE(height, 4);
  info[8] = 8; info[9] = 2;
  const rgb = Buffer.concat([Buffer.from([0]), Buffer.from('f230b2'.repeat(width), 'hex')]);
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', info),
    chunk('IDAT', deflateSync(Buffer.concat(Array(height).fill(rgb)))), chunk('IEND', Buffer.alloc(0))]);
}
function middleware(req, res, next) {
  const path = new URL(req.url, 'http://127.0.0.1').pathname;
  const spec = routes.get(path);
  if (!spec) return next();
  spec.requests ??= [];
  if (spec.json) {
    spec.requests.push(() => {
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(spec.json));
    });
  } else {
    const bytes = png(...spec.size);
    let sent = 0;
    spec.requests.push((prefix = bytes.length) => {
      if (!sent) res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'no-store', 'Content-Length': bytes.length, ...(spec.etag ? { ETag: spec.etag } : {}) });
      const part = bytes.subarray(sent, prefix);
      if (prefix === bytes.length) res.end(part);
      else res.write(part);
      sent = prefix;
    });
  }
}
async function request(path, count = 1) {
  for (let i = 0; i < 160; i++) {
    const release = routes.get(path)?.requests?.[count - 1];
    if (release) return release;
    await sleep(50);
  }
  assert.fail(`Missing request ${count} for ${path}`);
}
const html = `<!doctype html><html><meta name="viewport" content="width=device-width,initial-scale=1"><body><div id="app"></div><script type="module">
import { createApp, h, ref } from 'vue';
import ImagePreview from '/src/domain/media/ImagePreview.vue';
import InlineImagePreview from '/src/domain/media/InlineImagePreview.vue';
import SessionBlobPreview from '/src/features/sessions/SessionBlobPreview.vue';
import BlobImage from '/src/domain/media/BlobImage.vue';
import { prefs } from '/src/core/state/prefsSlice.ts';
import { registerBrowserPlatform } from '/src/platform/browser/index.ts';
import { setBaseUrl } from '/src/core/api/client.ts';
import { imageDimensions, imagePreviewDimensions, rememberImageDimensions, rememberPreviewDimensions } from '/src/ui/imageFrame.ts';
import { writeWorkspaceState } from '/src/core/util/workspaceState.ts';
import '/src/styles/tokens.css';import '/src/styles/base.css';import '/src/styles/components.css';import '/src/styles/features.css';
registerBrowserPlatform({ namespace:'test-preview-paint', version:1 });
const account = ${JSON.stringify(account)};
const blobSource = location.origin + ${JSON.stringify(original)};
setBaseUrl(location.origin + '/api', account);
if (!sessionStorage.getItem('first-image-visit')) {
  // Simulate a known in-memory original supplied by a clicked message image only once.
  rememberImageDimensions(blobSource, ${JSON.stringify(knownWide)});
  writeWorkspaceState(JSON.stringify([account,'image','saved']), { zoom: 2, x: 0.22, y: 0 });
  sessionStorage.setItem('first-image-visit', '1');
}
const current = ref(), toolbar = ref();
const set = (type, options) => {
  prefs.setOriginalImages(type === 'blobFrame');
  current.value = { type, options };
};
const id = ${JSON.stringify(id)};
const blob = { id, mime_type:'image/png', byte_count:600, modified_at:0, linked:false };
createApp({ render: () => h('main', [
  h('header', [h('div', { id:'external-toolbar', ref:toolbar })]),
  h('div', { class:'host' }, current.value ? [h({ view:ImagePreview, inline:InlineImagePreview, library:SessionBlobPreview, linked:SessionBlobPreview, blobFrame:BlobImage }[current.value.type], {
    key:current.value.options.src || current.value.type,
    toolbar:toolbar.value,
    ...(current.value.type === 'view' ? { alt:'Paint sample', ...current.value.options } :
      current.value.type === 'inline' ? { image: current.value.options } :
      current.value.type === 'blobFrame' ? { ...current.value.options } :
      { session:${JSON.stringify(owner)}, blob: current.value.type === 'linked' ? { ...blob, id: ${JSON.stringify(linkedId)}, linked: true } : blob, name:'library.png' })
  })] : [])
]) }).mount('#app');
const mutable = blobSource.replace(id, 'b'.repeat(64));
const variant = { version: '\u0022image-' + 'e'.repeat(64) + '\u0022', previewWidth: 384 };
window.fixture = { set,
  seedVersioned() {
    rememberPreviewDimensions(mutable, [44, 99], variant);
    rememberImageDimensions(mutable + '?signature=secret-token', [1, 2], { immutable:true });
    rememberImageDimensions(mutable.replace('b'.repeat(64), 'c'.repeat(64)), [3, 4], { version:'sensitive local/path' });
    // Force queued writes, as an actual hard reload's pagehide does.
    dispatchEvent(new Event('pagehide'));
  },
  readVersioned() {
    return [imagePreviewDimensions(mutable, variant) ?? null,
      imagePreviewDimensions(mutable, { ...variant, previewWidth:768 }) ?? null,
      imageDimensions(mutable, undefined, variant) ?? null,
      imageDimensions(mutable, undefined, { version: ${JSON.stringify(linkedVersion)} }) ?? null,
      imageDimensions(mutable, undefined, { version: ${JSON.stringify(nextLinkedVersion)} }) ?? null,
      imageDimensions(mutable) ?? null];
  },
  changeAccount() { setBaseUrl(location.origin + '/api', 'account:' + 'd'.repeat(32)); }
};
</script><style>
body { background:#fff; }
main { position:absolute; inset:24px; }
header { height:40px; }
.host { --bg-active:#113355; position:absolute; left:0; right:0; top:40px; height:340px; display:flex; background:#fff; }
</style></body></html>`;

// Read bounding boxes from compositor pixels, not the <img>'s CSS box:
// transparent contain bars, cropping, and translations all show up here.
async function paintedColor(data, color) {
  const png = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
  const canvas = new OffscreenCanvas(png.width, png.height);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(png, 0, 0);
  const pixels = ctx.getImageData(0, 0, png.width, png.height).data;
  let x0 = png.width, y0 = png.height, x1 = -1, y1 = -1;
  for (let y = 0; y < png.height; y++) for (let x = 0; x < png.width; x++) {
    const i = (y * png.width + x) * 4;
    if (color.every((value, channel) => Math.abs(pixels[i + channel] - value) < 3)) {
      x0 = Math.min(x0, x); x1 = Math.max(x1, x);
      y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    }
  }
  return x1 < 0 ? null : [x0, y0, x1 + 1, y1 + 1];
}

await browserFixture(html, async ({ send, js, until }) => {
  const tile = '.image-viewport .image-loading-tile';
  const spinner = '.image-viewport .image-loading-indicator[role="status"]';
  const ready = '.image-viewport img.ready';
  const present = selector => until(`!!document.querySelector(${JSON.stringify(selector)})`, selector);
  const twice = () => js('new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))');
  const choose = (type, options = {}) => js(`fixture.set(${JSON.stringify(type)},${JSON.stringify(options)})`);
  const checkToolbar = () => js(`(() => {
    const toolbar = document.querySelector('.image-toolbar');
    const r = toolbar.getBoundingClientRect();
    return [toolbar.parentElement.id || toolbar.parentElement.className, r.x, r.y, r.width, r.height];
  })()`);
  const bounds = async (selector, color) => {
    await present(selector);
    await twice();
    const shot = await send('Page.captureScreenshot', { format:'png' });
    const rect = await js(`(${paintedColor.toString()})(${JSON.stringify(shot.data)},${JSON.stringify(color)})`);
    assert.ok(rect, `${selector} actually painted`);
    return rect;
  };
  const before = () => bounds(tile, [0x11, 0x33, 0x55]);
  const after = () => bounds(ready, [0xf2, 0x30, 0xb2]);
  const same = (left, right, note) => left.forEach((v, i) => assert.ok(Math.abs(v - right[i]) <= 1,
    `${note}: ${JSON.stringify(left)} vs ${JSON.stringify(right)}`));
  const metrics = (width) => send('Emulation.setDeviceMetricsOverride', { width, height: 600, mobile: width < 600, deviceScaleFactor: 1 });
  await send('Emulation.setEmulatedMedia', { features:[{ name:'prefers-reduced-motion', value:'reduce' }] });
  await metrics(1000);
  for (const [path, dimensions, extra] of [
    ['/paint/wide', knownWide, { stateKey:'saved' }], ['/paint/tall', knownTall, {}], ['/paint/tiny', tiny, {}],
  ]) {
    await choose('view', { src:path, dimensions, ...extra });
    const release = await request(path);
    const pending = await before();
    const toolbar = await checkToolbar();
    assert.equal(toolbar[0], 'external-toolbar');
    release();
    const final = await after();
    same(pending, final, path);
    assert.deepEqual(await checkToolbar(), toolbar, 'load does not alter toolbar placement');
    if (path === '/paint/tiny') assert.deepEqual([final[2] - final[0], final[3] - final[1]], tiny, 'tiny image is not enlarged');
    if (path === '/paint/tall') assert.ok(final[3] - final[1] > 4 * (final[2] - final[0]), 'portrait remains portrait');
    if (path === '/paint/wide') {
      assert.equal(await js(`document.querySelector('.image-toolbar .sm').textContent.trim()`), '200%');
      assert.ok(await js(`new DOMMatrix(getComputedStyle(document.querySelector('.image-viewport img')).transform).e > 100`), 'saved nonzero pan was restored');
    }
  }
  await metrics(390);
  await choose('view', { src:'/paint/unknown' });
  const unknownRelease = await request('/paint/unknown');
  await present(spinner);
  assert.deepEqual(await js(`(() => {
    const e=document.querySelector('${spinner} svg'); const r=e.getBoundingClientRect();
    return [r.width, r.height, getComputedStyle(e).animationName, Boolean(document.querySelector('${tile}'))];
  })()`), [20, 20, 'none', false], 'unknown size shows only a small, reduced-motion spinner');
  await send('Emulation.setEmulatedMedia', { features:[{ name:'prefers-reduced-motion', value:'no-preference' }] });
  assert.notEqual(await js(`getComputedStyle(document.querySelector('${spinner} svg')).animationName`), 'none', 'ordinary motion spins');
  await send('Emulation.setEmulatedMedia', { features:[{ name:'prefers-reduced-motion', value:'reduce' }] });
  unknownRelease(100);
  const fromHeader = await before();
  unknownRelease();
  same(fromHeader, await after(), 'known intrinsic dimensions before body completion');

  await choose('inline', { src: '/api/inline-fixture', name:'inline.png', dimensions:knownTall });
  const inlineRelease = await request('/api/inline-fixture');
  const inlineBounds = await before();
  const toolbar = await checkToolbar();
  assert.equal(toolbar[0], 'image-preview', 'narrow toolbar stays above the viewport');
  inlineRelease();
  same(inlineBounds, await after(), 'inline auth and image use the same positions');
  assert.deepEqual(await checkToolbar(), toolbar);

  await choose('library');
  const metadataRelease = await request(original + '/meta');
  const libraryBefore = await before();
  const libraryToolbar = await checkToolbar();
  metadataRelease();
  const grantRelease = await request(original + '/playback');
  same(libraryBefore, await before(), 'library grant retains known dimensions');
  grantRelease();
  const libraryRelease = await request('/api/paint/library');
  same(libraryBefore, await before(), 'library image decoding retains known dimensions');
  libraryRelease();
  same(libraryBefore, await after(), 'library metadata and grant to painted original');
  assert.deepEqual(await checkToolbar(), libraryToolbar);
  await choose('blobFrame', { src: linked, alt: 'Old version' });
  (await request(linked))();
  await present('.image-frame.image-ready');
  await js('fixture.seedVersioned()');
  const persisted = await js(`Object.entries(localStorage).find(([key]) => key.endsWith('image.sizes.v1'))?.[1]`);
  assert.ok(persisted && !/secret-token|local\/path|https?:|signature/.test(persisted), 'persisted cache contains no URL or credentials');
  await reloadFixture({send, js, until});
  await choose('library');
  const metadataAfterReload = await request(original + '/meta', 2);
  same(libraryBefore, await before(), 'immutable library dimensions restored across reload with network held');
  const versioned = [[44, 99], null, null, oldLinkedSize, null, null];
  assert.deepEqual(await js('fixture.readVersioned()'), versioned,
    'reload matches explicit source version and preview width; never uses a thumbnail as original or old mutable size');
  metadataAfterReload();
  (await request(original + '/playback', 2))();
  (await request('/api/paint/library', 2))();
  await after();

  await choose('linked');
  const linkedMetadata = await request(linked + '/meta');
  await present(spinner);
  linkedMetadata();
  const linkedGrant = await request(linked + '/playback');
  const oldBounds = await before();
  assert.ok(oldBounds[3] - oldBounds[1] > oldBounds[2] - oldBounds[0], 'the matching old ETag described a portrait');
  linkedGrant();
  const changedBytes = await request('/api/paint/linked-changed');
  changedBytes(100);
  await until(`document.querySelector('.image-viewport img')?.naturalWidth === ${knownWide[0]}`, 'actual new geometry is known');
  const correctedBounds = await before();
  assert.ok(correctedBounds[2] - correctedBounds[0] > correctedBounds[3] - correctedBounds[1], 'actual image header corrects the placeholder before body completion');
  changedBytes();
  same(correctedBounds, await after(), 'actual changed linked bytes match corrected placeholder');
  assert.deepEqual(await js('fixture.readVersioned()'), versioned,
    'a change between metadata and native image response cannot corrupt the old observed version or claim the new version');
  await js('fixture.changeAccount()');
  assert.deepEqual(await js('fixture.readVersioned()'), [null, null, null, null, null, null], 'same owner/blob and version isolated across accounts');
  for (const [path, spec] of routes) {
    const count = path.startsWith(original + '/') || path === '/api/paint/library' ? 2 : 1;
    assert.equal(spec.requests?.length, count, `no extra dimension probe request for ${path}`);
  }
  console.log('Viewer paint: wide/portrait/tiny, saved zoom, spinner, streaming geometry, inline and library bounds all match');
}, { middleware });
