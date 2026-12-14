import { writeScreenshot } from '../artifacts.mjs';
import assert from 'node:assert/strict';

import { browserSession } from '../frontend/browserFixture.mjs';
import { libraryMenu } from '../frontend/libraryMenu.mjs';
const [base, session, encoded] = process.argv.slice(2);
const blobs = JSON.parse(encoded);
const sleep = (time) => new Promise((resolve) => setTimeout(resolve, time));
async function enterPdfPage(click, send, page) {
  await click('.pdf-page-number input');
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, modifiers: 2 });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, modifiers: 2 });
  await send('Input.insertText', { text: String(page) });
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
}
for (let i = 0; i < 100; i++) {
  try { if ((await fetch(base + '/healthz')).ok) break; } catch {}
  await sleep(50);
}
await browserSession(null, async ({ send, js, until, click: browserClick }) => {
  const click = async (selector) => {
    await js(`Promise.all(document.querySelector(${JSON.stringify(selector)})?.closest('.island-sidebar')?.getAnimations().map(animation=>animation.finished.catch(()=>{})) ?? [])`);
    await browserClick(selector);
  };
  const navigate = async (url) => {
    await sleep(250);
    await send('Page.navigate', { url });
    for (let attempt = 0; attempt < 100; attempt++) {
      try {
        if (await js(`location.href.split("#")[0]===${JSON.stringify(url.split("#")[0])} && document.readyState==='complete'`)) return;
      } catch (error) {
        if (error.code !== -32000) throw error;
      }
      await sleep(100);
    }
    throw Error('Page navigation did not complete');
  };
  const closeSidebar = async () => {
    await until('!document.querySelector(".library-menu")', 'category closes before sidebar toggle');
    await click('.chat-workspace [data-sidebar-toggle]');
  };
  await send('Page.addScriptToEvaluateOnNewDocument', {source: 'performance.setResourceTimingBufferSize(3000)'});
  await send('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
  await navigate(`${base}/#/s/${session}`);
  await until('!!document.querySelector(".chat-pane [contenteditable=true]")', 'session mounts');
  await until('document.querySelector(".message-image img")?.naturalWidth>0','chat image preview');
  assert(await js('performance.getEntriesByType("resource").some(entry=>entry.name.includes("/image?width=768"))'),'conversation uses a 768-pixel preview');
  await click('.message-image img');
  await until('document.querySelector("#session-sidebar .image-preview img")?.naturalWidth>0','chat original opens in the file sidebar');
  assert.equal(await js('document.querySelectorAll("#session-sidebar").length'),1);
  await click('[data-session-panel=library]');
  await until('document.querySelectorAll(".library-item").length===6','image back returns to Library');
  await closeSidebar();
  await until('!document.querySelector(".island-sidebar")?.checkVisibility()','sidebar closes');
  await js(`window.pdfReadBytes=0;window.pdfRanges=[];window.pdfRequests=[];const originalFetch=window.fetch.bind(window);window.fetch=async(...args)=>{const response=await originalFetch(...args);if(String(args[0]).includes("${blobs.pdf}")&&response.body){window.pdfRanges.push(response.headers.get('content-range'));window.pdfRequests.push(String(args[0]));const getReader=response.body.getReader.bind(response.body);response.body.getReader=(...options)=>{const reader=getReader(...options),read=reader.read.bind(reader);reader.read=async()=>{const result=await read();window.pdfReadBytes+=result.value?.byteLength||0;return result;};return reader;};}return response;};`);
  await js(`window.editor=document.querySelector('.chat-pane [contenteditable=true]');editor.focus()`);
  await js(`(()=>{window.oversizedRead=false;const file=new File(['small backing data'],'large.pdf',{type:'application/pdf'});Object.defineProperty(file,'size',{value:51*1024*1024});file.arrayBuffer=()=>{window.oversizedRead=true;throw Error('Oversized attachment must not be buffered')};const data=new DataTransfer();data.items.add(file);editor.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));})()`);
  await until('document.body.innerText.includes("50 MiB")', 'oversized composer attachment directs to Library');
  assert.equal(await js('window.oversizedRead'),false,'oversized attachment rejected before allocating ArrayBuffer');
  await send('Input.insertText', { text: 'Preserved draft' });
  await click('.chat-workspace [data-sidebar-toggle]');
  assert.equal(await js('Number(getComputedStyle(document.querySelector("[data-sidebar-toggle]")).opacity)<0.1'),true,'sidebar toggle disappears during expansion');
  await until('document.querySelectorAll(".library-item").length===6', 'catalog loads');
  await js('Promise.all(document.querySelector("[data-sidebar-toggle]").getAnimations().map(animation=>animation.finished))');
  assert.equal(await js('getComputedStyle(document.querySelector("[data-sidebar-toggle]")).opacity'),'1','sidebar toggle returns after expansion');
  assert.equal(await js('editor===document.querySelector(".chat-pane [contenteditable=true]")'), true);
  assert.equal(await js('editor.textContent'), 'Preserved draft');
  await click('.chat-pane [contenteditable=true]');
  assert.equal(await js('document.activeElement===editor && !!document.querySelector(".island-sidebar")?.checkVisibility()'), true, 'desktop conversation stays interactive');
  await js('Promise.all(document.querySelector(".island-sidebar").getAnimations().map(animation => animation.finished))');
  assert.equal(await js(`(()=>{const pane=document.querySelector('.chat-pane').getBoundingClientRect(),side=document.querySelector('.island-sidebar').getBoundingClientRect();return pane.right<=side.left&&side.right<=innerWidth;})()`), true, 'desktop sidebar is a separate panel');
  assert.equal(await js('document.querySelector(".library-scroll").getBoundingClientRect().top-document.querySelector(".island-sidebar").getBoundingClientRect().top<60'), true, 'Library controls occupy one compact row');
  const beforeResize = await js('document.querySelector(".island-sidebar").getBoundingClientRect().width');
  const edge = await js(`(()=>{const box=document.querySelector('.island-resize-handle').getBoundingClientRect();return {x:box.x+3,y:box.y+150};})()`);
  await send('Input.dispatchMouseEvent', {type:'mouseMoved',...edge});
  await send('Input.dispatchMouseEvent', {type:'mousePressed',button:'left',buttons:1,clickCount:1,...edge});
  await send('Input.dispatchMouseEvent', {type:'mouseMoved',button:'left',buttons:1,x:edge.x-70,y:edge.y});
  await send('Input.dispatchMouseEvent', {type:'mouseReleased',button:'left',buttons:0,clickCount:1,x:edge.x-70,y:edge.y});
  await until(`document.querySelector('.island-sidebar').getBoundingClientRect().width>${beforeResize+60}`, 'drag widens sidebar');
  const resizedWidth = await js('document.querySelector(".island-sidebar").getBoundingClientRect().width');
  assert.equal(await js('document.documentElement.classList.contains("resizing")'),false,'drag releases selection lock');
  await closeSidebar();
  await click('.chat-workspace [data-sidebar-toggle]');
  await until('document.querySelectorAll(".library-item").length===6', 'reopened catalog loads');
  await until(`Math.abs(document.querySelector('.island-sidebar').getBoundingClientRect().width-${resizedWidth})<1`, 'sidebar width persists after reopening');
  await js(`document.querySelector('.island-resize-handle').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true,cancelable:true}))`);
  await until(`Math.abs(document.querySelector('.island-sidebar').getBoundingClientRect().width-${resizedWidth-16})<1`, 'keyboard narrows sidebar');

  const filterLibrary = (label) => libraryMenu({click,js,until}, label, '^(筛选|Filter)$');
  await filterLibrary('^(图片|Images)$');
  await until('document.querySelectorAll(".library-item").length===1', 'image category filters catalog');
  await sleep(250);
  await closeSidebar();
  await until('!document.querySelector(".island-sidebar").checkVisibility()', 'sidebar hides without destroying catalog');
  await click('.chat-workspace [data-sidebar-toggle]');
  await until('document.querySelector(".island-sidebar").checkVisibility()', 'sidebar reopens');
  await js('Promise.all(document.querySelector(".island-sidebar").getAnimations().map(animation => animation.finished))');
  assert.equal(await js('document.querySelectorAll(".library-item").length'), 1, 'category survives closing');
  await filterLibrary('^(全部|All)$');
  await until('document.querySelectorAll(".library-item").length===6', 'all categories restore catalog');
  await until('!document.querySelector(".library-menu")','category menu finishes closing');

  await until(`document.querySelector('[data-blob-id="${blobs.cover}"] img')?.naturalWidth>0`, 'embedded audio cover');
  await until(`document.querySelector('[data-blob-id="${blobs.video}"] img')?.naturalWidth>0`, 'video thumbnail');
  assert.equal(await js(`!!document.querySelector('[data-blob-id="${blobs.video}"] .library-play')`), true);
  assert.equal(await js(`!!document.querySelector('[data-blob-id="${blobs.pdf}"] .library-pdf-icon')`), true);
  await until(`document.querySelector('[data-blob-id="${blobs.pdf}"] img')?.naturalWidth>0`, 'PDF first page thumbnail');
  await until('performance.getEntriesByType("resource").some(entry=>entry.name.includes("/image?width=384"))','Library uses a 384-pixel preview');

  await writeScreenshot(send, '/tmp/wish-library-desktop.png');
  const back = async () => click('[data-session-panel=library]');
  const cachedPdfBytes = await js('pdfReadBytes');
  await click(`[data-blob-id="${blobs.image}"]`);
  await until('document.querySelector(".blob-preview-image img")?.naturalWidth>0', 'image preview');
  await js('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
  await js('document.querySelector(".image-viewport").dispatchEvent(new WheelEvent("wheel",{deltaY:-200,bubbles:true,cancelable:true}))');
  await until('document.querySelector(".image-viewport")?.classList.contains("zoomed")', 'wheel zooms image');
  await closeSidebar();
  await until('!document.querySelector(".island-sidebar").checkVisibility()', 'zoomed image closes');
  await click('.chat-workspace [data-sidebar-toggle]');
  await until('document.querySelector(".island-sidebar").checkVisibility()', 'zoomed image reopens');
  await js('Promise.all(document.querySelector(".island-sidebar").getAnimations().map(animation => animation.finished))');
  assert.equal(await js('document.querySelector(".image-viewport").classList.contains("zoomed")'),true,'image zoom survives reopening');
  await click('.image-toolbar .sm');
  assert.equal(await js('document.querySelector(".image-viewport").classList.contains("zoomed")'),false,'image zoom resets');
  await back();
  await until(`document.querySelector('[data-blob-id="${blobs.pdf}"] img')?.naturalWidth>0`, 'cached PDF thumbnail');
  assert.equal(await js('pdfReadBytes'),cachedPdfBytes,'returning to Library reuses rendered PDF thumbnail');
  await click(`[data-blob-id="${blobs.pdf}"]`);
  await until('document.querySelector(".pdf-preview canvas")?.checkVisibility() && !document.querySelector(".pdf-preview [aria-busy=true]")', 'PDF renders');
  assert.equal(await js(`(()=>{const c=document.querySelector('.pdf-preview canvas');return c.getContext('2d').getImageData(c.width/2,c.height/2,1,1).data[0]>100})()`), true);
  assert.equal(await js(`pdfRequests.filter(url=>url.split('?')[0].endsWith("${blobs.pdf}")).length`),0,'PDF previews never request the original file');
  await until('pdfRequests.some(url=>url.includes("/pdf/page?page=2"))','next page preloads after current page');
  await until('document.querySelector(".pdf-preview .textLayer")?.textContent.includes("Native page 1")', 'native PDF text layer is selectable');
  assert.equal(await js(`(()=>{const span=[...document.querySelectorAll('.pdf-preview .textLayer span')].find(s=>s.textContent.includes('Native page 1'));const range=document.createRange();range.selectNodeContents(span);const selection=getSelection();selection.removeAllRanges();selection.addRange(range);const text=selection.toString();selection.removeAllRanges();return text;})()`),'Native page 1','native text can be selected and copied');
  assert.equal(await js(`(async()=>{const canvas=document.querySelector('.pdf-preview canvas'), before=canvas.getBoundingClientRect().width;document.querySelector('.pdf-toolbar button:last-child').click();await Promise.resolve();return canvas.getBoundingClientRect().width>before;})()`),true,'zoom immediately scales the existing page before repaint');
  await until('!document.querySelector(".pdf-preview [aria-busy=true]")','zoom repaints');

  await writeScreenshot(send, '/tmp/wish-native-pdf.png');

  assert(await js('pdfReadBytes')<4*1024*1024, 'native pages and thumbnails transfer less than half the source PDF');
  await js('window.pdfBlankFrames=0;window.pdfFrameChecks=0;window.checkPdfFrame=()=>{const c=document.querySelector(".pdf-preview canvas");if(c?.checkVisibility()){const data=c.getContext("2d").getImageData(c.width/2,c.height/2,1,1).data;if(data[3]===0||data[0]>250&&data[1]>250&&data[2]>250)window.pdfBlankFrames++;window.pdfFrameChecks++;}window.pdfFrame=requestAnimationFrame(window.checkPdfFrame);};window.checkPdfFrame()');
  for (let step=0;step<6;step++) {
    await js(`document.querySelector('.island-resize-handle').dispatchEvent(new KeyboardEvent('keydown',{key:'${step%2 ? 'ArrowRight' : 'ArrowLeft'}',bubbles:true,cancelable:true}))`);
    await sleep(30);
  }
  await sleep(500);
  await js('cancelAnimationFrame(window.pdfFrame)');
  assert(await js('pdfFrameChecks')>10,'observed rendering during resize');
  assert.equal(await js('pdfBlankFrames'),0,'resizing never clears the displayed page');
  await click('.pdf-toolbar button:first-child');
  await until('document.querySelectorAll(".pdf-bookmark-row").length===1','PDF child bookmarks are collapsed by default');
  assert.equal(await js('document.querySelector(".pdf-bookmark-toggle").getAttribute("aria-expanded")'), 'false');
  await click('.pdf-bookmark-link');
  await until('document.querySelector(".pdf-page-number input").value==="2"','bookmark jumps to second page');
  await click('.pdf-toolbar button:first-child');
  await click('.pdf-bookmark-toggle');
  await until('document.querySelectorAll(".pdf-bookmark-row").length===2','expanding PDF bookmarks reveals child chapters');
  await click('.pdf-bookmark-row:last-child .pdf-bookmark-link');
  await until('document.querySelector(".pdf-page-number input").value==="1"','nested bookmark returns to first page');
  assert.equal(await js('document.querySelector(".pdf-toolbar").getBoundingClientRect().height<=34'),true,'compact toolbar');
  assert.equal(await js('document.querySelectorAll(".pdf-scroll-page canvas").length'),2,'adjacent pages coexist in the scroll');
  await js('document.querySelector(".pdf-viewport").scrollTop=document.querySelector(".pdf-viewport").scrollHeight');
  await until('document.querySelector(".pdf-page-number input").value==="2"','scroll continuously reaches second page');
  await js('document.querySelector(".pdf-viewport").scrollTop=0');
  await until('document.querySelector(".pdf-page-number input").value==="1"','scroll continuously returns to first page');
  assert.equal(await js('(()=>{const e=new WheelEvent("wheel",{deltaY:120,bubbles:true,cancelable:true});document.querySelector(".pdf-viewport").dispatchEvent(e);return e.defaultPrevented})()'),false,'reader does not intercept native scrolling');
  await enterPdfPage(click, send, 2);
  await until('document.querySelector(".pdf-page-number input").value==="2"', 'PDF next page');
  await click('.pdf-toolbar button:last-child');
  await sleep(200);
  await js('window.savedCanvas=document.querySelector(".pdf-preview canvas");window.savedPdfWidth=savedCanvas.width;document.querySelector(".pdf-viewport").scrollTop+=40;window.savedPdfScroll=document.querySelector(".pdf-viewport").scrollTop');
  await closeSidebar();
  await until('!document.querySelector(".island-sidebar").checkVisibility()', 'PDF sidebar closes');
  await click('.chat-workspace [data-sidebar-toggle]');
  await until('document.querySelector(".island-sidebar").checkVisibility()', 'PDF sidebar reopens');
  await js('Promise.all(document.querySelector(".island-sidebar").getAnimations().map(animation => animation.finished))');
  assert.equal(await js('document.querySelector(".pdf-preview canvas")===savedCanvas'), true, 'PDF canvas survives closing');
  assert.equal(await js('document.querySelector(".pdf-page-number input").value==="2"'), true, 'PDF page survives closing');
  assert.equal(await js('savedCanvas.width===savedPdfWidth'), true, 'PDF zoom survives closing');
  assert.equal(await js('document.querySelector(".pdf-viewport").scrollTop'),await js('savedPdfScroll'),'PDF scroll position survives closing');
  await back();
  await click(`[data-blob-id="${blobs.text}"]`);
  await until('document.querySelector(".source-code code")?.textContent.includes("Library text")', 'text preview');
  assert.ok(await js('document.querySelector(".source-code code").textContent.includes("<script>")'),'text preview shows markup literally');
  assert.equal(await js('window.unexpected'), undefined);
  await back();
  await click(`[data-blob-id="${blobs.audio}"]`);
  await until('document.querySelector(".audio-preview audio")?.readyState>=1', 'audio metadata');
  await until('!!document.querySelector(".audio-preview .video-controls button")', 'audio player controls');
  const playbackSource = await js('document.querySelector(".audio-preview audio").src');
  await back();
  await click(`[data-blob-id="${blobs.audio}"]`);
  await until('document.querySelector(".audio-preview audio")?.readyState>=1','audio reopened');
  assert.equal(await js('document.querySelector(".audio-preview audio").src'),playbackSource,'playback URLs stay stable for browser range cache');
  assert.equal(await js('document.querySelector(".audio-preview audio").preload'),'metadata','audio only preloads metadata');
  await back();
  await click(`[data-blob-id="${blobs.video}"]`);
  await until('document.querySelector(".blob-preview video")?.videoWidth>0', 'video metadata');
  await back();
  await closeSidebar();
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await send('Emulation.setTouchEmulationEnabled', { enabled: true });
  await sleep(200);
  await click('.chat-workspace [data-sidebar-toggle]');
  await until('!!document.querySelector(".island-overlay")', 'mobile island');
  assert.equal(await js('document.querySelectorAll(".island-resize-handle").length'),0,'mobile full-screen sidebar has no resize handle');
  assert.equal(await js('document.querySelectorAll("[data-background-tasks]").length'),0,'mobile tasks stays in menu');
  await until('document.querySelectorAll(".library-item").length===6', 'mobile catalog loads');
  await sleep(220);
  for (const label of ['^(视频|Video)$','^(全部|All)$']) {
    await filterLibrary(label);
    assert.equal(await js('document.querySelector("#session-sidebar").checkVisibility()'),true,'category selection keeps sidebar open');
  }

  await click(`[data-blob-id="${blobs.pdf}"]`);
  await until('document.querySelector(".pdf-preview canvas")?.checkVisibility() && !document.querySelector(".pdf-preview [aria-busy=true]")', 'mobile PDF');
  await enterPdfPage(click, send, 2);
  await closeSidebar();
  await until('!document.querySelector(".island-sidebar").checkVisibility()', 'mobile preview closes');
  await sleep(250);
  await click('.chat-workspace [data-sidebar-toggle]');
  await until('document.querySelector(".island-sidebar").checkVisibility()', 'mobile preview reopens');
  await js('Promise.all(document.querySelector(".island-sidebar").getAnimations().map(animation => animation.finished))');
  assert.equal(await js('document.querySelector(".pdf-page-number input").value==="2"'), true, 'mobile PDF page preserved');

  await writeScreenshot(send, 'library-mobile.png');
  await js('history.back()');
  await until('!document.querySelector(".island-sidebar")?.checkVisibility()', 'Back dismisses preview');
  assert.equal(await js('location.hash'), '#/s/' + session);
});
