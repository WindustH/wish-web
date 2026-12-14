import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUuid } from '@wish-web/src/platform/uuid.ts';

test('UUID generation uses native randomUUID with the Crypto receiver when available', (t) => {
  const id = 'c0ffee00-cafe-4000-8000-0123456789ab';
  const native = t.mock.method(crypto, 'randomUUID', function (this: Crypto) {
    assert.equal(this, crypto);
    return id;
  });
  const fallback = t.mock.method(crypto, 'getRandomValues');
  assert.equal(randomUuid(), id);
  assert.equal(native.mock.callCount(), 1);
  assert.equal(fallback.mock.callCount(), 0);
});

test('without randomUUID, getRandomValues produces exact v4 version and variant bits', (t) => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'crypto')!;
  const fill = t.mock.fn((bytes: Uint8Array) => {
    assert.equal(bytes.length, 16);
    bytes.set([0, 0x1a, 0x20, 0xff, 1, 2, 0xbc, 0xd7, 0x7d, 0x80, 0xff, 0xee, 0xdd, 0xcc, 0xbb, 0x0a]);
    return bytes;
  });
  Object.defineProperty(globalThis, 'crypto', { configurable: true, value: { getRandomValues: fill } });
  t.after(() => Object.defineProperty(globalThis, 'crypto', descriptor));
  assert.equal(randomUuid(), '001a20ff-0102-4cd7-bd80-ffeeddccbb0a');
  assert.equal(fill.mock.callCount(), 1);
});
