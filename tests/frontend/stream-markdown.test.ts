import test from 'node:test';
import assert from 'node:assert/strict';
import { createRenderer, h, nextTick, ref } from 'vue';
import { useLiveMarkdown } from '@wish-web/src/features/sessions/useLiveMarkdown.ts';
import type { Ref } from 'vue';
import { streamingText } from '@wish-web/src/ui/streamingText.ts';

test('stream rendering coalesces deltas and flushes the final answer before completion', () => {
  const previous = globalThis.cancelAnimationFrame;
  globalThis.cancelAnimationFrame = () => {};
  try {
    const renders: string[] = [];
    const stream = streamingText(text => renders.push(text));
    const start = 'x'.repeat(5000);
    stream.write(start);
    for (let i = 1; i <= 30; i++) stream.write(start + '.'.repeat(i));
    assert.equal(renders.length, 1);
    stream.flush();
    assert.deepEqual(renders, [start, start + '.'.repeat(30)]);
    stream.cancel();
  } finally { globalThis.cancelAnimationFrame = previous; }
});

test('stream-markdown preserves its user-facing contract', async (t) => {
  // A stream stays a single document, including blank lines and forward references.
  const originalRaf = globalThis.requestAnimationFrame, originalCancel = globalThis.cancelAnimationFrame;
  t.after(() => { globalThis.requestAnimationFrame = originalRaf; globalThis.cancelAnimationFrame = originalCancel; });
  const frames = new Map<number, FrameRequestCallback>();
  let frame = 0;
  globalThis.requestAnimationFrame = callback => { frames.set(++frame, callback); return frame; };
  globalThis.cancelAnimationFrame = id => frames.delete(id);
  const renderer = createRenderer({
    createElement: () => ({}), insert() {}, remove() {}, setElementText() {}, patchProp() {},
    createText: () => ({}), createComment: () => ({}), setText() {},
    parentNode: () => null, nextSibling: () => null,
  });
  const input = ref('');
  let rendered!: Ref<string>;
  const app = renderer.createApp({ setup() { rendered = useLiveMarkdown(input).liveMarkdown; return () => h('div'); } });
  app.mount({});
  t.after(() => app.unmount());
  const flush = async () => { await nextTick(); for (const callback of [...frames.values()]) callback(performance.now()); await nextTick(); };
  const document = '# Heading\n\nParagraph.\n\n1. First\n\n   Continuation\n\n2. Second\n\n[link][ref]\n\n[ref]: https://example.com';
  for (let i = 1; i <= document.length; i++) { input.value = document.slice(0, i); await flush(); assert.equal(rendered.value, input.value); }
  input.value += '\n\nNext'; await nextTick(); assert.equal(frames.size, 1);
  input.value = ''; await nextTick(); assert.equal(rendered.value, ''); assert.equal(frames.size, 0);
  input.value = 'x'.repeat(5000); await nextTick();
  input.value += '\n\n1. More'; await nextTick(); assert.notEqual(rendered.value, input.value);
  await new Promise(resolve => setTimeout(resolve, 220)); assert.equal(rendered.value, input.value);
  input.value += ' pending'; await nextTick(); const before = rendered.value;
  app.unmount(); await new Promise(resolve => setTimeout(resolve, 220)); assert.equal(rendered.value, before);
  assert.equal(frames.size, 0);
});
