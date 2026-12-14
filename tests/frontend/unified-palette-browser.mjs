import assert from 'node:assert/strict';
import { browserFixture } from './browserFixture.mjs';
import { writeScreenshot } from '../artifacts.mjs';

const html = `<!doctype html><html data-theme="dark"><meta name="viewport" content="width=device-width,initial-scale=1"><body>
<input id="editor"><div id="term" data-terminal-input tabindex="0"></div><button id="native">Native</button><div id="app"></div>
<script type="module">
import { createApp, h, ref } from 'vue';
import { TooltipProvider } from 'reka-ui';
import { createRouter,createMemoryHistory } from 'vue-router';
import { registerBrowserPlatform } from '/src/platform/browser/index.ts';
import { chat } from '/src/core/state/chatSlice.ts';
import { bus } from '/src/core/bus.ts';
import SessionCommands from '/src/features/sessions/SessionCommands.vue';
import { installShortcuts } from '/src/features/shell/shortcuts.ts';
import '/src/styles/tokens.css';import '/src/styles/base.css';import '/src/styles/components.css';
registerBrowserPlatform({namespace:'palette',version:1});
const router=createRouter({history:createMemoryHistory(), routes:[{name:'chat',path:'/s/:id',component:{render:()=>null}}]});
await router.push('/s/one');
const id=ref('one');chat.sessionId.value='one';
const fixture=window.fixture={router,id,files:[],nav:[],requests:[],bus};
const original=window.fetch;
window.fetch=async(input,init)=>{
 const path=new URL(input,location.href).pathname;
 if(!path.startsWith('/api/'))return original(input,init);
 fixture.requests.push(path);
 if(path==='/api/folders')return Response.json([]);
 if(path==='/api/conversations')return Response.json({items:['Working draft','Review UI'].map((name,i)=>({kind:'session',session:{id:'s'+i,name,provider:'mock',updated_at:20-i},status:{config:{model:'demo'},metadata:{},phase:'Idle',running:false}})),next:null});
 if(path==='/api/sessions/one/blobs')return Response.json({items:['Working notes.md','Design.pdf'].map((name,i)=>({id:'file'+i,name,mime_type:'text/plain',byte_count:2100,modified_at:10-i})),folders:[],next:null});
 throw Error(path);
};
installShortcuts({openNewSession(){},openSettings(){},focusSessionSearch:async()=>{},sidebarToggle:()=>null,
 quickSwitchSessions:()=>bus.emit('session.command-palette',{scope:'sessions'}),
 quickSwitchFiles:()=>bus.emit('library.quick-switch',{session:'one'})});
createApp({render:()=>h(TooltipProvider,{},()=>h(SessionCommands,{mobile:false,sessionId:id.value,onFile:f=>fixture.files.push(f),onNavigate:n=>fixture.nav.push(n)}))}).use(router).mount('#app');
</script>`;
await browserFixture(html, async ({ js, send, until }) => {
  await send('Emulation.setFocusEmulationEnabled', { enabled: true });
  const key = (key, selector = 'document.body', extra = {}) =>
    js(
      `${selector}.dispatchEvent(new KeyboardEvent('keydown',{key:${JSON.stringify(key)},code:${JSON.stringify(key === ' ' ? 'Space' : key)},bubbles:true,cancelable:true,...${JSON.stringify(extra)}}))`,
    );
  const input = "document.querySelector('.session-commands input')";
  const close = () => until("!document.querySelector('.launcher')", 'closed');
  for (const target of ['editor', 'term', 'native']) assert.ok(await key(' ', `document.getElementById('${target}')`));
  assert.ok(await key(' ', 'document.body', { isComposing: true }));
  assert.equal(await js('!!document.querySelector(".launcher")'), false);
  for (const width of [1100, 390]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 800, mobile: width < 900, deviceScaleFactor: 1 });
    await js('document.activeElement?.blur()');
    assert.equal(await key(' '), false);
    await until(`document.querySelectorAll('.launcher [data-kind]').length===8`, 'all three result types');
    assert.equal(await js('document.querySelectorAll(".modal-card").length'), 1);
    await js('Promise.all(document.querySelector(".launcher").getAnimations().map(a=>a.finished))');
    assert.ok(await js(`document.querySelector('.launcher').getBoundingClientRect().width<=Math.min(innerWidth,580)`));
    assert.ok(await js(`document.querySelector('.launcher-row').getBoundingClientRect().height<=40`));
    await writeScreenshot(send, `unified-${width}.png`);
    if(width===390){
      const measure=()=>js(`(()=>{
        const panel=document.querySelector('.launcher').getBoundingClientRect();
        const list=document.querySelector('.launcher-results');
        return {top:panel.top,field:${input}.getBoundingClientRect().top,bottom:panel.bottom,scroll:list.scrollHeight-list.clientHeight};
      })()`);
      const initial=await measure();
      await js(`${input}.focus()`);
      for (const height of [490,340,800]){
        await send('Emulation.setDeviceMetricsOverride',{width,height,mobile:true,deviceScaleFactor:1});
        const box=await measure();
        assert.equal(box.top,initial.top);
        assert.equal(box.field,initial.field);
        assert.ok(box.bottom<=height);
        if(height===340){
          assert.ok(box.scroll>0);
          await writeScreenshot(send,'palette-keyboard.png');
          assert.ok(await js(`(()=>{const list=document.querySelector('.launcher-results');list.scrollTop=120;return list.scrollTop>0})()`));
        }
      }
    }
    await js(`{const el=${input};el.focus();el.value='Working';el.dispatchEvent(new Event('input',{bubbles:true}))}`);
    await until('document.querySelectorAll(".quick-result").length===2', 'session and file share search');
    await js(`document.querySelector('[data-scope=files]').click()`);
    await until('document.querySelectorAll(".quick-result").length===1', 'file scope');
    assert.equal(await js(`${input}.value`), 'Working');
    await key('Enter', input);
    await close();
    assert.equal(await js('fixture.files.at(-1).id'), 'file0');
  }
  await key(';');
  await until("!!document.querySelector('.session-quick-switch .quick-result')", 'session shortcut');
  await key('Enter', input);
  await close();
  await until("fixture.router.currentRoute.value.params.id==='s0'", 'session navigation');
  await key("'");
  await until("!!document.querySelector('.library-quick-switch .quick-result')", 'file shortcut');
  await js(`fixture.id.value='two'`);
  await close();
  assert.equal(await js('fixture.files.length'), 2, 'route switch never opens a stale file');
  console.log('Unified palette passed Space guards, mixed search, tab filtering, direct scopes and file ownership.');
});
