import assert from 'node:assert/strict';
import { writeScreenshot } from '../artifacts.mjs';
import { browserFixture } from './browserFixture.mjs';

const html = `<!doctype html><html data-theme="dark"><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="app"></div><script type="module">
import {createApp,h,ref,provide} from 'vue';
import {createRouter,createMemoryHistory} from 'vue-router';
import {TooltipProvider} from 'reka-ui';
import {registerBrowserPlatform} from '/src/platform/browser/index.ts';
import {replyContextKey} from '/src/domain/references/context.ts';
import {chat} from '/src/core/state/chatSlice.ts';
import Composer from '/src/domain/chat/Composer.vue';
import MessageContext from '/src/domain/chat/entries/MessageContext.vue';
import UserBubble from '/src/domain/chat/entries/UserBubble.vue';
import ReplyText from '/src/domain/chat/ReplyText.vue';
import Markdown from '/src/ui/components/Markdown.vue';
import TouchSelection from '/src/ui/components/TouchSelection.vue';
import '/src/styles/tokens.css';import '/src/styles/base.css';import '/src/styles/components.css';import '/src/styles/features.css';
registerBrowserPlatform({namespace:'touch-reply-test',version:1});chat.sessionId.value='s';
chat.submitDraft=async(owner,text,attachments,draft,references)=>{window.sent={text,attachments,references};return true};
Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>{window.copied=text}}});
window.references=[];
const source='First **same** then second **same**.',plain='Alpha beta gamma delta.';
const composer=ref(null),shown=ref(true);
const Chat={setup(){provide(replyContextKey,{session:ref('s'),revision:ref(0),
  sideQuestion:text=>window.quote=text,bookmark:async selection=>{window.bookmark=selection;window.bookmarks?.push(selection)},
  add:async reference=>{window.references.push(...[reference].flat());await composer.value.reference(reference)},
  locate:()=>{},jump:()=>{},links:async()=>[],preview:async()=>''});
 return()=>h('main',[
  h('div',{id:'scroll','data-selection-viewport':'','data-selection-group':'',style:'height:440px;overflow:auto;position:relative;padding:0 20px;font:17px/1.5 sans-serif'},[
    h('div',{style:'height:80px'}),
    shown.value?h('div',{id:'message',class:'entry assistant'},[h(MessageContext,{text:source,kind:'assistant'},()=>h('div',{class:'body'},[
      h(ReplyText,{seq:42,block:0,text:source},()=>h(Markdown,{text:source,'data-selectable-text':''}))]))]):null,
    h('div',{id:'user',style:'margin-top:60px'},[h(UserBubble,{block:{type:'text',text:plain},seq:43,blockIndex:0})]),
    h('p',{id:'fallback','data-selectable-text':'',style:'margin-top:60px'},'Fallback without a message reference.'),
    h('div',{style:'height:700px'})]),
  h('div',{style:'position:fixed;bottom:10px;left:10px;right:10px'},[h(Composer,{ref:composer,owner:'s',mobile:true})])]);}};
const router=createRouter({history:createMemoryHistory(),routes:[{path:'/:pathMatch(.*)*',component:{render:()=>null}}]});
// TouchSelection is outside the reply provider, exactly as it is in App.vue.
createApp({render:()=>h(TooltipProvider,{},()=>[h(Chat),h(TouchSelection)])}).use(router).mount('#app');
window.fixture={shown};
</script></body></html>`;

