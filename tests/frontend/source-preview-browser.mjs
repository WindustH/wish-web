import assert from 'node:assert/strict';
import { browserFixture } from './browserFixture.mjs';
import { writeScreenshot } from '../artifacts.mjs';

const source = 'const title: string = "中文 😀";\r\nfunction hello() {\r\n\treturn title;\r\n}\r\n';
const html = `<!doctype html><html data-theme="dark"><head><title>WishSourcePreview</title><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="app"></div><script type="module">
import {createApp,h,ref,provide} from 'vue';import {TooltipProvider} from 'reka-ui';
import {createRouter,createMemoryHistory} from 'vue-router';
import Source from '/src/domain/media/SourcePreview.vue';
import TouchSelection from '/src/ui/components/TouchSelection.vue';
import {registerBrowserPlatform} from '/src/platform/browser/index.ts';
import {prefs} from '/src/core/state/prefsSlice.ts';
import {pageActivityKey} from '/src/ui/composables/usePageActivity.ts';
import {replyContextKey} from '/src/domain/references/context.ts';
import {sourceRange,sourceSelection} from '/src/ui/sourceSelection.ts';
import '/src/styles/tokens.css';import '/src/styles/base.css';import '/src/styles/components.css';import '/src/styles/codeHighlight.css';
const text=ref(${JSON.stringify(source)}),name=ref('example.ts'),mime=ref('text/plain'),focus=ref();
const active=ref(true),shown=ref(true);
registerBrowserPlatform({namespace:'source-preview-test',version:1});
Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>{window.copied=text}}});
window.references=[];window.images=[];
const Preview={setup(){provide(pageActivityKey,active);provide(replyContextKey,{session:ref('s'),revision:ref(0),add:async(ref,image)=>{window.references.push(ref);window.images.push(image?.size||0);if(ref.source==='webpage')window.pageQuoteImage=image}});return()=>h('main',{style:'height:600px;width:min(600px,calc(100% - 32px));margin:60px 16px;display:flex;'},[shown.value?h(Source,{key:name.value,text:text.value,name:name.value,mime:mime.value,session:'s',blob:'a'.repeat(64),version:'v1',scroll:0,truncated:false,focus:focus.value}):null]);}};
const router=createRouter({history:createMemoryHistory(),routes:[{path:'/:pathMatch(.*)*',component:{render:()=>null}}]});
createApp({render:()=>h(TooltipProvider,{},()=>[h(Preview),h(TouchSelection)])}).use(router).mount('#app');
window.fixture={text,name,mime,focus,active,shown,prefs};
window.select=(start,end)=>{const code=document.querySelector('.source-code code'),range=sourceRange(code,start,end);getSelection().removeAllRanges();getSelection().addRange(range);document.dispatchEvent(new Event('selectionchange'));return sourceSelection(code,text.value,range)};
window.sourcePoint=offset=>{const code=document.querySelector('.source-code code'),range=sourceRange(code,offset,offset+1);const r=[...range.getClientRects()].find(r=>r.width>0);return{x:r.left+0.5,y:r.top+r.height/2}};
window.sourceRange=sourceRange;
</script></body></html>`;
await browserFixture(html,async({js,until,click,send})=>{
  await until('!!document.querySelector(".source-code .hljs-keyword")','TypeScript syntax highlighting');
  assert.equal(await js('document.querySelector(".source-code code").textContent'),source,'highlighting preserves exact CRLF/Unicode offsets');
  assert.deepEqual(await js('[...document.querySelectorAll(".source-line")].map(el=>el.dataset.line)'),['1','2','3','4','5']);
  assert.equal(await js('!!document.querySelector(".source-toolbar .source-quote")'),false,'quoting no longer occupies the fixed toolbar');
  async function drag(from,to) {
    await js('getSelection().removeAllRanges()');
    const a=await js(`sourcePoint(${from})`),b=await js(`sourcePoint(${to})`);
    await send('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',buttons:1,clickCount:1,...a});
    await send('Input.dispatchMouseEvent',{type:'mouseMoved',button:'left',buttons:1,...b});
    assert.equal(await js('!!document.querySelector("[role=menu]")'),false,'no menu interrupts an unfinished selection');
    await send('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',buttons:0,clickCount:1,...b});
    await until('document.querySelectorAll("[role=menuitem]").length===2','selection opens Copy and Quote beside the text');
    const menu=await js('(()=>{const r=document.querySelector("[role=menu]").getBoundingClientRect();return {x:r.x,y:r.y}})()');
    assert.ok(Math.abs(menu.x-b.x)<250 && Math.abs(menu.y-b.y)<130,'menu stays beside the selection endpoint');
  }
  const start=source.indexOf('function'),end=source.indexOf('}\r\n');
  assert.deepEqual(await js(`select(${start},${end})`),{start,end,text:source.slice(start,end),lineStart:2,lineEnd:3});
  const copied=await js(`(()=>{const data=new DataTransfer();document.querySelector('.source-scroll').dispatchEvent(new ClipboardEvent('copy',{bubbles:true,cancelable:true,clipboardData:data}));return data.getData('text/plain')})()`);
  assert.equal(copied,source.slice(start,end),'copy excludes gutter numbers');
  await drag(start,end);
  assert.equal(await js(`(()=>{const data=new DataTransfer();document.activeElement.dispatchEvent(new ClipboardEvent('copy',{bubbles:true,cancelable:true,clipboardData:data}));return data.getData('text/plain')})()`),source.slice(start,end),'keyboard copy from the focused menu keeps original line endings');
  await click('[role=menuitem]:first-child');
  await until(`window.copied===${JSON.stringify(source.slice(start,end))}`,'menu copies the exact CRLF source');
  await until('!document.querySelector("[role=menu]")','copy closes menu');
  await drag(start,end);
  await writeScreenshot(send,'source-selection-desktop.png');
  await click('[role=menuitem]:last-child');
  await until('references.length===1','reference delivered to composer');
  assert.deepEqual(await js('({start:references[0].start,end:references[0].end,text:references[0].text})'),{start,end,text:source.slice(start,end)});
  assert.equal(await js('references[0].fileName'),'example.ts');
  assert.equal(await js('references[0].version'),'v1');
  assert.deepEqual(await js('({lineStart:references[0].lineStart,lineEnd:references[0].lineEnd})'),{lineStart:2,lineEnd:3});
  await until('!document.querySelector("[role=menu]")','quote closes menu');
  await drag(start,end);
  await send('Input.dispatchMouseEvent',{type:'mouseWheel',x:20,y:30,deltaX:0,deltaY:40});
  await until('!document.querySelector("[role=menu]")','scroll dismisses floating menu');
  await drag(start,end);
  await js('fixture.active.value=false');
  await until('!document.querySelector("[role=menu]") && !document.querySelector(".menu-backdrop")','hidden preview leaves no menu or backdrop');
  await js('fixture.active.value=true');
  await js('getSelection().removeAllRanges();fixture.focus.value={...references[0]}');
  await until(`getSelection().rangeCount && getSelection().getRangeAt(0).toString()===${JSON.stringify(source.slice(start,end))}`,'locate exact source reference');
  const load=async(name,text,mime='text/plain',opensPreview=false)=>{await js(`fixture.focus.value=undefined;fixture.name.value=${JSON.stringify(name)};fixture.text.value=${JSON.stringify(text)};fixture.mime.value=${JSON.stringify(mime)}`);await until(opensPreview ? `document.querySelector('iframe.source-html')?.title===${JSON.stringify(name)}` : `document.querySelector('.source-code')?.getAttribute('aria-label')===${JSON.stringify(name)}`, 'expected initial view');};
  const preview=async()=>{await js(`document.querySelector('.source-toolbar input[value=preview]').click()`);};
  await load('notes.md','# Heading\n\n**Bold** `code`');
  assert.equal(await js('!!document.querySelector(".source-markdown")'),false);
  await preview();
  await until('document.querySelector(".source-markdown h1")?.textContent==="Heading"','Markdown rendered preview');
  await js(`window.addEventListener('message',e=>{if(e.data==='sample-rendered' && e.source===document.querySelector('iframe.source-html')?.contentWindow) window.previewOrigin=e.origin})`);
  await load('example.html','<!doctype html><html><body><h1>Preview</h1><script type="module">const r=await fetch("data:text/plain,sample-rendered");parent.postMessage(await r.text(),"*")<\/script></body></html>','text/plain',true);
  await until('window.previewOrigin==="null"','inline module runs in opaque origin with bundled data');
  assert.equal(await js('document.querySelector("iframe.source-html").getAttribute("sandbox")'),'allow-scripts allow-pointer-lock');
  assert.equal(await js('!!document.querySelector("iframe.source-html").contentDocument'),false);
  await js(`document.querySelector('.source-toolbar input[value=source]').click()`);
  await until('document.querySelector(".source-code")?.textContent.includes("sample-rendered")','HTML source toggle');
  await preview();
  await until('document.querySelector(".html-stage")?.getAttribute("aria-busy")==="false"','HTML frame finishes rendering');
  await js(`window.htmlPreviewEvents=[];window.addEventListener('message',e=>{
    if(e.origin==='null' && e.source===document.querySelector('.source-html')?.contentWindow && e.data?.previewTest)
      window.htmlPreviewEvents.push(e.data);
  })`);
  await load('anchors.html',`<!doctype html><title>Anchor Demo</title><style>
    body{margin:0} section{height:900px} #app-7{background:#257ed1;padding:60px 20px;color:white} nav{position:fixed;top:0;left:0;background:white}
    nav a{display:inline-flex;align-items:center;justify-content:center;width:90px;height:40px}
  </style><nav><a href="#app-7">Jump</a><a href="#旧条目">Named</a></nav>
  <section>Start</section>
  <section id="app-7"><h2>Target Section</h2><button id="inspect-btn" type="button">Inspect me</button><input name="secret_token" type="password" value="top-secret" /><progress aria-label="Step" value="2" max="4"></progress></section>
  <section><a name="旧条目">Named destination</a></section>
  <script>
    const report=(previewTest,detail={})=>parent.postMessage({previewTest,...detail},'*');
    addEventListener('load',()=>report('ready'));
    addEventListener('hashchange',()=>report('jump',{hash:decodeURIComponent(location.hash),
      target:document.querySelector(':target')?.id,scroll:scrollY}));
  <\/script>`,'text/html',true);
  await until('htmlPreviewEvents[0]?.previewTest==="ready"','anchor preview loads');
  await js('window.anchorFrame=document.querySelector(".source-html");window.hostUrl=location.href');
  const frameRect=await js(`(()=>{const r=anchorFrame.getBoundingClientRect();return{x:r.x,y:r.y,w:r.width,h:r.height}})()`);
  async function jump(offset) {
    const point={x:frameRect.x+offset,y:frameRect.y+20};
    await send('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',clickCount:1,...point});
    await send('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',clickCount:1,...point});
  }
  await jump(135);
  await until('htmlPreviewEvents.some(e=>e.hash==="#旧条目" && e.scroll>=1700)','legacy named fragment scrolls inside the preview');
  await jump(45);
  await until('htmlPreviewEvents.some(e=>e.hash==="#app-7" && e.target==="app-7" && e.scroll===900)','ID fragment scrolls inside the preview');
  await click('.page-state-quote');
  await until('references.length===2','page state reference delivered');
  assert.equal(await js('references[1].source'),'webpage');
  assert.equal(await js('images[1]'),0,'page state reference is pure text without image capture');
  assert.match(await js('references[1].text'),/Title: Anchor Demo/);
  assert.match(await js('references[1].text'),/URL: #app-7/);
  assert.match(await js('references[1].text'),/Step: 2\/4/);
  assert.match(await js('references[1].text'),/\[redacted\]/);
  assert.doesNotMatch(await js('references[1].text'),/top-secret/);
  await click('.page-element-pick');
  await until('!!document.querySelector(".pick-hint")','element picker activates');
  await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape'});
  await until('!document.querySelector(".pick-hint")','Escape cancels element picker');
  await click('.page-element-pick');
  await until('!!document.querySelector(".pick-hint")','element picker re-activates');
  const pickPoint={x:frameRect.x+60,y:frameRect.y+120};
  await send('Input.dispatchMouseEvent',{type:'mouseMoved',button:'none',buttons:0,...pickPoint});
  await send('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',buttons:1,clickCount:1,...pickPoint});
  await send('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',buttons:0,clickCount:1,...pickPoint});
  await until('references.length===3 && !document.querySelector(".pick-hint")','picking element delivers structured reference');
  assert.equal(await js('references[2].source'),'webpage');
  assert.equal(await js('images[2]'),0,'picked element reference is pure text');
  assert.match(await js('references[2].text'),/Element: /);
  assert.equal(await js('location.href===hostUrl && document.querySelector(".source-html")===anchorFrame && htmlPreviewEvents.filter(e=>e.previewTest==="ready").length===1'),true,'anchors and inspection preserve the original page');
  await js(`window.addEventListener('message',e=>{if(e.origin==='null' && e.source===document.querySelector('.source-html')?.contentWindow && e.data==='pointer-locked') window.previewCapturedPointer=true})`);
  await load('mouse.html','<!doctype html><style>canvas{position:fixed;inset:0;width:100%;height:100%}</style><canvas></canvas><script>const canvas=document.querySelector("canvas");canvas.onclick=()=>canvas.requestPointerLock();document.onpointerlockchange=()=>{if(document.pointerLockElement===canvas){parent.postMessage("pointer-locked","*");document.exitPointerLock()}}<\/script>','text/html',true);
  await until('document.querySelector(".html-stage")?.getAttribute("aria-busy")==="false"','pointer demo ready');
  await click('.source-html');
  await until('window.previewCapturedPointer===true','user click grants pointer lock in the sandbox');
  await load('mime-only','<h1>Preview</h1>','text/html; charset=utf-8',true);
  await load('diagram.svg','<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect width="400" height="300" fill="orange"/><text x="30" y="90">SVG preview</text></svg>','image/svg+xml');
  await preview();
  await until('!!document.querySelector(".image-preview img")?.naturalWidth','SVG image preview');
  const rect=await js(`(()=>{const r=document.querySelector('.image-preview img').getBoundingClientRect();return{x:r.x,y:r.y,w:r.width,h:r.height}})()`);
  await send('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',clickCount:1,x:rect.x+rect.w*.1,y:rect.y+rect.h*.1});
  await send('Input.dispatchMouseEvent',{type:'mouseMoved',button:'left',buttons:1,x:rect.x+rect.w*.6,y:rect.y+rect.h*.6});
  await send('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',clickCount:1,x:rect.x+rect.w*.6,y:rect.y+rect.h*.6});
  await until('!!document.querySelector(".region-reply-menu button")','SVG region quote menu');
  await click('.region-reply-menu button');
  await until('references.length===4','SVG region delivered');
  assert.equal(await js('references[3].region.unit'),'px');
  assert.ok(await js('images[3]')>0,'SVG crop produces an image');
  // A multiline highlighted token keeps its colour, logical line number and source offsets
  // while long unbroken strings and prose soft-wrap to the sidebar width.
  const wrapped='/* '+ '一段需要折行的说明 text '.repeat(12)+'\r\nsecond comment line */\r\nconst value = "'+ 'abcdef'.repeat(60)+'";\r\n';
  await load('wrapped.ts',wrapped);
  await until('document.querySelectorAll(".source-line").length===4','logical source rows');
  assert.equal(await js('document.querySelector(".source-code code").textContent'),wrapped);
  assert.equal(await js('document.querySelectorAll(".source-line .hljs-comment").length'),2,'multiline syntax highlighting survives line wrappers');
  assert.equal(await js('fixture.prefs.sourceWrap.value'),true);
  assert.equal(await js('!!document.querySelector(".source-wrap-toggle")'),false,'wrap preference is controlled by the file menu rather than the toolbar');
  assert.equal(await js('(()=>{const el=document.querySelector(".source-scroll");return el.scrollWidth<=el.clientWidth+1})()'),true,'wrapped text fits sidebar width');
  assert.equal(await js('(()=>{const row=document.querySelector(".source-line");return row.getBoundingClientRect().height>parseFloat(getComputedStyle(row).lineHeight)*2})()'),true,'long logical lines occupy multiple visual lines');
  await js('fixture.prefs.setSourceWrap(false)');
  await until('document.querySelector(".source-scroll").scrollWidth>document.querySelector(".source-scroll").clientWidth+100','nowrap restores horizontal scrolling');
  await js('fixture.prefs.sourceWrap.value=true;fixture.prefs.load()');
  assert.equal(await js('fixture.prefs.sourceWrap.value'),false,'wrap preference is persisted on this device');
  await js('fixture.prefs.setSourceWrap(true)');
  await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await send('Emulation.setTouchEmulationEnabled',{enabled:true});
  await until('matchMedia("(pointer:coarse)").matches','touch device');
  assert.equal(await js('(()=>{const el=document.querySelector(".source-scroll");return el.scrollWidth<=el.clientWidth+1})()'),true,'soft-wrapped code also fits a phone');
  await writeScreenshot(send,'source-wrapped-mobile.png');
  const touchText='Header 😀\r\nAlpha beta gamma delta. '+ 'text '.repeat(80)+'\r\n'+'tail\n'.repeat(60);
  await load('touch.txt',touchText);
  const touch=(type,point)=>send('Input.dispatchTouchEvent',{type,touchPoints:point?[{...point,id:1}]:[]});
  async function tap(selector) {
    await js('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
    const point=await js(`(()=>{const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2}})()`);
    await touch('touchStart',point);await touch('touchEnd');
  }
  async function hold(offset) {
    const point=await js(`sourcePoint(${offset})`);await touch('touchStart',point);
    await until('!!document.querySelector(".ts-bar [data-selection-action=reply]")','touch selection offers quote beside the source');
    await touch('touchEnd');
    assert.equal(await js('!!document.querySelector("[role=menu]")'),false,'no competing long-press menu');
  }
  const gamma=touchText.indexOf('gamma'),deltaEnd=touchText.indexOf('delta')+5;
  await hold(gamma+1);
  const handle=await js(`(()=>{const el=document.querySelector('.ts-handle.end'),h=el.getBoundingClientRect(),b=el.querySelector('.ts-knob').getBoundingClientRect(),r=sourceRange(document.querySelector('.source-code code'),${deltaEnd},${deltaEnd}).getBoundingClientRect();return {from:{x:b.x+b.width/2,y:b.y+b.height/2},to:{x:r.x,y:r.y+r.height/2+b.y+b.height/2-h.y-h.height/2}}})()`);
  await touch('touchStart',handle.from);await touch('touchMove',handle.to);await touch('touchEnd');
  await until('!!document.querySelector(".ts-bar")','toolbar returns after extending selection');
  assert.equal(await js('(()=>{const r=document.querySelector(".ts-bar").getBoundingClientRect();return r.left>=0&&r.right<=innerWidth})()'),true,'mobile menu stays on screen');
  await writeScreenshot(send,'source-selection-mobile.png');
  await tap('[data-selection-action=reply]');
  await until('references.length===5','mobile source quote delivered');
  assert.deepEqual(await js('({start:references[4].start,end:references[4].end,text:references[4].text,lineStart:references[4].lineStart,lineEnd:references[4].lineEnd})'),{start:gamma,end:deltaEnd,text:'gamma delta',lineStart:2,lineEnd:2});
  await until('!document.querySelector(".ts-mark")','quoting clears touch selection');
  await hold(gamma+1);
  await tap('[data-selection-action=copy-selection]');
  await until('window.copied==="gamma"','mobile copy excludes line numbers');
  await js('fixture.prefs.setSourceWrap(false)');
  await hold(gamma+1);
  const movement=await js(`(()=>{const mark=document.querySelector('.ts-mark'),handle=document.querySelector('.ts-handle.end'),range=sourceRange(document.querySelector('.source-code code'),${gamma},${gamma+5}),rects=()=>[range.getBoundingClientRect(),mark.getBoundingClientRect(),handle.getBoundingClientRect()];const before=rects();document.querySelector('.source-scroll').scrollLeft=20;document.querySelector('.source-scroll').scrollTop=15;return rects().map((r,i)=>[r.x-before[i].x,r.y-before[i].y])})()`);
  assert.deepEqual(movement,[[-20,-15],[-20,-15],[-20,-15]],'text, marks and handles scroll together in both axes');
  assert.equal(await js('document.querySelector(".source-code code").textContent'),touchText,'touch marks never enter the source offset mapping');
  await js('fixture.shown.value=false');
  await until('!document.querySelector(".ts-bar") && !document.querySelector(".ts-mark")','closing preview clears floating touch UI');
  console.log('Source preview: desktop/touch selection, exact copy/quote/locate, wrapping, HTML anchors, live HTML quoting and SVG crop passed');
});
