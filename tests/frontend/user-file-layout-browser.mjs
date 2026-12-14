import assert from 'node:assert/strict';
import { browserFixture } from './browserFixture.mjs';

const html = `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">
<main id="app" style="padding: 0 24px"></main><script type="module">
import {createApp, h, ref} from 'vue';
import {TooltipProvider} from 'reka-ui';
import UserEntry from '/src/domain/chat/entries/UserEntry.vue';
import {replyContextKey} from '/src/domain/references/context.ts';
import '/src/styles/tokens.css';import '/src/styles/base.css';import '/src/styles/components.css';import '/src/styles/features.css';
const file = (id, filename) => ({type:'file', blob_id:'session/'+id, filename, byte_count:95105843});
const long = file('book', 'Computer Organization and Design '.repeat(5)+'.pdf');
const short = file('notes', 'notes.txt');
const text = {type:'text', text:'这个是教材'};
window.fixture = {bookmarks: []};
createApp({render:()=>h(TooltipProvider,null,()=>h(UserEntry,{seq:1,content:[long,text,long,short,text]}))})
  .provide(replyContextKey, {session:ref('session'),revision:ref(0),links:async()=>[],bookmark:target=>fixture.bookmarks.push(target)})
  .mount('#app');
</script>`;

await browserFixture(html, async ({ js, send, until }) => {
  await until('document.querySelectorAll(".message-file").length === 3', 'single and grouped user files');
  for (const [width, containerWidth] of [
    [1280, ''],
    [1280, '270px'],
    [390, ''],
  ]) {
    await send('Emulation.setDeviceMetricsOverride', {
      width,
      height: 844,
      deviceScaleFactor: 1,
      mobile: width === 390,
    });
    await js(`document.querySelector('#app').style.width = ${JSON.stringify(containerWidth)}`);
    const groups = await js(`[...document.querySelectorAll('.file-group')].map(group => {
      const text = group.nextElementSibling.querySelector('.bubble').getBoundingClientRect();
      return [...group.querySelectorAll('.message-file')].map(card => {
        const rect = card.getBoundingClientRect();
        const label = card.querySelector('.attachment-file-label > span');
        const link = card.querySelector('a[download]');
        const dl = link.getBoundingClientRect();
        return {left: rect.left, top: rect.top, right: rect.right, textRight: text.right, start: group.getBoundingClientRect().left,
          clipped: label.scrollWidth > label.clientWidth && getComputedStyle(label).textOverflow === 'ellipsis',
          download: link.contains(document.elementFromPoint(dl.x + dl.width / 2, dl.y + dl.height / 2))};
      });
    })`);
    assert.deepEqual(
      groups.map((group) => group.length),
      [1, 2],
    );
    for (const cards of groups) {
      assert.ok(cards[0].clipped, 'a long filename has an ellipsis');
      for (const [i, card] of cards.entries()) {
        assert.ok(card.left >= card.start - 1 && card.download, 'card and download fit the container');
        const next = cards[i + 1];
        if (next && Math.abs(next.top - card.top) < 1) assert.ok(next.left >= card.right, 'files do not overlap');
        else
          assert.ok(
            Math.abs(card.textRight - card.right) <= 1,
            `last file on each line aligns with user text at ${width}px / ${containerWidth || 'auto'}: ${JSON.stringify(card)}`,
          );
      }
    }
    const [first, second] = groups[1];
    assert.equal(first.top === second.top, width === 1280 && !containerWidth, 'files share a line only when they fit');
    if (containerWidth) continue;
    const point = await js(`(() => {
      const rect = document.querySelector('.message-file').getBoundingClientRect();
      return { x: rect.left + 5, y: rect.top + rect.height / 2 };
    })()`);
    if (width === 390) {
      await send('Emulation.setTouchEmulationEnabled', { enabled: true });
      await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
      await until('!!document.querySelector("[role=menuitem]")', 'long press opens the file menu');
      await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } else {
      await send('Input.dispatchMouseEvent', { type: 'mousePressed', button: 'right', clickCount: 1, ...point });
      await send('Input.dispatchMouseEvent', { type: 'mouseReleased', button: 'right', clickCount: 1, ...point });
    }
    await until(
      '[...document.querySelectorAll("[role=menuitem]")].some(el => /书签|bookmark/i.test(el.textContent))',
      'file bookmark action',
    );
    await js(
      '[...document.querySelectorAll("[role=menuitem]")].find(el => /书签|bookmark/i.test(el.textContent)).click()',
    );
    await until('!document.querySelector("[role=menu]")', 'bookmark selection closes the file menu');
  }
  assert.deepEqual(await js('fixture.bookmarks'), [{ seq: 1 }, { seq: 1 }]);
});
