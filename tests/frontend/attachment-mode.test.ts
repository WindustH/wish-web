import assert from 'node:assert/strict';
import test from 'node:test';
import { initialInput, uploadAttachments, type AttachmentInput } from '@wish-web/src/core/attachments.ts';

test('first and subsequent inputs agree on automatic, native and reference-only file delivery', async () => {
  for (const [mode, wire] of [
    [{}, {}],
    [{ perceive: true }, { perceive: true }],
    [{ autoPerceive: true }, { auto_perceive: true }],
  ] as const) {
    const file: AttachmentInput = {
      kind: 'file',
      name: 'demo.wav',
      mime: 'audio/wav',
      bytes: new Uint8Array([1, 2, 3]).buffer,
      stored: { owner: 'session', id: 'a'.repeat(64) },
      ...mode,
    };
    const draft = await initialInput('test', [file], 'request');
    const { blocks } = await uploadAttachments('session', [file], { verifyStored: async () => ({}) });
    for (const value of [draft.attachments[0], blocks[0]]) {
      assert.ok(value);
      assert.deepEqual(
        Object.fromEntries(Object.entries(value).filter(([key]) => key === 'perceive' || key === 'auto_perceive')),
        wire,
      );
    }
  }
});