await browserFixture(html, async ({ js, until, send }) => {
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await send('Emulation.setTouchEmulationEnabled', { enabled: true });
  await until('matchMedia("(pointer:coarse)").matches', 'touch device');
  const touch = (type, point) => send('Input.dispatchTouchEvent', { type, touchPoints: point ? [{ ...point, id: 1 }] : [] });
  async function tap(selector) {
    await js('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
    const point = await js(`(()=>{const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`);
    await touch('touchStart', point);await touch('touchEnd');
  }
  async function hold(selector, offset = 1) {
    const point = await js(`(()=>{const el=document.querySelector(${JSON.stringify(selector)}),r=document.createRange();const node=document.createTreeWalker(el,NodeFilter.SHOW_TEXT).nextNode();r.setStart(node,${offset});r.setEnd(node,${offset + 1});const b=r.getBoundingClientRect();return {x:b.x+b.width/2,y:b.y+b.height/2}})()`);
    await touch('touchStart', point);
    await until('!!document.querySelector(".ts-bar")', 'hold selects text');
    await touch('touchEnd');
  }
  await tap('.composer-menu');
  await until('document.querySelectorAll(".menu-pop .menu-item").length===5', 'composer actions open');
  assert.ok(await js(`Array.from(document.querySelectorAll('.menu-pop .menu-item')).every(item=>{
    const r=item.getBoundingClientRect();return r.left>=0 && r.right<=innerWidth && r.top>=0 && r.bottom<=innerHeight && r.height>=36;
  })`),'all capture actions fit the phone and have touch-sized targets');
  await writeScreenshot(send, 'composer-strip.png');
  await tap('.menu-backdrop');
  await until('!document.querySelector(".menu-pop")', 'dismiss actions');
  await hold('#message strong:last-of-type');
  await until('!!document.querySelector("[data-selection-action=reply]")', 'mobile selection offers Reply');
  assert.equal(await js('document.querySelectorAll("[role=menu]").length'), 0, 'no competing context menu');
  // The Vite fixture doesn't convert px to rem. Exercise the resulting larger mobile font directly.
  for(const [width,font] of [[392,18.6],[320,21],[390,14]]) {
    await send('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:true});
    await js(`document.querySelectorAll('.ts-action').forEach(button=>button.style.fontSize='${font}px')`);
    await until(`(()=>{const bar=document.querySelector('.ts-bar'), rect=bar.getBoundingClientRect();
      const items=[...bar.querySelectorAll('button')];
      return items.length===4 && rect.left>=7 && rect.right<=innerWidth-7 && rect.top>=0 && rect.bottom<=440 &&
        items.every(item=>{const r=item.getBoundingClientRect(),label=item.querySelector('span').getBoundingClientRect();
          return r.left>=rect.left && r.right<=rect.right && r.bottom<=rect.bottom && r.top>=rect.top &&
            label.left>=r.left && label.right<=r.right && item.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));});
    })()`, 'all four selection controls fit and are tappable at '+width);
    await writeScreenshot(send, 'touch-actions-'+width+'.png');
  }
  // Measure before and after scrolling in ONE task: no JS/rAF reposition can hide a
  // viewport-fixed overlay lagging behind its text, even on a fast test machine.
  const scroll = await js(`(()=>{const text=document.querySelector('#message strong:last-of-type'),mark=document.querySelector('.ts-mark'),handle=document.querySelector('.ts-handle.end');
    const before=[text,mark,handle].map(el=>el.getBoundingClientRect().y);document.querySelector('#scroll').scrollTop+=40;
    return [text,mark,handle].map((el,i)=>el.getBoundingClientRect().y-before[i])})()`);
  assert.deepEqual(scroll, [-40,-40,-40], 'selection and handles scroll synchronously with the message');
  await js('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
  await tap('[data-selection-action=reply]');
  await until('document.querySelectorAll(".reply-reference-token").length===1', 'touch reply enters composer');
  const first = await js('references[0]');
  assert.equal(first.seq,42);assert.equal(first.block,0);assert.equal(first.start,27);assert.equal(first.text,'**same**');
  assert.equal(await js('!!document.querySelector(".ts-mark")'),false,'quote clears the selection');

  await hold('#user [data-reply-plain]',12);
  const drag = await js(`(()=>{const handle=document.querySelector('.ts-handle.end'),knob=handle.querySelector('.ts-knob'),b=knob.getBoundingClientRect(),h=handle.getBoundingClientRect(),r=document.createRange();
    r.setStart(document.querySelector('#user [data-reply-plain]').firstChild,22);const to=r.getBoundingClientRect();
    return {from:{x:b.x+b.width/2,y:b.y+b.height/2},to:{x:to.x,y:to.y+to.height/2+b.y+b.height/2-h.y-h.height/2}}})()`);
  await touch('touchStart',drag.from);await touch('touchMove',drag.to);await touch('touchEnd');
  await until('!!document.querySelector("[data-selection-action=reply]")','reply returns after handle drag');
  await js('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
  assert.equal(await js(`(()=>{const bar=document.querySelector('.ts-bar').getBoundingClientRect();return bar.left>=0&&bar.right<=innerWidth&&[...document.querySelectorAll('.ts-action span')].every(el=>el.getBoundingClientRect().height<30)})()`),true,'toolbar labels stay on one line near the viewport edge');
  await writeScreenshot(send, 'touch-selection.png');
  await tap('[data-selection-action=reply]');
  await until('references.length===2','dragged selection quoted');
  const second = await js('references[1]');
  assert.equal(second.seq,43);assert.equal(second.start,11);assert.equal(second.end,22);assert.equal(second.text,'gamma delta');
  await tap('.send-btn');
  await until('!!window.sent','send quoted message');
  const sent = await js('JSON.parse(JSON.stringify(window.sent))');
  assert.equal(sent.references.length,2);
  assert.ok(sent.text.includes(`<reply-${sent.references[0].id}>`));
  assert.ok(sent.text.includes(`<reply-${sent.references[1].id}>`));
  assert.equal(sent.references[0].text,'**same**');
  assert.equal(sent.references[1].text,'gamma delta');

  await hold('#message strong:last-of-type');
  await tap('[data-selection-action=copy-selection]');
  await until('window.copied==="**same**"','copy keeps source Markdown');
  await hold('#message strong:last-of-type');
  await tap('[data-selection-action=side-question]');
  await until('window.quote==="**same**"','side chat receives selection');
  await hold('#message strong:last-of-type');
  await tap('[data-selection-action=bookmark-selection]');
  await until('window.bookmark?.seq===42','rightmost action bookmarks the selection');
  await hold('#message strong:last-of-type');
  const across = await js(`(()=>{const handle=document.querySelector('.ts-handle.end'),knob=handle.querySelector('.ts-knob'),b=knob.getBoundingClientRect(),h=handle.getBoundingClientRect(),r=document.createRange();
    r.setStart(document.querySelector('#user [data-reply-plain]').firstChild,10);const to=r.getBoundingClientRect();
    return {from:{x:b.x+b.width/2,y:b.y+b.height/2},to:{x:to.x,y:to.y+to.height/2+b.y+b.height/2-h.y-h.height/2}}})()`);
  await touch('touchStart',across.from);await touch('touchMove',across.to);await touch('touchEnd');
  await until('document.querySelectorAll("[data-selection-action]").length===4','mixed touch selection offers all actions');
  await tap('[data-selection-action=reply]');
  await until('document.querySelectorAll(".reply-reference-token").length===2','quote across messages');
  assert.deepEqual(await js('references.slice(-2).map(r=>[r.seq,r.start,r.text])'),[[42,27,'**same**.'],[43,0,'Alpha beta']]);
  await hold('#fallback');
  assert.equal(await js('!!document.querySelector("[data-selection-action=reply]")'),false,'unreferenced text does not inherit a stale reply action');
  await tap('[data-selection-action=copy]');
  await until('window.copied==="Fallback"','generic selection still copies');
  // Drag in both directions across a Markdown block and a plain user bubble.
  await send('Emulation.setTouchEmulationEnabled', {enabled:false});
  await send('Emulation.setDeviceMetricsOverride',{width:1100,height:800,deviceScaleFactor:1,mobile:false});
  await js(`document.querySelector('#scroll').scrollTop=0;window.bookmarks=[]`);
  async function cross(action,reverse=false){
    const [a,b]=await js(`(()=>{
      function point(node,i){const r=document.createRange();r.setStart(node,i);r.collapse(true);const rect=r.getBoundingClientRect();return {x:rect.left+0.5,y:rect.top+rect.height/2}}
      return [point(document.createTreeWalker(document.querySelector('#message strong:last-of-type'),NodeFilter.SHOW_TEXT).nextNode(),0),point(document.querySelector('#user [data-reply-plain]').firstChild,10)]
    })()`);
    await send('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',buttons:1,clickCount:1,...(reverse?b:a)});
    await send('Input.dispatchMouseEvent',{type:'mouseMoved',button:'left',buttons:1,...(reverse?a:b)});
    await send('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',buttons:0,clickCount:1,...(reverse?a:b)});
    await until('document.querySelectorAll(".menu-pop [role=menuitem]").length===4','four cross-message actions');
    await js(`document.querySelectorAll('.menu-pop [role=menuitem]')[${action}].click()`);
    await until('!document.querySelector(".menu-pop")','selection action dismissed');
    await js('getSelection().removeAllRanges()');
  }
  await cross(0);
  assert.equal(await js('window.copied'),'**same**.\n\nAlpha beta');
  await cross(2,true);
  assert.equal(await js('window.quote'),'**same**.\n\nAlpha beta');
  await cross(3);
  assert.deepEqual(await js('bookmarks.map(b=>[b.seq,b.block,b.start,b.end])'),[[42,0,27,36],[43,0,0,10]]);
  await cross(1,true);
  await until('document.querySelectorAll(".reply-reference-token").length===4','desktop mixed quote');
  assert.deepEqual(await js('references.slice(-2).map(r=>[r.seq,r.text])'),[[42,'**same**.'],[43,'Alpha beta']]);
  console.log('Mobile text selection: touch reply, exact Markdown/plain offsets, handle drag, outgoing references, copy and synchronous scroll passed');
});
