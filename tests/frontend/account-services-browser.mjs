import assert from 'node:assert/strict';
import { browserFixture } from './browserFixture.mjs';
const html = `<html><meta name="viewport" content="width=device-width,initial-scale=1"><div id="app"></div><script type="module">
import {createApp,h,ref,provide} from 'vue';
import {createRouter,createMemoryHistory} from 'vue-router';
import {TooltipProvider} from 'reka-ui';
import {createBackLayers,setBackLayers} from '/src/ui/backLayers.ts';
import {configDraftKey} from '/src/features/settings/useConfigDraft.ts';
import AccountEditor from '/src/features/settings/AccountEditor.vue';
import AccountServicesPreview from '/src/features/debug/AccountServicesPreview.vue';
import '/src/styles/tokens.css';import '/src/styles/base.css';import '/src/styles/components.css';import '/src/styles/features.css';
const draft=ref({accounts:{demo:{name:'Sample account',preset:'example',api_key:'local-fixture',credentials:{},credentials_env:{},proxy_enabled:true}},providers:{},search:{order:[],providers:{}},fetch:{order:[],providers:{}},defaults:{provider:'keep',model:'keep'}});
window.draft=draft;const editor=ref(true),suggest=ref(true);window.reopen=()=>{suggest.value=false;editor.value=true};
window.mobileCases=()=>{
  setBackLayers(createBackLayers(window));
  window.openAccount=(preset,created=false)=>{
    draft.value.accounts.demo={name:'Sample account',preset,proxy_enabled:true,credentials:{},credentials_env:{}};
    draft.value.search.providers={};
    draft.value.fetch.providers={};
    suggest.value=created;
    editor.value=true;
  };
};
window.signInFixture=(native=false)=>{
  window.open=()=>null;
  window.flow={checks:0,loads:0};
  delete window.__TAURI_INTERNALS__;
  if(native) window.__TAURI_INTERNALS__={
    transformCallback:()=>1,
    invoke:async(command,args)=>{
      if(command==='start_oauth_callback_relay'){flow.relay=args.confirmed;return true;}
      if(command!=='stop_oauth_callback_relay' && command!=='open_external_url')throw Error(command);
    }
  };
  window.fetch=async(_url,init)=>{
    if(init.method==='POST') return Response.json({authorization_url:'https://example.com/sign-in'});
    flow.checks++;
    return new Promise(resolve=>{flow.reply=(status='complete',http=200)=>resolve(Response.json({status},{status:http}))});
  };
};
const router=createRouter({history:createMemoryHistory(),routes:[{path:'/:pathMatch(.*)*',component:{render:()=>null}}]});
createApp({setup(){
provide(configDraftKey,{draft,saveConfig:async()=>draft.value.accounts.demo.preset==='openai_codex',load:({retry})=>new Promise(resolve=>{
  flow.loads++;
  flow.retryLoad=retry;
  flow.finishRefresh=(success=true)=>{
    if(!success){resolve(false);return}
    draft.value.accounts.demo={...draft.value.accounts.demo,api_key:'<redacted>',refresh_token:'<redacted>',credentials:{account_id:'<redacted>'}};
    resolve(true);
  };
}),
catalog:ref({presets:[]}),searchCatalog:ref([{id:'search',name:'Example search',key:'borrowed',borrows_from:['example','openai_codex']}]),
fetchCatalog:ref([{id:'reader',name:'Example reader',key:'required',account_preset:'example'}]),
imageCatalog:ref([])});
window.fixture=true;
return ()=>h(TooltipProvider,{},()=>[editor.value?h(AccountEditor,{id:'demo',suggestServices:suggest.value,onClose:()=>editor.value=false}):null,h(AccountServicesPreview)]);
}}).use(router).mount('#app');
</script></html>`;
await browserFixture(html, async ({send,js,until,click}) => {
  await until('!!document.querySelector(".account-editor .primary")','new account editor');
  await click('.account-editor .primary');
  await until('document.querySelectorAll(".service-option").length===2','compatible services offered after Done');
  assert.equal(await js('Object.keys(draft.value.search.providers).length'),0,'prompt does not add automatically');
  await click('.service-option:last-child input');
  await click('[role=dialog]:has(.account-services-dialog) .primary');
  await until('!document.querySelector(".account-services-dialog")','confirmation closes');
  assert.equal(await js('draft.value.search.providers.search.credential_id'),'demo');
  assert.equal(await js('Object.keys(draft.value.fetch.providers).length'),0,'unchecked service is not added');
  assert.equal(await js('draft.value.defaults.provider'),'keep');
  await js('reopen()');
  await until('!!document.querySelector(".account-editor .primary")','existing editor');
  await click('.account-editor .primary');
  await until('!document.querySelector(".account-editor")','existing editor closes without suggestion');
  assert.equal(await js('!!document.querySelector(".account-services-dialog")'),false);
  await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await js('[...document.querySelectorAll("button")].find(e=>e.textContent.includes("打开账户服务")||e.textContent.includes("Open account services")).click()');
  await until('document.querySelectorAll(".service-option").length===4','preview uses the four supported sample services');
  assert.equal(await js('(()=>{const r=document.querySelector("[role=dialog]").getBoundingClientRect();return r.width<=390&&r.left>=0})()'),true,'mobile dialog fits');
  await js('(async()=>{for(const e of document.querySelectorAll(".service-option input")){e.click();await Promise.resolve();}})()');
  assert.equal(await js('document.querySelector("[role=dialog] .primary").disabled'),true,'empty selection cannot submit');
  await js('document.querySelector(".service-option input").click()');
  await click('[role=dialog] .primary');
  await until('!!document.querySelector("[role=status]")','preview shows local result');
  assert.equal(await js('Object.keys(draft.value.search.providers).length'),1,'preview never changes draft');
  await js('mobileCases()');
  const account = '.account-editor';
  const prompt = '.account-services-dialog';
  const done = account + ' .modal-foot button.primary';
  const back = account + ' .modal-head button';
  const skip = '[role=dialog]:has(.account-services-dialog) .modal-actions .ghost';
  const editorVisible = '!!document.querySelector(".account-editor input[type=password]")';
  const suggested = 'document.querySelectorAll(".account-services-dialog .service-option").length > 0';
  async function typeKey() {
    await js("(()=>{const input=document.querySelector('.account-editor input[type=password]');input.value='new-key';input.dispatchEvent(new Event('input',{bubbles:true}))})()");
  }
  async function dismissSuggestion() {
    await click(skip);
    await until(`!document.querySelector('${prompt}') && !document.querySelector('${account}')`, 'closed without another suggestion');
  }
  for (const exit of ['header', 'system', 'escape', 'done']) {
    await js(`openAccount('example', ${exit === 'header'})`);
    await until(editorVisible, 'mobile account editor');
    await typeKey();
    assert.equal(await js('[...document.querySelectorAll(".account-form button")].some(b=>/添加账户服务|Add account services/.test(b.textContent))'),true,'first typed key immediately exposes the services action');
    if (exit === 'header') await click(back);
    if (exit === 'system') {
      await until('!!history.state?.__wishBackLayer', 'system Back owns the account editor');
      await js('history.back()');
    }
    if (exit === 'escape') await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
    if (exit === 'done') await click(done);
    await until(suggested, 'first credential suggests services via ' + exit);
    await dismissSuggestion();
  }
  for (const exit of ['none','done','header','system','relay']) {
    await js("openAccount('openai_codex',true)");
    await until(editorVisible,'new empty subscription');
    await click(back);
    await until('!document.querySelector(".account-editor")','unfinished account can close');
    await js(`reopen();signInFixture(${exit==='relay'})`);
    await until(editorVisible,'reopened subscription without created flag');
    await click('.subscription-signin .primary');
    await until('!!document.querySelector(".subscription-signin input")','subscription started');
    if(exit==='relay'){
      await until('!!flow.relay','opened with a completion channel');
      await js(`Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'));flow.relay.onmessage()`);
      assert.equal(await js('flow.loads'),0,'frozen page waits for foreground');
      await js("delete document.hidden;document.dispatchEvent(new Event('visibilitychange'))");
      assert.equal(await js('flow.checks'),0,'native acknowledgement is scoped to this sign-in');
    } else {
      // On system Back the editor must initiate the check even without a foreground event.
      if(exit!=='system') await js("document.dispatchEvent(new Event('visibilitychange'))");
      if(exit==='done') await click(done);
      if(exit==='header') await click(back);
      if(exit==='system') await js('history.back()');
      await until('flow.checks===1','close and resume share the status request');
      assert.equal(await js(editorVisible),true,'editor retained before status is known');
      assert.equal(await js('flow.loads'),0);
      if(exit==='header' || exit==='system'){
        await js(exit==='header' ? "flow.reply('error',503)" : "flow.reply('pending')");
        await until('flow.checks===2','short retry obtains a fresh status');
      }
      await js("flow.reply('complete')");
    }
    await until("typeof flow.finishRefresh==='function'",'credentials refresh starts once');
    if(exit==='done') await click(done);
    assert.equal(await js(editorVisible),true,'editor retained until configuration arrives');
    assert.equal(await js(suggested),false);
    assert.equal(await js('flow.loads'),1);
    if(exit==='header'){
      await js('flow.finishRefresh(false)');
      assert.equal(await js(suggested),false,'failed refresh cannot use stale credentials');
      await js('void flow.retryLoad()');
      await until('flow.loads===2','configuration Retry continues sign-in');
    }
    await js('flow.finishRefresh()');
    await until(suggested,'services suggested automatically once credentials arrive: '+exit);
    await dismissSuggestion();
    await js('reopen()');
    await until('!!document.querySelector(".signin-saved")','stored subscription presents as signed in');
    assert.match(await js('document.querySelector(".signin-saved").innerText'),/已登录，凭据已保存|Signed in. Credentials saved/);
    assert.match(await js('document.querySelector(".subscription-signin .primary").innerText'),/重新通过 ChatGPT 登录|Sign in with ChatGPT again/);
    const savedInputs=await js('[...document.querySelectorAll(".account-editor input[type=password]")].map(e=>[e.value,e.placeholder])');
    assert.equal(savedInputs.length,2);
    for(const [value,placeholder] of savedInputs){
      assert.equal(value,'');
      assert.match(placeholder,/已保存，留空保持不变|Saved; leave empty to keep/);
    }
    await click(done);
    await until('!document.querySelector(".account-editor")','viewing an existing login does not prompt again');
  }
  await js("openAccount('example');draft.value.providers.already={preset:'example',credential_id:'demo'}");
  await until(editorVisible,'already-linked account');
  await typeKey();
  await click(done);
  await until('!document.querySelector(".account-editor")','linked account closes');
  assert.equal(await js(suggested),false,'existing service prevents automatic suggestion');

});
console.log('Account service confirmation and preview passed.');
