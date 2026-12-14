import test from 'node:test';
import assert from 'node:assert/strict';
import { setBaseUrl } from '@wish-web/src/core/api/client.ts';
import { imagePreviewUrl } from '@wish-web/src/core/api/endpoints.ts';

test('blob image scenes use requested preview sizes and the original preference bypasses them', () => {
  setBaseUrl('https://wish.test/api');
  const original = `https://wish.test/api/sessions/session/blobs/${'a'.repeat(64)}`;
  assert.equal(imagePreviewUrl(original,384,false), original+'/image?width=384');
  assert.equal(imagePreviewUrl(original,768,false), original+'/image?width=768');
  assert.equal(imagePreviewUrl(original,1536,false), original+'/image?width=1536');
  assert.equal(imagePreviewUrl(original,768,true),original);
  assert.equal(imagePreviewUrl('data:image/png;base64,abc',768,false),'data:image/png;base64,abc');
  const external = original.replace('wish.test','other.test');
  assert.equal(imagePreviewUrl(external,768,false),external);
});

test('PDF page cache distinguishes source revisions and page numbers and honors cancellation', async (t) => {
  const { pdfPage } = await import('@wish-web/src/domain/media/requests.ts');
  const { previewCache } = await import('@wish-web/src/core/util/previewCache.ts');
  previewCache.clear();
  setBaseUrl('https://wish.test/api');
  let requests = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    requests++;
    return new Response(new Blob(['%PDF-page'], {type:'application/pdf'}));
  });
  const signal = new AbortController().signal;
  const first = await pdfPage('s', 'blob', 1, signal, 'v1');
  assert.equal(await pdfPage('s', 'blob', 1, signal, 'v1'), first);
  assert.equal(requests, 1);
  await pdfPage('s', 'blob', 2, signal, 'v1');
  await pdfPage('s', 'blob', 1, signal, 'v2');
  assert.equal(requests, 3);
  setBaseUrl('https://another-wish.test/api');
  await pdfPage('s', 'blob', 1, signal, 'v2');
  assert.equal(requests, 4, 'identical session IDs and revisions on different servers do not share PDF bytes');
  const cancelled = new AbortController();
  cancelled.abort();
  await assert.rejects(pdfPage('s', 'blob', 1, cancelled.signal, 'v1'), {name:'AbortError'});
  assert.equal(requests, 4);
  previewCache.clear();
});

test('raw PDF endpoint bypasses the domain cache', async (t) => {
  const { pdfPage } = await import('@wish-web/src/core/api/endpoints.ts');
  setBaseUrl('https://wish.test/api');
  let requests = 0;
  t.mock.method(globalThis, 'fetch', async () => { requests++; return new Response('%PDF'); });
  const signal = new AbortController().signal;
  await pdfPage('s', 'blob', 1, signal);
  await pdfPage('s', 'blob', 1, signal);
  assert.equal(requests, 2);
});

test('tiny video captures without waiting for a seeked event that never arrives', async (t) => {
  const { videoThumbnail } = await import('@wish-web/src/domain/media/videoThumbnail.ts');
  let draws = 0, cleaned = false;
  const video: any = {
    duration: 0.001, currentTime: 0, seeking: false, videoWidth: 100, videoHeight: 100,
    pause() {}, removeAttribute() {}, load() { cleaned = true; },
    set src(_: string) { queueMicrotask(() => this.onloadeddata()); },
  };
  const canvas = { getContext: () => ({ drawImage: () => { draws++; } }), toBlob: (callback: (value: Blob) => void) => callback(new Blob(['cover'])) };
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { createElement: (kind: string) => kind === 'video' ? video : canvas } });
  t.after(() => { if (previous) Object.defineProperty(globalThis, 'document', previous); else Reflect.deleteProperty(globalThis, 'document'); });
  assert.equal(await (await videoThumbnail('video', new AbortController().signal)).text(), 'cover');
  assert.equal(draws, 1);
  assert.equal(cleaned, true);
});

