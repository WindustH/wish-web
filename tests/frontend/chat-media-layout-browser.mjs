import assert from 'node:assert/strict';
import { browserFixture } from './browserFixture.mjs';

const html = `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">
<div id="app"></div><script type="module">
import {createApp,h,ref} from 'vue';
import Markdown from '/src/ui/components/Markdown.vue';
import BlobImage from '/src/domain/media/BlobImage.vue';
import ImagePreview from '/src/domain/media/ImagePreview.vue';
import ImageFrame from '/src/ui/components/ImageFrame.vue';
import {useRailSwipe} from '/src/features/sessions/useRailSwipe.ts';
import '/src/styles/tokens.css';import '/src/styles/base.css';import '/src/styles/components.css';import '/src/styles/features.css';
createApp({setup(){
  const wrap=ref(null),scroll=ref(null),content=ref(null);
  const rail=useRailSwipe({wrap,scroll,content,enabled:ref(true)});
  const source='| Engine | Verified | Notes |\\n|---|---|---|\\n| WebKit | '+ 'WebView '.repeat(100) +' | Gecko |';
  const fail=ref(false),detail=ref(false);window.fixture={rail,fail,detail};
  return ()=>h('div',{ref:wrap,class:'chatlog-wrap rail-drawer'},h('div',{ref:scroll,class:'chatlog',style:'height:600px;display:block;overflow-y:auto'},
    h('div',{ref:content},[h(Markdown,{text:source}),h(BlobImage,{id:'photo',dimensions:[96,180],src:fail.value?'/failed-photo.svg':'/held-photo.svg',alt:'Portrait'}),h(Markdown,{text:'![Legacy]('+location.origin+'/held-legacy.svg)'}),h('div',{id:'after',style:'height:640px'}),detail.value?h(ImagePreview,{src:'/held-detail.svg',alt:'Full size'}):null,detail.value?h(ImageFrame,{id:'local-fallback',source:'fixture',url:'/held-remote.svg',placeholder:'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22/%3E',alt:'Still visible'}):null])));
}}).mount('#app');
</script>`;

