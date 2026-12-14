import test from 'node:test';
import assert from 'node:assert/strict';
import { absUrl, getConnectionScope, setBaseUrl } from '@wish-web/src/core/api/client.ts';
import { peekCached, readCached, suspendCached, writeCached } from '@wish-web/src/core/util/responseCache.ts';
import { use } from '@wish-web/src/platform/index.ts';

test('storage identity follows HTTP base changes without sharing same-server account data', async () => {
  const reads: string[] = [];
  const storage = new Map<string, unknown>();
  let finishRead = (_value: unknown) => {};
  use('responseCache', {
    async read(key) {
      reads.push(key);
      if (key.endsWith('\nlate')) return new Promise((resolve) => (finishRead = resolve));
      return storage.get(key);
    },
    async write(key, value) {
      storage.set(key, value);
    },
    async clear() {
      storage.clear();
    },
  });

  const base = 'http://127.0.0.1:12345/api';
  assert.equal(getConnectionScope(), '/api');
  setBaseUrl(base, 'first');
  assert.equal(absUrl('/sessions'), `${base}/sessions`);
  writeCached('sessions', ['first']);
  assert.deepEqual(storage.get('first\nsessions'), ['first']);

  setBaseUrl(base, 'second');
  assert.equal(getConnectionScope(), 'second');
  assert.equal(peekCached('sessions'), undefined);
  assert.equal(await readCached('sessions'), undefined);
  assert.deepEqual(reads, ['second\nsessions']);
  writeCached('sessions', ['second']);
  setBaseUrl(base, 'first');
  assert.deepEqual(peekCached('sessions'), ['first']);
  setBaseUrl(base);
  assert.equal(getConnectionScope(), base);
  assert.equal(peekCached('sessions'), undefined);

  const pending = readCached('late');
  await suspendCached();
  finishRead(['old']);
  assert.equal(await pending, undefined);
  writeCached('late', ['another old response']);
  assert.equal(peekCached('late'), undefined);
});
