import assert from 'node:assert/strict';
import { browserFixture } from './browserFixture.mjs';
import { writeScreenshot } from '../artifacts.mjs';

const html = String.raw`<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="app"></div><script type="module">
import {createApp,h} from 'vue'; import {TooltipProvider} from 'reka-ui';
import Shell from '/src/domain/settings/ServerShellSettings.vue';
import ProxyDialog from '/src/features/settings/ShellProxyDialog.vue';
import {useConfigDraft} from '/src/features/settings/useConfigDraft.ts';
import {registerBrowserPlatform} from '/src/platform/browser/index.ts';
import '/src/styles/tokens.css'; import '/src/styles/base.css'; import '/src/styles/components.css';
import '/src/domain/settings/settings.css';
registerBrowserPlatform({namespace:'shell-settings-fixture',version:1});
window.saves=[]; window.savedResult=undefined; window.failures=[];window.configReads=0;
window.fetch=async(input, options={})=>{
 if(options.method==='PUT') {
  const body=JSON.parse(options.body); saves.push(body);
  if(window.failures.length) return Response.json({error:{code:window.failures.shift(),message:'configuration changed; reload before saving'}},{status:409});
  return new Response(JSON.stringify({revision:'saved',config:body.config}),{status:200,headers:{'content-type':'application/json'}});
 }
 window.configReads++; return new Response(JSON.stringify(window.latest),{status:200,headers:{'content-type':'application/json'}});
};
const base=()=>({revision:'initial',config:{providers:{},defaults:{provider:'',model:''},
 shell:{program:'',args:null,env:{TOKEN:'<redacted>',NAME:'old'}},
 proxy:{mode:'environment',url:'',username:'',password:''}}});
const app=createApp({setup(){
 const draft=useConfigDraft();draft.accept(base());
 const save=()=>{window.savedResult=undefined;void draft.saveConfig().then(value=>window.savedResult=value)};
 window.fixture={draft,base,save,reset:()=>{draft.accept(base());saves.length=0;window.savedResult=undefined;}};
 return ()=>h(TooltipProvider,{},()=>[
  h('main',{style:'max-width:720px;margin:auto;padding:16px'},[
   h('fieldset',{disabled:draft.busy.value},[
    h('div',{class:'set-card'},[h(Shell,{value:draft.draft.value.shell,catalog:{default:{program:'/bin/sh',args:['-c']},installed:[]}})]),
    h('button',{id:'save',class:'btn primary',onClick:save},'Save')]),
   h(ProxyDialog,{open:draft.shellProxyPrompt.value,onAnswer:draft.resolveShellProxy})])]);
}});app.mount('#app');fixture.unmount=()=>app.unmount();
</script></body></html>`;

