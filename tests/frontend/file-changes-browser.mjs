import { writeScreenshot } from '../artifacts.mjs';
import { browserSession } from './browserFixture.mjs';
// File cards, stacking and session-owned detail windows.
// Run: node tests/run.mjs browser file-changes-browser.mjs (CHROME may override the executable).
import assert from 'node:assert/strict';
import { createFixtureServer as createServer } from './browserFixture.mjs';
import vue from '@vitejs/plugin-vue';
const html = `<!doctype html><html data-theme="dark"><meta name="viewport" content="width=device-width, initial-scale=1"><body><div id="app"></div><script type="module">
import {createApp,h,ref,computed,provide} from 'vue';
import {TooltipProvider} from 'reka-ui';
import FileChangeCards from '/src/features/sessions/entries/FileChangeCards.vue';
import ActivityDialogs from '/src/features/sessions/ActivityDialogs.vue';
import ProcessDetail from '/src/features/sessions/entries/ProcessDetail.vue';
import {openActivityKey} from '/src/features/sessions/activityDialogs.ts';
import '/src/styles/tokens.css';import '/src/styles/base.css';import '/src/styles/components.css';import '/src/styles/features.css';
const many=ref(false), long=ref(false), detail=ref(false), count=ref(3), visible=ref(true), request=ref(null),realistic=ref(false);let tick=0;
const paths=['src/api.rs','src/main.rs','src/repl.rs','tests/api_contract.rs','tests/repl_contract.rs','README.md','docs/API.md'];
const chip=computed(()=>({type:'process',key:'files',steps:[{kind:'entry',key:'result',entry:{seq:2,payload:{tool_name:'shell',metadata:{edits:Array.from({length:count.value},(_,i)=>({path:realistic.value?'/home/example/repo/project/'+paths[i]:'/project/src/'+(long.value?'nested-directory-'.repeat(12):'')+'file-'+i+'.ts',changed:true,diff:(many.value ? ['@@ -0,0 +1,2000 @@',...Array.from({length:2000},(_,n)=>'+line-'+n)] : ['@@ -1 +1 @@','-before','+after',...(long.value?['+'+'long value '.repeat(120)]:[])]).join(String.fromCharCode(10))}))}}}}]}));
window.fixture={count,visible,request,many,long,detail,realistic};
createApp({setup(){provide(openActivityKey,value=>request.value={...value,requestId:++tick});return()=>h(TooltipProvider,{},()=>[
 h('main',{style:'max-width:736px;margin:40px auto;padding:16px'},[h('h3','文件修改 / File changes'),visible.value?h(FileChangeCards,{item:chip.value}):null]),
 h(ActivityDialogs,{chips:[chip.value],request:request.value,session:'fixture',onDismiss:()=>request.value=null}),
 detail.value?h(ProcessDetail,{step:chip.value.steps[0],diffOnly:true,onClose:()=>detail.value=false}):null]);}}).mount('#app');
</script></body></html>`;
const server = await createServer({ configFile: false, root: process.cwd(), plugins: [vue(), {
  name: 'chat-regression', configureServer(server) { server.middlewares.use('/__file_changes', async (_, res) => {
    res.setHeader('content-type', 'text/html'); res.end(await server.transformIndexHtml('/__file_changes', html));
  }); },
}], server: { host: '127.0.0.1', port: 0 }, optimizeDeps: { entries: ['src/features/sessions/entries/FileChangeCards.vue'], include: ['vue', '@mdit/plugin-tex', '@tanstack/vue-virtual', 'dompurify', 'markdown-it', 'motion-v', 'reka-ui', 'temml', 'vue-router', 'highlight.js/lib/common', 'highlight.js/lib/languages/dockerfile', 'highlight.js/lib/languages/powershell'] } });
await browserSession(server, async ({ port, send, js, until, exceptions }) => {
  await send('Runtime.enable');await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await send('Emulation.setTouchEmulationEnabled',{enabled:true});
  await send('Page.navigate',{url:`http://127.0.0.1:${port}/__file_changes`});
  await until('!!window.fixture && document.querySelectorAll(".file-change-card").length===3','three file cards');
  for(const width of [390,1200]) {
    await send('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:width===390});
    for(const theme of ['dark','light']) {
      await js(`document.documentElement.dataset.theme=${JSON.stringify(theme)}`);
      for(const count of [1,3,4]) {
        await js(`fixture.count.value=${count}`);
        await until(`document.querySelectorAll('.file-change-card').length===${count>3?1:count}`,'card count');
        assert.equal(await js(`!!document.querySelector('.stacked')`),count>3);
        if(theme==='dark' && count>=3) {


          await writeScreenshot(send, `.cache/file-cards/${width}-${count}.png`);
        }
        assert.ok(await js('document.documentElement.scrollWidth<=innerWidth'),'no horizontal overflow');
      }
    }
  }
  await js('document.querySelector(".file-change-card").click()');
  await until('document.querySelectorAll(".file-change-details summary").length===4','stack lists every file');
  assert.equal(await js('document.querySelectorAll(".file-diff").length'),0,'closed files do not render diffs');
  await js('document.querySelectorAll(".file-change-details summary")[1].click()');
  await until('document.querySelectorAll(".file-diff").length===1','expanding a file renders its diff');
  assert.equal(await js('!!document.querySelector(".file-changes-dialog .modal-head")'),false,'file detail uses compact heading');
  await js('fixture.visible.value=false');
  assert.equal(await js('document.querySelectorAll(".file-diff").length'),1,'virtual row unmount keeps dialog');
  await js('document.querySelectorAll(".file-change-details details:not([open]) summary").forEach(element=>element.click())');
  await until('document.querySelectorAll(".file-diff").length===4','every listed diff can be expanded');
  await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
  await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
  await until('!document.querySelector("[role=dialog]")','Escape closes');
  await js('fixture.visible.value=true;fixture.count.value=7;fixture.realistic.value=true;document.documentElement.dataset.theme="dark"');
  await until('!!document.querySelector(".file-change-card.stacked")','seven-file stack mounts');
  await js('document.querySelector(".file-change-card.stacked").click()');
  await until('document.querySelectorAll(".file-change-details summary").length===7','file list opens with seven summaries');
  assert.equal(await js('document.querySelector(".file-changes-root").textContent.trim()'),'/home/example/repo/project','shared directory appears once');
  assert.deepEqual(await js('[...document.querySelectorAll(".file-change-name strong")].map(e=>e.textContent)'),['api.rs','main.rs','repl.rs','api_contract.rs','repl_contract.rs','README.md','API.md']);
  assert.equal(await js('document.querySelector(".file-changes-totals").textContent.replace(/\\s/g,"")'),'+7−7','heading summarizes real added and removed lines');
  for (const width of [390,320,1200]) {
    await send('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:width<900});
    await until(`document.querySelector('.file-changes-dialog').classList.contains('modal-sheet')===${width<900}`,'file list presentation updates');
    await js(`Promise.all(document.querySelector('.file-changes-dialog').getAnimations().map(a=>a.finished.catch(()=>{})))`);
    assert.ok(await js(`[...document.querySelectorAll('.file-change-details summary')].every(e=>{const r=e.getBoundingClientRect(),a=e.querySelector('.file-change-chevron').getBoundingClientRect(),n=e.querySelector('.file-change-name strong').getBoundingClientRect();return r.height<=62&&a.left>n.left&&a.top>=r.top&&a.bottom<=r.bottom&&r.right<=innerWidth})`),'filenames, counts and chevrons stay aligned at '+width);
    assert.ok(await js(`(()=>{const body=document.querySelector('.file-changes-dialog .modal-body');return body.scrollWidth<=body.clientWidth+1})()`),'file list stays within the dialog');
    await writeScreenshot(send,`file-list-${width}.png`);
  }
  await js('document.querySelector(".file-change-details summary").focus()');
  await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13,text:'\r'});
  await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
  await until('document.querySelectorAll(".file-diff").length===1','keyboard activation expands one file');
  assert.equal(await js('document.querySelector(".diff-path").textContent'),'/home/example/repo/project/src/api.rs','expanded detail retains the complete path');
  await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await until('document.querySelector(".file-changes-dialog").classList.contains("modal-sheet")','expanded file returns to mobile');
  await js(`Promise.all(document.querySelector('.file-changes-dialog').getAnimations().map(a=>a.finished.catch(()=>{})))`);
  await writeScreenshot(send,'file-list-expanded-mobile.png');
  await js('document.querySelector(".file-changes-heading button").click()');
  await until('!document.querySelector("[role=dialog]")','file list close works');
  await js('fixture.realistic.value=false');
  await js('fixture.visible.value=true;fixture.count.value=3;fixture.long.value=true');
  await until('document.querySelectorAll(".file-change-card").length===3','restore cards');
  await js('document.querySelectorAll(".file-change-card")[1].click()');
  await until('document.querySelectorAll(".file-diff").length===1','individual file opens alone');
  for(const width of [1200,390]) {
    await send('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:width===390});
    await until('document.documentElement.clientWidth==='+width,'detail viewport updates');
    await until(`document.querySelector('.file-changes-dialog').classList.contains('modal-sheet')===${width===390}`,'detail presentation updates');
    await js(`Promise.all(document.querySelector('.file-changes-dialog').getAnimations().map(a=>a.finished.catch(()=>{})))`);
    assert.ok(await js(`(()=>{const b=document.querySelector('.file-changes-dialog .modal-body');return b.scrollWidth<=b.clientWidth+1})()`),'long diff stays inside body width');
    const before=await js('document.querySelector(".file-changes-heading .dialog-toolbar").getBoundingClientRect().x');
    await js('document.querySelector(".diff-scroll").scrollLeft=200');
    assert.ok(await js('document.querySelector(".diff-scroll").scrollLeft>0'),'code can scroll horizontally');
    assert.equal(await js('document.querySelector(".file-changes-heading .dialog-toolbar").getBoundingClientRect().x'),before,'horizontal scroll keeps close control fixed');
    assert.ok(await js(`(()=>{const r=document.querySelector('.file-changes-heading .dialog-toolbar').getBoundingClientRect();return r.left>=0&&r.right<=innerWidth})()`),'close control remains visible');
    await writeScreenshot(send, `long-diff-${width}.png`);
  }
  assert.ok(await js('document.querySelector(".diff-path").textContent.includes("file-1.ts")'));
  assert.equal(await js('getComputedStyle(document.querySelector(".file-diff")).backgroundColor'),'rgba(0, 0, 0, 0)','single file has no extra background');
  assert.equal(await js('getComputedStyle(document.querySelector(".file-diff")).borderTopWidth'),'0px','single file has no nested border');
  await js('fixture.many.value=true');
  await until('!!document.querySelector(".diff-pagination")','large diff is paged');
  assert.ok(await js('document.querySelectorAll(".diff-line").length<=500'),'diff DOM remains bounded');
  await js('document.querySelectorAll(".diff-pagination button")[1].click()');
  await until('document.querySelector(".diff-pagination span").textContent.startsWith("2")','diff next page');
  assert.ok(await js('document.querySelectorAll(".diff-line").length<=500'),'next diff page remains bounded');
  await js('document.querySelector(".file-changes-heading button").click()');
  await until('!document.querySelector("[role=dialog]")','visible close control dismisses long diff');
  await js('fixture.many.value=false;fixture.detail.value=true');
  await until('!!document.querySelector(".process-detail .file-diffs")','tool result diff mounts');
  for(const width of [390,1200]) {
    await send('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:width===390});
    await until('document.documentElement.clientWidth==='+width,'tool detail viewport updates');
    assert.ok(await js(`(()=>{const b=document.querySelector('.process-detail .modal-body');return b.scrollWidth<=b.clientWidth+1})()`),'tool result diff stays inside body width');
  }
  assert.deepEqual(exceptions,[]);
  console.log(JSON.stringify({ok:true,checks:['1/3 individual cards','4-file stack','lazy diff rendering','desktop/mobile','dark/light','single-file detail','stable modal host','Escape closes','long diff scroll containment','tool result diff bounds','2000-line diff pagination']}));
});