test('persisted image references resolve to session URLs in their original content order', async () => {
  const { entryView } = await import('@wish-web/src/core/api/projections.ts');
  const image = { mime_type: 'image/png', blob_id: 'a'.repeat(64), byte_count: 12 };
  const projected = entryView({record:{sequence:1,recorded_at:0}, content:{kind:'message',value:{id:1,message:{Assistant:{content:[{Text:{text:'before'}},{ImageRef:image},{Text:{text:'after'}}]}}}}}, 'session');
  assert.deepEqual(projected.payload.content, [{type:'text',text:'before'},{type:'image',...image,immutable_image:true,blob_id:`session/${image.blob_id}`},{type:'text',text:'after'}]);
});

test('relative image URLs without browser location remain unchanged', () => {
  setBaseUrl('https://wish.test/api');
  const src = `/api/sessions/session/blobs/${'a'.repeat(64)}`;
  assert.equal(globalThis.location, undefined);
  assert.equal(imagePreviewUrl(src, 384, false), src);
});

test('previewSubdomainBase normalizes loopback hosts and rejects bare IP origins', async () => {
  const { previewSubdomainBase } = await import('@wish-web/src/domain/media/previewOrigin.ts');
  assert.equal(previewSubdomainBase('http://127.0.0.1:8790/api')?.base, 'localhost');
  assert.equal(previewSubdomainBase('http://localhost:8790/api')?.base, 'localhost');
  assert.equal(previewSubdomainBase('http://[::1]:8790/api')?.base, 'localhost');
  assert.equal(previewSubdomainBase('https://wish.example.com/api')?.base, 'wish.example.com');
  assert.equal(previewSubdomainBase('http://192.168.1.25:8790/api'), null);
  assert.equal(previewSubdomainBase('http://[fe80::1]:8790/api'), null);
  assert.equal(previewSubdomainBase('not-a-url'), null);
});

test('webpage state and element inspection format structured text references', async () => {
  const { buildPageReference, formatPageState, formatPickedElement } = await import('@wish-web/src/domain/media/pageInspect.ts');
  const { validReference } = await import('@wish-web/src/core/replyReferences.ts');
  const state = {
    title: 'Demo App',
    url: '/demo.html#step-2',
    viewport: { width: 800, height: 600 },
    scroll: { x: 0, y: 300, maxX: 0, maxY: 600, percent: 50 },
    headings: ['Step 2: Configure'],
    status: ['Progress: 2/4'],
    controls: [{ label: 'API Token', tag: 'input', type: 'password', value: '[redacted]' }],
    text: 'Visible content here',
    errors: ['TypeError: boom (app.js:12)'],
  };
  const formattedState = formatPageState(state, 'demo.html');
  assert.equal(formattedState.label, 'demo.html · 50%');
  assert.match(formattedState.text, /URL: \/demo\.html#step-2/);
  assert.match(formattedState.text, /Progress: 2\/4/);
  assert.match(formattedState.text, /\[redacted\]/);
  assert.match(formattedState.text, /TypeError: boom/);

  const stateRef = buildPageReference({
    session: 's1',
    blob: 'b1',
    fileName: 'demo.html',
    ...formattedState,
  });
  assert.equal(validReference(stateRef), true);
  assert.equal(stateRef.source, 'webpage');
  assert.equal(stateRef.blob, 'b1');
  assert.equal(stateRef.fileName, 'demo.html');

  const formattedEl = formatPickedElement(
    {
      state,
      element: {
        selector: '#submit-btn',
        tag: 'button',
        attrs: { id: 'submit-btn', type: 'submit' },
        rect: { x: 20, y: 40, width: 120, height: 36 },
        styles: {
          display: 'inline-flex',
          position: 'static',
          color: 'rgb(255, 255, 255)',
          backgroundColor: 'rgb(37, 99, 235)',
          fontSize: '14px',
          overflow: 'visible',
          zIndex: 'auto',
          opacity: '1',
        },
        text: 'Save changes',
        html: '<button id="submit-btn" type="submit">Save changes</button>',
      },
    },
    'demo.html',
  );
  assert.equal(formattedEl.label, 'demo.html · #submit-btn');
  assert.match(formattedEl.text, /Element: #submit-btn \(<button>\)/);
  assert.match(formattedEl.text, /Save changes/);
});
