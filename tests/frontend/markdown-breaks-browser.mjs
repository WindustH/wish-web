import { writeScreenshot } from '../artifacts.mjs';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';

import { browserFixture } from './browserFixture.mjs';

const source =
  '| 概念 | 说明 |\n| --- | --- |\n| 操作系统 | 管理硬件资源的程序集，同时向应用程序提供系统服务。<br>📖 **参考：** [ch01-OSIntroduction.pdf 第 42 页](/tmp/ch01-OSIntroduction.pdf#page=42) |\n| 命令解释器 | 命令解释器（Shell）的核心职责是读取并执行用户输入的下一条命令。<br />📖 **参考：** [ch02-OperatingSystemStructure.pdf](/tmp/ch02-OperatingSystemStructure.pdf) |\n\n代码中的标签仍然是文字：`<br>`。';
const html = `<!doctype html><html data-theme="dark"><body><main id="app" style="max-width:1000px;padding:24px"></main><script type="module">
import {createApp,h,ref,nextTick} from 'vue';
import Markdown from '/src/ui/components/Markdown.vue';
import {markdownSelection} from '/src/ui/markdownSelection.ts';
import '/src/styles/tokens.css';import '/src/styles/base.css';import '/src/styles/components.css';
const source=${JSON.stringify(source)},text=ref(source);
createApp({render:()=>h(Markdown,{text:text.value,streaming:true})}).mount('#app');
window.fixture={text,source,nextTick,extract(selector){const range=document.createRange();range.selectNodeContents(document.querySelector(selector));return markdownSelection(range,document.querySelector('#app'),range.toString());}};
</script></body></html>`;

await browserFixture(html, async ({ js, until, send }) => {
  await until('document.querySelectorAll("td br").length===2', 'explicit table line breaks');
  assert.equal(await js('document.querySelector("table").textContent.includes("<br")'), false);
  assert.equal(await js('document.querySelector("p code").textContent'), '<br>');
  assert.equal(await js('document.querySelectorAll("a.file-mention").length'), 2);
  assert.ok(
    await js(
      `(()=>{const cell=document.querySelectorAll('td')[1],first=cell.querySelector('span[data-md]'),link=cell.querySelector('a');return link.getBoundingClientRect().top>first.getBoundingClientRect().top+10})()`,
    ),
    'reference appears on a second line',
  );
  assert.equal(await js('fixture.extract("tr:nth-child(1)")'), '| 概念 | 说明 |');
  assert.equal(await js('fixture.extract("tbody tr")'), source.split('\n')[2]);
  assert.equal(await js('fixture.extract(".markdown")'), source, 'copy/reply preserves original break tags');
  await js(
    'window.firstTable=document.querySelector("table");fixture.text.value=fixture.source+"\\n\\n继续输出";fixture.nextTick()',
  );
  assert.equal(await js('firstTable===document.querySelector("table")'), true, 'unchanged streaming table retains DOM');

  await writeScreenshot(send, '/tmp/wish-markdown-breaks.png');
  await js('fixture.text.value="before<br";fixture.nextTick()');
  assert.equal(await js('document.querySelectorAll("br").length'), 0);
  await js('fixture.text.value="before<br>after";fixture.nextTick()');
  assert.equal(await js('document.querySelectorAll("br").length'), 1, 'streaming break completes');
  assert.equal(await js('fixture.extract("p")'), 'before<br>after');
  await js('fixture.text.value="<br onclick=alert(1)><script>alert(1)</script>";fixture.nextTick()');
  assert.equal(await js('document.querySelector(".markdown").querySelectorAll("br,script").length'), 0);
  console.log(
    'Markdown explicit breaks: table layout, file mentions, code literals, source selection/copy, streaming and escaped HTML passed',
  );
});

// A different local port is an external origin without requiring public network access.
const referrals = new Map();
const imageServer = createServer((request, response) => {
  referrals.set(request.url, request.headers.referer);
  response.writeHead(200, { 'content-type': 'image/png' });
  response.end(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/a9sAAAAASUVORK5CYII=', 'base64'));
}).listen(0, '127.0.0.1');
try {
  await once(imageServer, 'listening');
  const authority = `127.0.0.1:${imageServer.address().port}`;
  const images = `![External image](http://${authority}/image.png)\n\n![Protocol relative](//${authority}/relative.png)`;
  await browserFixture(html, async ({ js, until }) => {
    await js(`fixture.text.value=${JSON.stringify(images)};fixture.nextTick()`);
    await until('[...document.querySelectorAll(".markdown img")].filter(img=>img.naturalWidth>0).length===2', 'external Markdown images load');
    assert.deepEqual(await js('[...document.querySelectorAll(".markdown img")].map(img=>[img.referrerPolicy,img.loading,img.decoding])'),
      [['no-referrer', 'lazy', 'async'], ['no-referrer', 'lazy', 'async']]);
    assert.ok(referrals.has('/image.png') && referrals.has('/relative.png'));
    assert.equal(referrals.get('/image.png'), undefined);
    assert.equal(referrals.get('/relative.png'), undefined);
    await js(`new Promise(resolve=>{const img=new Image();img.onload=resolve;img.src='http://${authority}/control.png'})`);
    assert.match(referrals.get('/control.png'), /^http:\/\/127\.0\.0\.1:\d+\/$/, 'same browser sends its origin without the image policy');
  });
  console.log('Markdown external images: sanitized markup preserves lazy decoding and sends no Referer');
} finally {
  imageServer.closeAllConnections();
  await new Promise((resolve) => imageServer.close(resolve));
}
