import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { browserFixture } from '../frontend/browserFixture.mjs';
import { appSource, webSource } from '../source.mjs';

// The launcher runs on its own origin; only the inspected document shares it.
const frame = await readFile(appSource('assets/website/frame.html'), 'utf8');
const client = await readFile(webSource('src/domain/media/previewInspect.js'), 'utf8');
const bootstrap = frame.replace('SITE_PATH', '"/site.html?view=1#test"').replace('CLIENT_SCRIPT', () => client);
const html = `<!doctype html><style>body{margin:0}iframe{width:600px;height:400px;border:0}</style>
<iframe sandbox="allow-same-origin allow-scripts allow-forms allow-pointer-lock"></iframe><script type="module">
import {requestPageState, startElementPick} from '/src/domain/media/pageInspect.ts';
const frame = document.querySelector('iframe');
const origin = location.origin.replace('127.0.0.1','ws-test.localhost');
window.fixture = {
  state:()=>requestPageState(frame,false),
  pick:()=>{window.cancel=startElementPick(frame,false,{onPicked:r=>window.picked=r,onCancel:()=>window.canceled=true})},
  theme:()=>frame.contentWindow.postMessage({type:'wish-pick-theme',theme:{accent:'rgb(11, 22, 33)'}}, origin),
};
addEventListener('message',e=>{if(e.origin===origin && e.source===frame.contentWindow && e.data.type==='wish-website-loaded') window.loaded=true;
if(e.origin===origin && e.data.themeColor) window.themeColor=e.data.themeColor;});
frame.src=origin+'/.wish-open/test';
</script>`;
const site = `<!doctype html><title>Hosted test</title><style>h1{margin:0;height:100px}</style>
<h1 id="target">Hosted selection</h1><input type="password" value="not-for-quoting">
<script>new MutationObserver(()=>{const el=document.querySelector('[data-wish-picker]');
if(el)top.postMessage({themeColor:el.style.borderColor},'*')}).observe(document.documentElement,{attributes:true,childList:true,subtree:true});</script>`;
await browserFixture(html,async({js,until,send})=>{
  await until('window.loaded','isolated page loaded');
  const snapshot=await js('fixture.state()');
  assert.equal(snapshot.url,'/site.html?view=1#test');
  assert.equal(snapshot.title,'Hosted test');
  assert.equal(snapshot.controls[0].value,'[redacted]');
  await js('fixture.pick();fixture.theme()');await js('new Promise(r=>setTimeout(r,90))');
  await until('window.themeColor==="rgb(11, 22, 33)"','picker theme update');
  await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:60,y:40});
  for(const type of ['mousePressed','mouseReleased'])await send('Input.dispatchMouseEvent',{type,x:60,y:40,button:'left',clickCount:1});
  await until('window.picked?.element.selector==="#target"','pick from hosted page');
  await js('fixture.pick();fixture.theme()');await js('new Promise(r=>setTimeout(r,90))');
  await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
  await until('window.canceled','Escape releases hosted picker');
},{middleware(req,res,next){
  if(!req.headers.host.startsWith('ws-test.localhost:'))return next();
  res.setHeader('content-type','text/html');res.end(req.url.startsWith('/.wish-open/')?bootstrap:site);
}});
