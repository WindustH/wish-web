// Use the production Web proxy and a real disposable Core seeded by test_mentions.py.
import assert from 'node:assert/strict';
import { browserSession } from '../frontend/browserFixture.mjs';
import { writeScreenshot } from '../artifacts.mjs';

const [base, session] = process.argv.slice(2);
assert.equal(new URL(base).hostname, '127.0.0.1');
async function review({ send, js, until, click }, narrow) {
  const size = (width, height) =>
    send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 900 });
  const go = () => send('Page.navigate', { url: `${base}/#/s/${session}` });
  const locateLink = async (label, selector = 'a[data-file-mention]') => {
    const find = `Array.from(document.querySelectorAll(${JSON.stringify(selector)})).find(e=>e.textContent.includes(${JSON.stringify(label)}))`;
    await until(`!!(${find})`, `link or card rendered: ${label}`);
    await js(
      `{const node=${find};node.scrollIntoView({block:'nearest'});node.dataset.testTarget='line-link'}`,
    );
    await click('[data-test-target="line-link"]');
    await js(`document.querySelector('[data-test-target="line-link"]')?.removeAttribute('data-test-target')`);
  };
  const target = '[data-line-target]';
  const found = async (line, text) => {
    await until(
      `(() => {
      const row=document.querySelector('${target}[data-line="${line}"]'),scroller=row?.closest('.source-scroll');
      if(!row||!scroller||!row.textContent.includes(${JSON.stringify(text)}))return false;
      const r=row.getBoundingClientRect(),s=scroller.getBoundingClientRect();
      return r.top>=Math.max(s.top,0)-1 && r.bottom<=Math.min(s.bottom,innerHeight)+1 &&
        getComputedStyle(row).backgroundColor!=='rgba(0, 0, 0, 0)' && row.getAttribute('aria-current')==='location';
    })()`,
      `highlighted and in view: line ${line}`,
    );
    assert.equal(
      await js(
        `[...document.querySelectorAll('${target}')].every(el=>el.dataset.line===${JSON.stringify(String(line))})`,
      ),
      true,
      'no stale neighboring highlight',
    );
  };
  const absent = async (message) => {
    await until(
      `new RegExp(${JSON.stringify(message)},'i').test(document.querySelector('.source-line-status')?.textContent??'')`,
      `explain ${message}`,
    );
    assert.equal(await js(`!!document.querySelector('${target}')`), false);
  };
  if (narrow) {
    await size(390, 844);
    await send('Emulation.setTouchEmulationEnabled', { enabled: true });
    await go();
    await locateLink('Absolute encoded');
    await found(95, 'line-0095 中文');
    assert.equal(await js('document.documentElement.scrollWidth <= 390'), true);
    await writeScreenshot(send, 'blob-line-narrow.png');
    return;
  }
  await size(1140, 840);
  await go();
  await locateLink('Generated');
  await found(1587, 'line-1587 中文');
  assert.ok(await js('document.querySelector(".source-scroll").scrollTop>1000'));
  await writeScreenshot(send, 'blob-line-generated-desktop.png');
  await locateLink('Absolute encoded');
  await found(95, 'line-0095 中文');
  await locateLink('Root alias');
  await found(1043, 'line-1043 中文');
  await locateLink('Bare alias');
  await found(121, 'line-0121 中文');
  await locateLink('No line');
  await until(
    `!!document.querySelector('.source-code') && !document.querySelector('${target}') && !document.querySelector('.source-line-status')`,
    'same unanchored file has ordinary preview',
  );
  await locateLink('Last line');
  await found(2, 'Last line without a trailing newline');
  await locateLink('Out of range');
  await absent('has no line 3|没有第 3 行');
  await locateLink('Single line');
  await found(1, 'Entire one-line file');
  await locateLink('HTML source');
  await found(2, '<h1>Visible rich preview</h1>');
  assert.equal(await js(`!!document.querySelector('#session-sidebar iframe')`), false);
  await locateLink('HTML preview');
  await until(
    `!!document.querySelector('#session-sidebar iframe') && !document.querySelector('${target}')`,
    'unanchored HTML returns to preview',
  );
  await locateLink('Search limit');
  await absent('preview.s search limit|预览的行查找范围');
  await writeScreenshot(send, 'blob-line-limit-desktop.png');
}
await browserSession(undefined, (api) => review(api, false));
await browserSession(undefined, (api) => review(api, true));
console.log(
  'Real CLI/Chromium: generated Markdown, structural card, literal path, aliases, line changes, HTML source/default, no anchor, EOF, bounded index, 390px',
);
