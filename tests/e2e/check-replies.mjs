import assert from 'node:assert/strict';
import { browserSession } from '../frontend/browserFixture.mjs';
const [base, session, pdf] = process.argv.slice(2);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
for (let i = 0; i < 100; i++) {
  try {
    if ((await fetch(base + '/healthz')).ok) break;
  } catch {}
  await sleep(50);
}
await browserSession(null, async ({ send, js, until, click }) => {
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 950, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: `${base}/#/s/${session}` });
  await sleep(500);
  await until('!!document.querySelector(".entry.assistant .body .markdown p")', 'stored assistant loads');
  await js(
    `(()=>{const el=document.querySelector('.entry.assistant .body .markdown p'),range=document.createRange();range.selectNodeContents(el);getSelection().removeAllRanges();getSelection().addRange(range);el.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true}));})()`,
  );
  await until(
    '[...document.querySelectorAll("[role=menuitem]")].some(e=>/引用|Quote/.test(e.textContent))',
    'reply menu',
  );
  await js(`[...document.querySelectorAll('[role=menuitem]')].find(e=>/引用|Quote/.test(e.textContent)).click()`);
  await until('!!document.querySelector(".reply-reference-token")', 'draft reference appears');
  await click('.send-btn');
  await until('document.querySelectorAll(".reply-underlines i").length>0', 'successful reply linked to original');
  await until('!!document.querySelector(".reply-message-chip")', 'sent reference displays as chip');
  const mark = await js(
    `(()=>{const b=document.querySelector('.reply-underlines i').getBoundingClientRect();return {x:b.x+3,y:b.y-4}})()`,
  );
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...mark });
  await until('!!document.querySelector(".reply-preview .markdown p")', 'reply body fetched from real API');
  assert(await js('document.querySelector(".reply-preview .markdown").textContent.length>0'));
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 0, y: 0 });
  await until('!document.querySelector(".reply-preview")', 'hover preview closes after leaving');
  // Reload reconstructs backlinks from history, not from this page's memory.
  await send('Page.reload');
  await sleep(500);
  await until('document.querySelectorAll(".reply-underlines i").length>0', 'backlinks survive refresh');
  await click('[data-session-panel=library]');
  await until(`!!document.querySelector('[data-blob-id="${pdf}"]')`, 'PDF library item');
  await js('Promise.all(document.querySelector(".island-sidebar").getAnimations().map(a=>a.finished))');
  await click(`[data-blob-id="${pdf}"]`);
  await until('document.querySelectorAll(".pdf-scroll-page canvas").length===2', 'real PDF rendered');
  // Enlarge the short fixture pages so page 2 can align to the viewport's top.
  // At fit width both pages may fit in one viewport and scrolling cannot select it.
  await js(
    `(()=>{const zoom=document.querySelector('.pdf-toolbar button:last-child');for(let i=0;i<4;i++)zoom.click()})()`,
  );
  await until(
    'document.querySelector(".pdf-zoom-reset")?.textContent.trim()==="200%" && !document.querySelector(".pdf-preview [aria-busy=true]")',
    'PDF zoom settles',
  );
  await js(
    `(()=>{const input=document.querySelector('.pdf-page-number input');input.value='2';input.dispatchEvent(new Event('change',{bubbles:true}))})()`,
  );
  await until('document.querySelector(".pdf-page-number input")?.value==="2"', 'second PDF page');
  await sleep(150);
  const area = await js(
    `(()=>{const b=document.querySelectorAll('.pdf-scroll-page canvas')[1].getBoundingClientRect();return{x:b.x,y:b.y,w:b.width,h:b.height}})()`,
  );
  await send('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    button: 'left',
    buttons: 1,
    clickCount: 1,
    x: area.x + area.w * 0.25,
    y: area.y + area.h * 0.25,
  });
  await send('Input.dispatchMouseEvent', {
    type: 'mouseMoved',
    button: 'left',
    buttons: 1,
    x: area.x + area.w * 0.65,
    y: area.y + area.h * 0.65,
  });
  await send('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    button: 'left',
    buttons: 0,
    clickCount: 1,
    x: area.x + area.w * 0.65,
    y: area.y + area.h * 0.65,
  });
  await until('!!document.querySelector(".region-reply-menu")', 'PDF region menu');
  await click('.region-reply-menu button');
  await until('!!document.querySelector(".reply-reference-token")', 'PDF crop inserted');
  await click('.send-btn');
  await until('document.querySelectorAll(".reply-message-chip").length===2', 'PDF reference sent');
  let media;
  for (let attempt = 0; attempt < 40 && !media; attempt++) {
    const inputs = await js(
      `fetch('/api/sessions/${session}/history?order=desc&limit=20',{headers:{'X-Wish-Api-Contract':'5'}}).then(r=>r.json()).then(p=>p.items.map(i=>i.content.value.message?.User).filter(Boolean))`,
    );
    media = inputs.find((m) => m.metadata?.references?.[0]?.page === 2);
    if (!media) await sleep(100);
  }
  assert(media, 'durable PDF reference');
  assert.equal(media.metadata.references[0].blob, pdf);
  assert.equal(media.metadata.references[0].region.unit, 'pt');
  assert(
    media.content.some((b) => b.ImageRef),
    'model gets actual crop image',
  );
  assert(
    media.content.some((b) => b.Text?.text.includes('page=2')),
    'model gets page and coordinates',
  );
  // Navigate away from the PDF page, then click the sent chip to restore the referenced page.
  await js('document.querySelector(".pdf-viewport").scrollTop=0');
  await until('document.querySelector(".pdf-page-number input")?.value==="1"', 'PDF moves away');
  await js('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
  await js(
    '[...document.querySelectorAll(".reply-message-chip")].find(el=>el.textContent.toLowerCase().includes("pdf")).click()',
  );
  await until('document.querySelector(".pdf-page-number input")?.value==="2"', 'reference locates PDF page');
  await until('!!document.querySelector(".region-selection-mask")', 'reference restores selected region');
  console.log(
    'Real session: text reply, server backlink, hover fetch, reload, PDF page crop/image payload and reverse navigation passed',
  );
});
