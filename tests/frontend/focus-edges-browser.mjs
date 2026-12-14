import assert from 'node:assert/strict';
import { browserFixture } from './browserFixture.mjs';

// Exercise the actual Settings sidebar and the portalled Account status toolbar, not lookalike buttons.
const html = `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><div id="app"></div>
<script>window.__BUILD_ID__='fixture'</script><script type="module">
import {createApp,h,ref} from 'vue';import {TooltipProvider} from 'reka-ui';import {RouterView,createMemoryHistory,createRouter} from 'vue-router';
import Settings from '/src/features/settings/SettingsView.vue';import AccountDialog from '/src/features/account/AccountDialog.vue';
import {registerBrowserPlatform} from '/src/platform/browser/index.ts';import {closeOverlayKey} from '/src/ui/composables/overlay.ts';
import '/src/styles/tokens.css';import '/src/styles/base.css';import '/src/styles/components.css';import '/src/styles/features.css';
const fetchSource=window.fetch;window.fetch=(input,init)=>new URL(String(input),location.href).pathname.startsWith('/api/')?Promise.resolve(Response.json({items:[]})):fetchSource(input,init);
registerBrowserPlatform({namespace:'edge-test',version:1});const account=ref(false);
const router=createRouter({history:createMemoryHistory(),routes:[{path:'/',component:{render:()=>null}},{path:'/settings',component:Settings,props:{deviceOnly:true}}]});await router.push('/');
createApp({render:()=>h(TooltipProvider,{},()=>[h(RouterView),h(AccountDialog,{open:account.value,onClose:()=>account.value=false})])}).provide(closeOverlayKey,()=>router.push('/')).use(router).mount('#app');window.fixture={account,router};
</script>`;
await browserFixture(html,async({js,until,send})=>{
  const tab=async()=>{for(const type of ['keyDown','keyUp'])await send('Input.dispatchKeyEvent',{type,key:'Tab',code:'Tab',windowsVirtualKeyCode:9})};
  async function focusCheck(selector,type){
    await until(`!!document.querySelector('${selector}')`,selector);await tab();
    const result=await js(`(async()=>{const el=document.querySelector('${selector}');el.blur();const w=el.offsetWidth,h=el.offsetHeight;const before=getComputedStyle(el).borderTopWidth;el.focus();await new Promise(r=>setTimeout(r,200));const c=getComputedStyle(el);const probe=document.createElement('span');probe.style.color='var(--focus-ring)';el.parentNode.append(probe);const color=getComputedStyle(probe).color;probe.remove();return [el.matches(':focus-visible'),w===el.offsetWidth&&h===el.offsetHeight,before===c.borderTopWidth,c.outlineStyle,c.outlineWidth,c.outlineOffset,c.borderTopColor===color,c.outlineColor===color]})()`);
    assert.deepEqual(result.slice(0,3),[true,true,true],selector+' focus and stable geometry');
    if(type==='border'){assert.equal(result[3],'none');assert.equal(result[6],true,'recolor existing border');}
    else{assert.deepEqual(result.slice(3,6),['solid','1px','-1px']);assert.equal(result[7],true,'one edge inside the control');}
  }
  for(const theme of ['dark','light']){
    await js(`document.documentElement.dataset.theme='${theme}';fixture.router.push('/settings?section=debug')`);
    await focusCheck('.settings-section:not(.selected)','inset');
    await js("fixture.router.push('/')");await until("!document.querySelector('.native-settings')",'settings closed');
    await js('fixture.account.value=true');await focusCheck('.account-window .dialog-toolbar button:last-child','border');
    await js('fixture.account.value=false');await until("!document.querySelector('.account-window')",'account closed');
  }
  console.log('Settings and Account status: one highlighted edge without a layout shift, light and dark.');
});