await browserFixture(html, async ({ js, until, send }) => {
  await until('!!document.querySelector(".shell-env-open")', 'environment editor entry');
  await js('document.querySelector(".shell-env-open").click()');
  await until('document.querySelectorAll(".kv-row").length===2', 'shell variable rows');
  assert.equal(await js('document.querySelector("input[type=password]").value'), '', 'stored values remain masked');
  assert.equal(await js('fixture.draft.serverDirty.value'), false, 'opening an editor is read-only');
  await writeScreenshot(send, 'desktop-environment.png');
  await js('document.querySelector(".kv-add").click()');
  await until('document.querySelectorAll(".kv-row").length===3', 'new variable');
  await js(String.raw`(()=>{const inputs=document.querySelectorAll('.kv-row:last-of-type input');
    inputs[0].value='PROJECT_ENV';inputs[0].dispatchEvent(new Event('input',{bubbles:true}));
    inputs[1].value='literal $HOME with spaces';inputs[1].dispatchEvent(new Event('input',{bubbles:true}));})()`);
  assert.equal(await js('fixture.draft.draft.value.shell.env.PROJECT_ENV'), 'literal $HOME with spaces');
  await js('document.querySelector(".modal-head-actions button").click()');
  await until('!document.querySelector(".modal-card")','environment editor closes');
  await js('document.querySelector("#save").click()');
  await until('savedResult===true', 'plain environment save');
  assert.equal(await js('saves[0].config.shell.env.TOKEN'), '<redacted>', 'untouched secrets survive');

  const prepareProxy = async () => {
    await js(`fixture.reset();fixture.draft.draft.value.proxy={mode:'manual',url:'http://127.0.0.1:7890',username:'proxy',password:'<redacted>'};fixture.save()`);
    await until('!!document.querySelector(".modal-card") && fixture.draft.shellProxyPrompt.value', 'proxy confirmation');
  };
  const choose = async (text) => {
    await js(`[...document.querySelectorAll('.modal-card button')].find(button=>${text}.test(button.textContent)).click()`);
    await until('!fixture.draft.busy.value', 'choice finishes');
    await until('!document.querySelector(".modal-card")', 'confirmation closes');
  };
  await prepareProxy();
  assert.equal(await js('saves.length'), 0, 'nothing is saved before consent');
  assert.equal(await js('fixture.draft.saveConfig()'), false, 'duplicate save is blocked');
  await choose('/Cancel|取消/');
  assert.equal(await js('savedResult'), false);
  assert.equal(await js('saves.length'), 0, 'cancel keeps the whole draft unsaved');

  await prepareProxy();
  await choose('/Network only|仅网络代理/');
  assert.equal(await js('savedResult'), true);
  assert.equal(await js('Boolean(saves[0].config.shell.use_network_proxy)'), false);
  await js('fixture.draft.draft.value.shell.env.NAME="updated";fixture.save()');
  await until('savedResult===true', 'unrelated save does not re-prompt');
  assert.equal(await js('saves.length'), 2);

  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await js("document.documentElement.dataset.theme='dark'");
  await writeScreenshot(send, 'mobile-environment.png');
  await prepareProxy();
  assert.equal(await js('document.querySelector(".modal-card").classList.contains("modal-sheet")'), false, 'short prompt stays centered on phones');
  assert.equal(await js('document.documentElement.scrollWidth <= innerWidth'), true, 'mobile editor fits');
  await writeScreenshot(send, 'mobile-proxy-prompt.png');
  await choose('/Use for both|同时设置/');
  assert.equal(await js('saves[0].config.shell.use_network_proxy'), true);
  assert.equal(await js('saves[0].config.proxy.password'), '<redacted>', 'the browser never copies a masked password into env');
  assert.deepEqual(await js('Object.keys(saves[0].config.shell.env).sort()'), ['NAME', 'TOKEN']);
  await js('fixture.draft.draft.value.proxy.url="http://127.0.0.1:7892";fixture.save()');
  await until('savedResult===true', 'enabled following needs no repeated prompt');
  assert.equal(await js('saves.length'), 2);
  await js('fixture.draft.draft.value.shell.use_network_proxy=false;fixture.draft.draft.value.proxy.url="http://127.0.0.1:7893";fixture.save()');
  await until('savedResult===true', 'explicit opt out is respected');

  await prepareProxy();
  await js(`window.latest=fixture.base();latest.revision='new';latest.config.shell.env.FROM_OTHER_CLIENT='<redacted>';window.failures=['config.changed']`);
  await choose('/Use for both|同时设置/');
  assert.equal(await js('saves.length'), 2, 'conflict retries once');
  assert.equal(await js('saves[1].config.shell.env.FROM_OTHER_CLIENT'), '<redacted>', 'concurrent variables survive rebase');
  assert.equal(await js('saves[1].config.shell.use_network_proxy'), true);

  for (const [codes, reads, writes] of [[[null],0,1],[['request.conflict'],0,1],[['config.changed','config.changed'],1,2]]) {
    await js(`fixture.reset();configReads=0;failures=${JSON.stringify(codes)};fixture.draft.draft.value.shell.env.NAME='after conflict';fixture.save()`);
    await until('savedResult===false','conflict returns failure');
    assert.equal(await js('configReads'), reads);
    assert.equal(await js('saves.length'), writes);
    assert.equal(await js('fixture.draft.draft.value.shell.env.NAME'), 'after conflict');
  }

  await prepareProxy();
  await js('fixture.unmount()');
  await until('savedResult===false', 'unmount cancels pending decision');
  assert.equal(await js('saves.length'), 0);
  console.log('Shell settings: variable editing, secrets, proxy opt-in/decline/cancel, mobile dialog, concurrent saves and lifecycle passed');
});