const pending=[];
await browserFixture(html, async ({js,send,until})=>{
  await send('Emulation.setDeviceMetricsOverride',{width:390,height:800,deviceScaleFactor:1,mobile:true});
  await send('Emulation.setTouchEmulationEnabled',{enabled:true});
  await until('document.querySelectorAll(".image-frame img").length===2','both preview requests mounted');
  const layout=()=>js(`['#photo','.markdown-image','#after'].map(selector=>{const r=document.querySelector(selector).getBoundingClientRect();return [r.y,r.width,r.height]})`);
  const motion = () => js(`[...document.querySelectorAll('.image-frame')].map(el=>getComputedStyle(el,'::before').animationName)`);
  await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'no-preference'}]});
  assert.deepEqual(await motion(),['image-frame-breathe','spin']);
  // Read the pseudo-element's actual layout rectangle, not the surrounding reserved slot.
  await send('DOM.enable');
  const root=(await send('DOM.getDocument')).root.nodeId;
  async function paintBox(selector) {
    const {nodeId}=await send('DOM.querySelector',{nodeId:root,selector});
    const {node}=await send('DOM.describeNode',{nodeId,depth:1,pierce:true});
    const pseudo=node.pseudoElements.find(p=>p.pseudoType==='before');
    const {model}=await send('DOM.getBoxModel',{backendNodeId:pseudo.backendNodeId});
    return [model.border[0],model.border[1],model.border[2]-model.border[0],model.border[5]-model.border[1]];
  }
  const unknown=await paintBox('.markdown-image');
  assert.ok(Math.hypot(unknown[2],unknown[3])<=30,'unknown-size Markdown uses a small centered spinner');
  // The host may reserve a different shape than the image; paint only the centered, contained region.
  await js(`document.querySelector('#photo').style.cssText+=';width:200px;height:120px'`);
  function withinPixel(a,b){assert.ok(a.every((v,i)=>Math.abs(v-b[i])<1),JSON.stringify({actual:a,expected:b}));}
  const shell=await js(`(()=>{const r=document.querySelector('#photo').getBoundingClientRect();return [r.left,r.top]})()`);
  withinPixel(await paintBox('#photo'),[shell[0]+68,shell[1],64,120]);
  await js(`document.querySelector('#photo').style.removeProperty('width');document.querySelector('#photo').style.removeProperty('height')`);
  const pendingPortrait=await paintBox('#photo');
  await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
  assert.deepEqual(await motion(),['none','none'],'reduced motion keeps the same static frame');
  await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'no-preference'}]});
  const before=await layout();
  assert.deepEqual(before[0].slice(1),[96,180]);
  assert.ok(await js('[...document.querySelectorAll(".image-frame img")].every(el=>getComputedStyle(el).opacity==="0")'));
  const cell=await js('document.querySelector("td").getBoundingClientRect().y+10');
  const touch=(type,points)=>send('Input.dispatchTouchEvent',{type,touchPoints:points});
  await touch('touchStart',[{x:310,y:cell}]);
  for(const x of [280,250,220,190,160,130,100,70]) await touch('touchMove',[{x,y:cell}]);
  await touch('touchEnd',[]);
  await until('document.querySelector("[data-hscroll]").scrollLeft>100','native horizontal scrolling');
  assert.equal(await js('fixture.rail.open.value'),false);
  assert.equal(await js('document.querySelector(".chatlog").scrollTop'),0);
  assert.equal(await js('getComputedStyle(document.querySelector("td")).whiteSpace'),'nowrap');
  for(const res of pending) {
    res.setHeader('Content-Type','image/svg+xml');
    res.end('<svg xmlns="http://www.w3.org/2000/svg" width="96" height="180"><rect width="96" height="180" fill="red"/></svg>');
  }
  await until('document.querySelectorAll(".image-ready").length===2','both images painted');
  const paintedPortrait=await js(`(()=>{const img=document.querySelector('#photo img'), r=img.getBoundingClientRect(),scale=Math.min(r.width/img.naturalWidth,r.height/img.naturalHeight);const w=scale*img.naturalWidth,h=scale*img.naturalHeight;return [r.x+(r.width-w)/2,r.y+(r.height-h)/2,w,h]})()`);
  withinPixel(paintedPortrait,pendingPortrait);
  assert.deepEqual(await layout(),before,'decoding cannot move downstream content');
  assert.deepEqual(await motion(),['none','none'],'decoded photos never pulse');
  await js('fixture.fail.value=true');
  await until('!!document.querySelector("#photo .image-failed")','unavailable image settles');
  assert.deepEqual(await motion(),['none','none'],'failure never masquerades as loading');
  assert.deepEqual(await layout(),before);
  pending.length=0;
  await js('fixture.detail.value=true');
  await until('!!document.querySelector(".image-viewport .image-loading-indicator")','full-size image without dimensions shows a spinner');
  assert.equal(await js('getComputedStyle(document.querySelector(".image-loading-indicator .icon")).animationName'),'spin');
  assert.equal(await js('getComputedStyle(document.querySelector("#local-fallback"),"::before").animationName'),'none','existing local image is not pulsed');
  for(let i=0;pending.length<2&&i<50;i++) await new Promise(r=>setTimeout(r,20));
  assert.equal(pending.length,2);
  for(const res of pending){res.setHeader('Content-Type','image/svg+xml');res.end('<svg xmlns="http://www.w3.org/2000/svg" width="60" height="40"/>');}
  await until('!document.querySelector(".image-loading-indicator,.image-loading-tile") && !!document.querySelector("#local-fallback.image-ready")','ready detail and remote image have no animated placeholders');
  console.log('390px touch viewport: native table scroll, stable rail, portrait and unknown-size image slots passed.');
},{middleware(req,res,next){if(req.url.startsWith('/held-')) pending.push(res);else if(req.url.startsWith('/failed-photo')) {res.statusCode=404;res.end();}else next();}});
