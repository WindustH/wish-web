import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { browserFixture } from './browserFixture.mjs';
import { writeScreenshot } from '../artifacts.mjs';

const directory = await mkdtemp(join(tmpdir(), 'wish-video-reference-'));
try {
  const sample = join(directory, 'sample.webm');
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=blue:s=160x90:d=6', '-c:v', 'libvpx', '-an', sample]);
  const src = 'data:video/webm;base64,' + (await readFile(sample)).toString('base64');
  const html = `<!doctype html><html data-theme="dark"><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><div id="app"></div><style>.wish-video{height:440px}#player{width:560px;margin:20px}</style><script type="module">
import {createApp,h,ref,provide,nextTick} from 'vue';
import {TooltipProvider} from 'reka-ui';
import {registerBrowserPlatform} from '/src/platform/browser/index.ts';
import {replyContextKey} from '/src/domain/references/context.ts';
import {chat} from '/src/core/state/chatSlice.ts';
import VideoPlayer from '/src/domain/media/VideoPlayer.vue';
import Composer from '/src/domain/chat/Composer.vue';
import '/src/styles/tokens.css';import '/src/styles/base.css';import '/src/styles/components.css';
registerBrowserPlatform({namespace:'video-reference-test',version:1});chat.sessionId.value='s';
chat.submitDraft=async(owner,text,attachments,draft,references)=>{window.sent={text,attachments,references};return true};
window.references=[];const composer=ref(),focus=ref();window.nextTick=nextTick;
createApp({setup(){provide(replyContextKey,{session:ref('s'),revision:ref(0),
add:async(reference,image)=>{window.references.push({reference,size:image?.size});await composer.value.reference(reference,image)},
locate:reference=>focus.value={...reference},links:async()=>[],preview:async()=>'',jump:()=>{}});
return()=>h(TooltipProvider,{},()=>h('main',{},[
h('div',{id:'player'},[h(VideoPlayer,{src:${JSON.stringify(src)},label:'clip.webm',reference:{session:'s',blob:'c'.repeat(64)},focus:focus.value,onReady:el=>window.video=el})]),
h('div',{style:'position:fixed;bottom:10px;left:20px;width:min(650px,calc(100vw - 40px))'},[h(Composer,{ref:composer,owner:'s',mobile:false})])]));}}).mount('#app');window.fixture=true;
</script></body></html>`;
  await browserFixture(html, async ({ js, until, click, send }) => {
    await until('window.video?.readyState>=2&&!document.querySelector(".video-quote").disabled', 'loaded frame can be quoted');
    assert.equal(await js('!!document.querySelector("select.video-speed")'), false);
    await click('.video-speed');
    await until('document.querySelector("[role=menuitem]")', 'themed rate menu opens');
    await writeScreenshot(send,'/tmp/wish-video-speed-menu.png');
    await js(`[...document.querySelectorAll('[role=menuitem]')].find(el=>el.textContent.trim()==='1.5×').click()`);
    await until('window.video.playbackRate===1.5', 'rate changes');
    await js('window.video.currentTime=2.375');
    await until('!window.video.seeking&&!document.querySelector(".video-quote").disabled', 'target frame ready');

    async function picture() {
      return js(`(()=>{const v=window.video,b=v.getBoundingClientRect(),s=Math.min(b.width/v.videoWidth,b.height/v.videoHeight),w=v.videoWidth*s,h=v.videoHeight*s;return {x:b.x+(b.width-w)/2,y:b.y+(b.height-h)/2,w,h}})()`);
    }
    async function mouseRegion() {
      const b = await picture();
      await send('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',clickCount:1,x:b.x+b.w*.25,y:b.y+b.h*.25});
      await send('Input.dispatchMouseEvent',{type:'mouseMoved',button:'left',buttons:1,x:b.x+b.w*.75,y:b.y+b.h*.75});
      await until('!!document.querySelector(".region-selection-mask")', 'video region mask');
      await send('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',clickCount:1,x:b.x+b.w*.75,y:b.y+b.h*.75});
    }
    await click('.video-quote');
    await until('document.querySelector(".video-quote").getAttribute("aria-pressed")==="true"', 'one-shot quote armed');
    assert.equal(await js('window.video.paused'), true);
    // Clicking black bars cannot invent a picture coordinate or start playback.
    const bar=await js('(()=>{const b=window.video.getBoundingClientRect();return {x:b.x+2,y:b.y+2}})()');
    await send('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',clickCount:1,...bar});
    await send('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',clickCount:1,...bar});
    assert.equal(await js('window.references.length'),0);
    await mouseRegion();
    await until('document.querySelectorAll(".reply-reference-token").length===1&&!document.querySelector(".video-quoting")', 'release adds chip and leaves quote mode');
    assert.equal(await js('!!document.querySelector(".region-reply-menu")'),false,'no second confirmation');
    const quoted=await js('window.references[0]');
    assert.ok(quoted.size>0,'cropped frame attached');
    assert.equal(quoted.reference.time,2.375);
    assert.equal(quoted.reference.region.sourceWidth,160);assert.equal(quoted.reference.region.sourceHeight,90);
    for (const [key,value] of Object.entries({x:40,y:22.5,width:80,height:45})) assert.ok(Math.abs(quoted.reference.region[key]-value)<.2,`${key} excludes letterboxing`);
    assert.equal(await js('window.video.paused'),true,'selection release does not trigger playback');
    await js('window.video.currentTime=4');
    await until('!window.video.seeking','seek away');
    await click('.reply-reference-token');
    await until('Math.abs(window.video.currentTime-2.375)<.001&&!window.video.seeking&&!!document.querySelector(".region-selection-mask")','reference chip restores time and region');

    await click('.video-quote');
    await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
    await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
    await until('!document.querySelector(".video-quoting")','escape cancels even with trigger focus');
    assert.equal(await js('window.references.length'),1);
    await click('.video-buttons > button:last-child');
    await until('!!document.fullscreenElement','fullscreen');
    await click('.video-speed');
    await until('!!document.fullscreenElement.querySelector("[role=menu]")','rate menu stays inside fullscreen');
    assert.equal(await js('!!document.fullscreenElement.querySelector(".menu-backdrop")'),true);
    await writeScreenshot(send,'/tmp/wish-video-speed-fullscreen.png');
    await js(`[...document.querySelectorAll('[role=menuitem]')].find(el=>el.textContent.trim()==='1×').click()`);
    await until('window.video.playbackRate===1','fullscreen rate selection');
    await click('.video-quote');
    await mouseRegion();
    await until('window.references.length===2&&!document.fullscreenElement','fullscreen quote returns to composer');

    // Touch is immediate after explicit arming; it needs no long press and never scrolls the sheet.
    await js('document.querySelector("#player").style.width="280px"');
    await send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:5});
    await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
    await until('document.querySelector(".video-buttons").scrollWidth<=document.querySelector(".video-buttons").clientWidth','controls fit 280px');
    await click('.video-quote');
    const b=await picture();
    await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{id:1,x:b.x+b.w*.75,y:b.y+b.h*.75}]});
    await send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{id:1,x:b.x+b.w*.25,y:b.y+b.h*.25}]});
    await send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    await until('window.references.length===3&&!document.querySelector(".video-quoting")','reverse touch drag quotes once');
    assert.equal(await js('window.video.paused'),true);
    const touch=await js('window.references[2].reference.region');
    assert.ok(Math.abs(touch.x-40)<1&&Math.abs(touch.width-80)<1,JSON.stringify(touch));
    for (const theme of ['dark','light']) {
      await js(`document.documentElement.dataset.theme=${JSON.stringify(theme)}`);
      await writeScreenshot(send,`/tmp/wish-video-reference-${theme}.png`);
    }
    await js(`document.querySelector('[contenteditable]').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}))`);
    await until('!!window.sent','composer sends references');
    const sent=await js('JSON.parse(JSON.stringify({text:window.sent.text,refs:window.sent.references,images:window.sent.attachments.map(a=>({kind:a.kind,bytes:a.bytes.byteLength}))}))');
    assert.equal(sent.refs.length,3);
    for (const ref of sent.refs) assert.ok(sent.text.includes(`<reply-${ref.id}>`));
    assert.ok(sent.refs.every(ref=>ref.time===2.375&&ref.region?.unit==='px'),JSON.stringify(sent.refs.map(ref=>({time:ref.time,unit:ref.region?.unit}))));
    assert.ok(sent.images.length>=1&&sent.images.every(image=>image.kind==='image'&&image.bytes>0));
    console.log('Video references: themed/fullscreen rate menu, one-shot mouse/touch quotes, letterboxing, frame crop, Escape, chip seek/highlight, narrow controls and composer payload passed');
  });
} finally {
  await rm(directory,{recursive:true,force:true});
}
