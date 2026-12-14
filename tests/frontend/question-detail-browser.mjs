import { browserSession } from './browserFixture.mjs';
// Recorded Ask User questions, original options and answers in a stable detail host.
// Run: node tests/run.mjs browser question-detail-browser.mjs (CHROME may override the executable).
import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createFixtureServer as createServer } from './browserFixture.mjs';
import vue from '@vitejs/plugin-vue';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const html = `<!doctype html><html data-theme="dark"><meta name="viewport" content="width=device-width,initial-scale=1"><body><div id="app"></div><script type="module">
import {createApp,h,ref,provide} from 'vue';import {TooltipProvider} from 'reka-ui';
import QuestionCard from '/src/features/sessions/entries/QuestionCard.vue';
import ActivityDialogs from '/src/features/sessions/ActivityDialogs.vue';
import {openActivityKey} from '/src/features/sessions/activityDialogs.ts';
import {chat} from '/src/core/state/chatSlice.ts';
import '/src/styles/tokens.css';import '/src/styles/base.css';import '/src/styles/components.css';import '/src/styles/features.css';
const item=ref({type:'question',key:'question-1',callId:'ask-1',arguments:{questions:[
 {type:'choice',question:'Which platforms?',options:[{label:'Linux',description:'Desktop Linux'},{label:'macOS',description:'Apple desktop'},{label:'Windows',description:'Windows desktop'}],multi_select:true,allow_other:true},
 {type:'text',question:'Additional notes?'},{type:'text',question:'Optional question?'}]},
 result:{payload:{result:{status:'success',output:{status:'answered',answers:[
 {type:'choice',selected:['Linux','Windows'],other:'FreeBSD'},{type:'text',text:'Keep the current theme.'},{type:'text',skipped:true}]}}}},late:null});
const visible=ref(true),request=ref(null);let tick=0;
const oldFetch=window.fetch;
window.fetch=async(url, options)=>{
 if(!String(url).endsWith('/answer')) return oldFetch(url,options);
 return await new Promise(resolve=>window.finishAnswer=(ok)=>resolve(ok?Response.json({delivered:'now'}):Response.json({title:'Offline'},{status:503})));
};
window.fixture={item,visible,request,chat};
createApp({setup(){provide(openActivityKey,value=>request.value={...value,requestId:++tick});return()=>h(TooltipProvider,{},()=>[
 visible.value?h(QuestionCard,{item:item.value,session:'fixture'}):null,
 h(ActivityDialogs,{chips:[],request:request.value,session:'fixture',onDismiss:()=>request.value=null})]);}}).mount('#app');
</script></body></html>`;
const server = await createServer({ configFile: false, root: process.cwd(), plugins: [vue(), {name:'pwa-fixture',resolveId(id){if(id==='virtual:pwa-register')return id;},load(id){if(id==='virtual:pwa-register')return 'export const registerSW=()=>()=>{}';}}, {
  name: 'chat-regression', configureServer(server) { server.middlewares.use('/__question_detail', async (_, res) => {
    res.setHeader('content-type', 'text/html'); res.end(await server.transformIndexHtml('/__question_detail', html));
  }); },
}], server: { host: '127.0.0.1', port: 0 }, optimizeDeps: { entries: ['src/features/sessions/entries/FileChangeCards.vue'], include: ['vue', '@mdit/plugin-tex', '@tanstack/vue-virtual', 'dompurify', 'markdown-it', 'motion-v', 'reka-ui', 'temml', 'vue-router'] } });
await browserSession(server, async ({ port, send, js, until, exceptions }) => {
  await send('Runtime.enable');await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await send('Emulation.setTouchEmulationEnabled',{enabled:true});
  await send('Page.navigate',{url:`http://127.0.0.1:${port}/__question_detail`});
  await until('!!document.querySelector(".question-detail-open")','answered card can open details');
  const original=await js('fixture.item.value.arguments.questions[0].question');
  const command='/example/bin/'+'long-path-component/'.repeat(6)+'client login';
  await js(`fixture.item.value.arguments.questions[0].question=${JSON.stringify('请在自己的终端运行：\n\n```sh\n'+command+'\n```\n\n登录完成后继续。')}`);
  await until('!!document.querySelector(".question-summary pre")','recorded question renders a fenced command');
  for(const width of [320,390]) {
    await send('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:true});
    const box=await js(`(()=>{const q=document.querySelector('.question-card'),dl=q.querySelector('dl'),code=dl.querySelector('.code-block'),pre=code.querySelector('pre'); const inside=el=>el.getBoundingClientRect().right<=dl.getBoundingClientRect().right+1;pre.scrollLeft=40;return {text:inside(dl.querySelector('dt')),fence:inside(code),scroll:pre.scrollLeft,command:pre.textContent.trim()}})()`);
    assert.ok(box.text && box.fence,`text and code stay inside the card padding at ${width}px`);
    assert.ok(box.scroll>0,'only the code scrolls');assert.equal(box.command,command);
  }
  await js(`fixture.item.value.arguments.questions[0].question=${JSON.stringify(original)}`);
  await js('document.querySelector(".question-card").click()');
  await until('!!document.querySelector(".question-detail-window")','clicking the card opens details');
  assert.equal(await js('document.querySelectorAll(".recorded-options li").length'),3,'all original options remain visible');
  assert.equal(await js('document.querySelectorAll(".recorded-options li.selected").length'),2,'selected options are marked');
  const text=await js('document.querySelector(".question-detail-window").textContent');
  for(const value of ['Which platforms?','Apple desktop','FreeBSD','Keep the current theme.','未回答'])assert.ok(text.includes(value),value);
  await js('fixture.visible.value=false');
  assert.ok(await js('!!document.querySelector(".question-detail-window")'),'virtual row removal keeps details open');
  await js('document.querySelector(".question-detail-window .dialog-toolbar button").click()');
  await until('!document.querySelector("[role=dialog]")','detail closes');
  await js('fixture.visible.value=true;fixture.item.value.result=null;fixture.chat.stream.value={...fixture.chat.stream.value,active:true}');
  await until('!!document.querySelector(".question-card.answerable")','pending question retains its form');
  assert.equal(await js('!!document.querySelector(".question-detail-open")'),false,'pending form does not become a history dialog');
  await js('document.querySelector(".question-option").click()');
  assert.ok(await js('document.querySelector(".question-option").classList.contains("picked")'),'pending choice still works');
  assert.equal(await js('!!document.querySelector("[role=dialog]")'),false);
  await js('document.querySelector(".question-foot .btn.primary").click()');
  await until('!!window.finishAnswer && !document.querySelector(".question-card.answerable")','answer switches to its summary before the server replies');
  assert.match(await js('document.querySelector(".question-status").textContent'),/正在送达/);
  await js('window.finishAnswer(false)');
  await until('!!document.querySelector(".question-card.answerable .question-option.picked")','failure restores the form and its selected answer');
  await js('window.finishAnswer=null;document.querySelector(".question-foot .btn.primary").click()');
  await until('!!window.finishAnswer','the restored form can retry');
  await js('window.finishAnswer(true)');
  await until('!document.querySelector(".question-card.answerable")','successful retry leaves the answer summary');
  assert.deepEqual(exceptions,[]);
  console.log(JSON.stringify({ok:true,checks:['original questions and options','multiple and custom answers','unanswered question','stable detail host','pending form preserved']}));
});
