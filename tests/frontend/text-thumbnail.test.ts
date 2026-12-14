import test from 'node:test';
import assert from 'node:assert/strict';
import { setAccessToken, setBaseUrl } from '@wish-web/src/core/api/client.ts';
import type { LibraryBlob } from '@wish-web/src/core/api/types.ts';
import { previewCache } from '@wish-web/src/core/util/previewCache.ts';
import { textThumbnail, textThumbnailKey } from '@wish-web/src/domain/media/textThumbnail.ts';
import { cfg } from '@wish-web/src/core/config.ts';

const blob: LibraryBlob = { id: 'a'.repeat(64), name: 'notes.md', mime_type: 'text/plain', byte_count: 50_000, modified_at: 1 };
test.beforeEach(() => { previewCache.clear(); setBaseUrl('https://fixture.test/api'); setAccessToken('fixture-token'); });
test.afterEach(() => { previewCache.clear(); setAccessToken(''); });

test('text covers read only a bounded prefix even when Range is ignored, and reuse it', async (t) => {
  let cancelled = false;
  const fetch = t.mock.method(globalThis, 'fetch', async (_url: unknown, init: RequestInit) => {
    assert.equal(new Headers(init.headers).get('range'), 'bytes=0-8191');
    assert.equal(new Headers(init.headers).get('authorization'), 'Bearer fixture-token');
    return new Response(new ReadableStream<Uint8Array>({
      start(controller) { controller.enqueue(new TextEncoder().encode('x'.repeat(8191) + '中文'.repeat(1000))); },
      cancel() { cancelled = true; },
    }), { status: 200 });
  });
  const signal = new AbortController().signal;
  assert.equal(await textThumbnail('session', blob, signal), 'x'.repeat(8191), 'a partial UTF-8 character at the boundary is omitted');
  assert.ok(cancelled, 'remaining response body is cancelled');
  assert.equal(await textThumbnail('session', blob, signal), 'x'.repeat(8191));
  assert.equal(fetch.mock.callCount(), 1, 'immutable prefix is cached');
  assert.equal(previewCache.entry(textThumbnailKey('session', blob.id))?.value?.size, 8191);
});

test('linked text revalidates versions without downloading unchanged contents', async (t) => {
  let version = 'v1', downloads = 0;
  t.mock.method(globalThis, 'fetch', async (url: unknown) => {
    if (String(url).endsWith('/meta')) return Response.json({ ...blob, version });
    downloads++;
    return new Response(version);
  });
  const linked = { ...blob, linked: true }, signal = new AbortController().signal;
  assert.equal(await textThumbnail('session', linked, signal), 'v1');
  assert.equal(await textThumbnail('session', linked, signal), 'v1');
  assert.equal(downloads, 1);
  version = 'v2';
  assert.equal(await textThumbnail('session', linked, signal), 'v2');
  assert.equal(downloads, 2);
});

test('failed or aborted text reads cannot populate the shared preview cache', async (t) => {
  const controller = new AbortController();
  t.mock.method(globalThis, 'fetch', async (_url: unknown, init: RequestInit) => new Response(new ReadableStream({
    start(stream) {
      init.signal!.addEventListener('abort', () => stream.error(init.signal!.reason), { once: true });
      queueMicrotask(() => controller.abort());
    },
  })));
  await assert.rejects(textThumbnail('session', blob, controller.signal), { name: 'AbortError' });
  assert.equal(previewCache.entry(textThumbnailKey('session', blob.id)), undefined);
  t.mock.restoreAll();
  t.mock.method(globalThis, 'fetch', async () => new Response(new Uint8Array([0xff, 0xfe])));
  await assert.rejects(textThumbnail('session', blob, new AbortController().signal), TypeError);
  assert.equal(previewCache.entry(textThumbnailKey('session', blob.id)), undefined);
});

test('a stalled text response expires without retaining an unfinished thumbnail', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const previous = cfg.api.requestTimeoutMs;
  cfg.api.requestTimeoutMs = 100;
  t.after(() => { cfg.api.requestTimeoutMs = previous; });
  let started!: () => void;
  const ready = new Promise<void>(resolve => { started = resolve; });
  t.mock.method(globalThis, 'fetch', async (_url: unknown, init: RequestInit) => new Response(new ReadableStream({
    start(stream) {
      init.signal!.addEventListener('abort', () => stream.error(init.signal!.reason), { once: true });
      started();
    },
  })));
  const loading = textThumbnail('session', blob, new AbortController().signal);
  await ready;
  t.mock.timers.tick(100);
  await assert.rejects(loading, { name: 'TimeoutError' });
  assert.equal(previewCache.entry(textThumbnailKey('session', blob.id)), undefined);
});
