import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { attachmentDigest } from '@wish-web/src/core/attachmentDigest.ts';
import { attachmentDraftsFor, saveAttachmentDrafts, type AttachmentInput } from '@wish-web/src/core/attachments.ts';

test('insecure-origin hashing yields, preserves SHA-256, and stops cancelled edits', async (t) => {
  const crypto = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
  Object.defineProperty(globalThis, 'crypto', { configurable: true, value: undefined });
  t.after(() => { if (crypto) Object.defineProperty(globalThis, 'crypto', crypto); });
  const bytes = new Uint8Array(1024 * 1024 + 17).fill(123).buffer;
  let yielded = false;
  setTimeout(() => { yielded = true; }, 0);
  const digest = await attachmentDigest(bytes);
  assert.equal(yielded, true, 'a large LAN paste must not monopolize the main thread');
  assert.equal(digest, createHash('sha256').update(new Uint8Array(bytes)).digest('hex'));
  const cancelled = new AbortController();
  setTimeout(() => cancelled.abort(), 0);
  await assert.rejects(attachmentDigest(bytes, cancelled.signal), { name: 'AbortError' });
});

test('draft retention bounds bytes and evicts least recently used sessions, preserving the active draft', () => {
  const file = (mb: number): AttachmentInput => ({ kind: 'file', mime: 'application/octet-stream', bytes: new ArrayBuffer(mb * 1024 * 1024) });
  const released: AttachmentInput[][] = [];
  const save = (id: string, files: AttachmentInput[]) => saveAttachmentDrafts(id, files, items => released.push(items));
  const a = file(24), b = file(24), c = file(24), active = file(65);
  save('audit-a', [a]); save('audit-b', [b]);
  assert.deepEqual(attachmentDraftsFor('audit-a'), [a]);
  save('audit-c', [c]);
  assert.deepEqual(attachmentDraftsFor('audit-b'), []);
  assert.equal(released[0][0], b, 'reading the first draft keeps it recently used');
  save('audit-active', [active]);
  assert.deepEqual(attachmentDraftsFor('audit-a'), []);
  assert.deepEqual(attachmentDraftsFor('audit-c'), []);
  assert.equal(attachmentDraftsFor('audit-active')[0], active);
  save('audit-active', []);
});
