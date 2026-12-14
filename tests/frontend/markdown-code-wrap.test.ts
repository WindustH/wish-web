import test from 'node:test';
import assert from 'node:assert/strict';
import MarkdownIt from 'markdown-it';
import { isWrapped, setWrapped } from '@wish-web/src/ui/codeWrapState.ts';
import { markdownFence } from '@wish-web/src/ui/markdownFence.ts';

test('fence keys follow the original content, and rendered controls ignore wrap state', () => {
  const md = new MarkdownIt().use(markdownFence);
  const render = (text = 'const a = 1;', lang = 'js') =>
    md.render(`~~~${lang}\n${text}\n~~~`, { copyLabel: 'Copy', wrapLabel: 'Wrap "lines"' });
  const html = render(),
    key = html.match(/data-code-key="([a-z0-9]+)"/)![1];
  assert.match(html, /data-code-wrap aria-label="Wrap &quot;lines&quot;"[^>]+aria-pressed="false"/);
  setWrapped(key, true);
  assert.equal(render(), html);
  assert.ok(render(undefined, 'ts').includes(`data-code-key="${key}"`));
  assert.ok(!render('const a = 2;').includes(`data-code-key="${key}"`));
  setWrapped(key, false);
});
test('only the last 512 enabled content keys survive, in insertion order', () => {
  for (let i = 0; i < 512; i++) setWrapped('test' + i, true);
  setWrapped('test0', true);
  setWrapped('test512', true);
  assert.equal(isWrapped('test0'), false);
  assert.equal(isWrapped('test1'), true);
  setWrapped('test1', false);
  assert.equal(isWrapped('test1'), false);
  setWrapped('test513', true);
  assert.equal(isWrapped('test2'), true);
});
