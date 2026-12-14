import assert from 'node:assert/strict';
import { browserFixture } from './browserFixture.mjs';

// Exercise the real command → settings → styles path without a session or live backend.
const html = `<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><div id="app"></div>
<script>window.__BUILD_ID__='fixture'</script><script type="module">
import {createApp,h,ref} from 'vue';import {TooltipProvider} from 'reka-ui';
import {createRouter,createMemoryHistory,RouterView} from 'vue-router';
import {registerBrowserPlatform} from '/src/platform/browser/index.ts';
import {closeOverlayKey} from '/src/ui/composables/overlay.ts';
import {i18n} from '/src/core/i18n/index.ts';
import Palette from '/src/features/sessions/SessionCommandPalette.vue';import Settings from '/src/features/settings/SettingsView.vue';
import '/src/styles/tokens.css';import '/src/styles/base.css';import '/src/styles/components.css';import '/src/styles/features.css';
registerBrowserPlatform({namespace:'queue-test',version:1});i18n.setLocale('zh');
const palette=ref(false),owner=ref(),requests=[];const original=window.fetch;
window.fetch=(input,init)=>{if(new URL(String(input),location.href).pathname.startsWith('/api/')){requests.push(String(input));return Promise.resolve(Response.json({items:[]}))}return original(input,init)};
const router=createRouter({history:createMemoryHistory(),routes:[{path:'/',component:{render:()=>null}},{path:'/settings',component:Settings,props:{deviceOnly:true}}]});await router.push('/');
createApp({render:()=>h(TooltipProvider,{},()=>[h(RouterView),palette.value?h(Palette,{sessionId:owner.value,onClose:()=>palette.value=false}):null])}).provide(closeOverlayKey,()=>router.push('/')).use(router).mount('#app');
window.fixture={router,requests,open:async id=>{await router.push('/');owner.value=id;palette.value=true}};
</script>`;
await browserFixture(html,async({send,js,until,click})=>{
  for(const width of [390,1200]) {
    await send('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:width===390});
    await js(`fixture.open(${width===390?'undefined':"'session'"})`);
    await until("document.querySelector('.session-commands input')",'command field');
    await js("document.querySelector('.session-commands input').focus()");
    await send('Input.insertText',{text:':debug'});
    for (const type of ['keyDown','keyUp']) await send('Input.dispatchKeyEvent',{type,key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
    await until("fixture.router.currentRoute.value.fullPath==='/settings?section=debug' && !document.querySelector('.session-commands') && document.querySelector('#settings-debug-styles button')",'command opens debug directly');
    const calls=await js('fixture.requests.length');
    for(const selector of ['#settings-debug-styles button','[data-preview-open=message-queue]']) {
      await until(`document.querySelector('${selector}')`,selector);await js(`document.querySelector('${selector}').scrollIntoView({block:'center'})`);
      await until(`(()=>{const e=document.querySelector('${selector}'),r=e.getBoundingClientRect();return e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))})()`,'visible '+selector);
      await click(selector);
    }
    await until("document.querySelectorAll('.queue-bubble[data-state=open] .queue-item').length===3",'queue opens with samples');
    assert.deepEqual(await js("Array.from(document.querySelectorAll('.queue-mode-title'),e=>e.textContent)"),['立刻发送','运行结束后发送']);
    assert.deepEqual(await js(`Array.from(document.querySelectorAll('.queue-item .queue-text'),el=>[Array.from(el.childNodes).filter(n=>n.nodeType!==8).map(n=>n.nodeType===3?n.textContent:n.matches('.inline-attachment-token[role=img]')&&n.querySelector('svg')?'[图片]':'unexpected').filter(Boolean).join(''),el.dataset.hint])`),[['对比这张[图片]和这张[图片]。','对比这张[图片]和这张[图片]。'],['[图片]','[图片]'],['完成后整理一份简短的总结。','完成后整理一份简短的总结。']]);
    await until(`(()=>{const e=document.querySelector('.queue-item button'),r=e.getBoundingClientRect();return e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))})()`,'edit button receives pointer');
    await js("Promise.all(document.querySelector('.queue-bubble').getAnimations().map(a=>a.finished))");
    await click('.queue-item button');await until("document.querySelectorAll('.queue-item').length===2",'sample edit removes only local row');
    assert.equal(await js('fixture.requests.length'),calls,'sample never accesses the live queue');
  }
  console.log('Passed :debug → queue preview, group labels and image-only / caption / text rows on mobile and desktop.');
});
