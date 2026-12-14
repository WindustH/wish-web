import assert from 'node:assert/strict';
import { writeArtifact, writeScreenshot } from '../artifacts.mjs';
import { browserFixture } from './browserFixture.mjs';
import { extensionPoolHtml } from './extensionPoolFixture.mjs';

// A provider pool straddles a singleton in display order; routing stays [a,b].
await browserFixture(`<!doctype html><html data-theme="dark"><meta name="viewport" content="width=device-width,initial-scale=1"><div id="app"></div><script type="module">
import {createApp,h,ref} from 'vue';
import {createRouter,createMemoryHistory} from 'vue-router';
import {TooltipProvider} from 'reka-ui';
import {registerBrowserPlatform} from '/src/platform/browser/index.ts';
import {bus} from '/src/core/bus.ts';
import {i18n} from '/src/core/i18n/index.ts';
i18n.setLocale('zh');
import AppMenu from '/src/features/shell/AppMenu.vue';
import AccountStatus from '/src/features/account/AccountStatus.vue';
import {useAccountStates} from '/src/features/account/useAccountStates.ts';
import '/src/styles/tokens.css';import '/src/styles/base.css';import '/src/styles/components.css';
registerBrowserPlatform({namespace:'account-mini',version:1});
const labels={a:'Alpha',b:'Beta',c:'WindustH'};
const provider=(id,credential_ids)=>({id,credential_ids,display_name:id,enabled:true,account_state:'mock',brand:'OpenAI'});
const quota=(duration,unit,used_percent)=>({id:unit,window:{duration,unit},used_percent,unit:'requests'});
const f=window.fixture={calls:[],order:['b','c','a'],used:'18',change(ids){this.order=ids;bus.emit('configuration.changed',{})}};
window.fetch=async input=>{
 const path=new URL(String(input),location.href).pathname;
 if(path==='/api/providers') return Response.json({accounts:f.order.map(id=>({id,name:labels[id]})),items:[provider('single',['c']),provider('pool',['a','b'])]});
 f.calls.push(path);
 if(path==='/api/providers/pool/account') return Response.json({accounts:[{account_id:'a',state:{quotas:[],balances:[{available:'3.14',currency:'USD'}]}},{account_id:'b',state:{balances:[],quotas:[]}}]});
 if(path==='/api/providers/single/account') return Response.json({balances:[],quotas:f.single?[quota(1,'week','15')]:[quota(5,'hours',f.used),quota(1,'week','54')]});
 throw new Error(path);
};
createApp({setup(){const states=useAccountStates();f.refresh=states.refresh;
 return ()=>h(TooltipProvider,{},()=>h('main',{style:'padding:12px;width:256px;--sl-menu-height:44px;background:var(--bg-sunken)'},[h(AppMenu,{placement:'sidebar'}),h(AccountStatus,{rows:states.rows.value,loading:false,error:''})]));
}}).use(createRouter({history:createMemoryHistory(),routes:[{path:'/:pathMatch(.*)*',component:{render:()=>null}}]})).mount('#app');
</script></html>`, async ({js,until,send,click})=>{
  await send('Emulation.setDeviceMetricsOverride',{width:1200,height:700,deviceScaleFactor:1,mobile:false});
  await until(`document.querySelector('.account-mini')?.title.startsWith('WindustH')`,'skip empty b, prefer singleton c over a');
  assert.deepEqual(await js('fixture.calls'),['/api/providers/pool/account','/api/providers/single/account']);
  assert.deepEqual(await js(`[...document.querySelectorAll('.mini-row b')].map(e=>e.textContent)`),['82%','46%']);
  assert.equal(await js(`document.querySelector('.account-mini .mini-name')`),null,'no clipped provider label');
  assert.deepEqual(await js(`[...document.querySelectorAll('.mini-row > span')].map(e=>e.textContent)`),['5h 额度','周额度']);
  assert.deepEqual(await js(`[...document.querySelectorAll('.mini-row .quota-ring circle:last-child')].map(e=>[e.pathLength.baseVal,e.getAttribute('stroke-dasharray')])`),[[100,'82 100'],[100,'46 100']]);
  await writeScreenshot(send,'mini-dark.png');
  for(const width of [200,256,340]) {
    await js(`document.querySelector('main').style.width='${width}px'`);
    assert.ok(await js(`[...document.querySelectorAll('.app-menu-row,.mini-row,.mini-row b,.mini-row > span')].every(e=>e.scrollWidth<=e.clientWidth+1)`),'no overflow '+width);
  }
  await js(`fixture.used='100';fixture.refresh()`);
  await until(`document.querySelector('.mini-row b')?.textContent==='0%'`,'manual refresh shows exhausted quota, not fallback');
  assert.deepEqual(await js(`[...document.querySelectorAll('.account-card-title strong')].map(e=>e.textContent)`),['Beta','WindustH','Alpha']);
  assert.equal(await js(`document.querySelectorAll('.account-card-title small').length`),0,'no yellow secondary provider names');
  assert.equal(await js(`document.querySelector('.mini-row .quota-ring circle:last-child').getAttribute('stroke-dasharray')`),'0 100');
  assert.deepEqual(await js(`[...document.querySelectorAll('.account-meter i')].map(el=>el.style.width)`),['0%','46%'],'full account cards keep horizontal bars');
  assert.equal(await js(`document.querySelectorAll('.account-card .quota-ring').length`),0);
  await js(`fixture.single=true;document.querySelector('main').style.width='256px';fixture.refresh()`);
  await until(`document.querySelector('.mini-row:only-child b')?.textContent==='85%'`,'one weekly reading');
  await writeScreenshot(send,'mini-week.png');
  await js(`fixture.change(['a','b','c'])`);
  await until(`document.querySelector('.mini-amount')?.textContent.includes('3.14')`,'new preferred balance');
  assert.equal(await js('fixture.calls.length'),6,'reordering uses cached readings');
  await click('.app-menu-row');
  await until(`document.querySelector('.app-menu .menu-heading')`,'original menu still opens');
});

// Real editors, real select/dialog controls, local data only. Re-run the workflow at phone width.
const html = `<!doctype html><html><meta name="viewport" content="width=device-width,initial-scale=1"><div id="app"></div><script type="module">
import {createApp,h,ref,provide} from 'vue';
import {createRouter,createMemoryHistory} from 'vue-router';
import {TooltipProvider} from 'reka-ui';
import {registerBrowserPlatform} from '/src/platform/browser/index.ts';
import {createBackLayers,setBackLayers} from '/src/ui/backLayers.ts';
import {configDraftKey} from '/src/features/settings/useConfigDraft.ts';
import {settingsReturnKey} from '/src/features/settings/settingsReturn.ts';
import PresetProvider from '/src/features/settings/PresetProvider.vue';
import AccountSettings from '/src/features/settings/AccountSettings.vue';
import AccountStatus from '/src/features/account/AccountStatus.vue';
import '/src/styles/tokens.css';import '/src/styles/base.css';import '/src/styles/components.css';import '/src/domain/settings/settings.css';
registerBrowserPlatform({namespace:'pool-fixture',version:1});setBackLayers(createBackLayers(window));
window.fetch=async()=>Response.json({items:[{id:'p',display_name:'Pool service',preset:'example'}]});
const account=(name,preset='example')=>({name,preset,api_key:'fixture',credentials:{},credentials_env:{},proxy_enabled:true});
const provider=()=>({preset:'example',display_name:'Pool service',auth:'bearer',credential_id:'a',protocol:'openai_chat',models:{},enabled:true,headers:{},credentials:{},credentials_env:{}});
const accounts=()=>({a:account('Alpha'),b:account('Beta'),c:account('Gamma'),d:account('Delta'),e:account('Echo'),x:account('Wrong type','other')});
const draft=ref({providers:{p:provider()},accounts:accounts(),defaults:{provider:'p',model:'keep'}});
const mode=ref('idle'), catalog=ref({account_pools:true,presets:[{id:'example',provider:'DeepSeek',protocols:['openai_chat'],variants:{openai_chat:provider()},required_credentials:['api_key'],optional_credentials:[]}]});
const realNow=Date.now.bind(Date);let now=realNow(),tick;Date.now=()=>now;
const interval=window.setInterval.bind(window);window.setInterval=(cb,ms,...a)=>ms===30000?(tick=cb,0):interval(cb,ms,...a);
const rows=ref([]);
window.fixture={draft,mode,start(){draft.value.accounts=accounts();draft.value.providers.p=provider();mode.value='provider'},status(){now=realNow();rows.value=[{id:'p',loading:false,state:{accounts:[{account_id:'a',name:'Alpha',state:{quotas:[],balances:[{available:'2',currency:'USD'}]},cooldowns:[{scope:'model:fixture-model',reason:'rate_limited',until_ms:now+90000}]},{account_id:'b',name:'Beta',error:'fixture unavailable',error_code:'upstream.failed',error_details:{status:503},state:null,cooldowns:[]}]}}];mode.value='status'},advance(ms){now+=ms;tick?.()}};
createApp({setup(){provide(configDraftKey,{draft,catalog,searchCatalog:ref([]),fetchCatalog:ref([]),imageCatalog:ref([]),saveConfig:async()=>true});provide(settingsReturnKey,{confirm:async()=>true,register(){}});
return ()=>h(TooltipProvider,{},()=>mode.value==='provider'?h(PresetProvider,{id:'p',value:draft.value.providers.p,initiallyOpen:true,protocols:['openai_chat']}):mode.value==='join'?h(AccountSettings):mode.value==='status'?h(AccountStatus,{rows:rows.value,loading:false,error:'',onRetry:id=>fixture.retried=id}):null);
}}).use(createRouter({history:createMemoryHistory(),routes:[{path:'/:pathMatch(.*)*',component:{render:()=>null}}]})).mount('#app');
</script></html>`;
await browserFixture(html,async({js,until,send,click})=>{
  const p='fixture.draft.value.providers.p';
  const box=sel=>js(`document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect().toJSON()`);
  async function snapshot(name){
    await js(`(async()=>{
      const section=document.querySelector('.provider-auth');
      await document.fonts.ready;
      await Promise.all(document.getAnimations().filter(a=>a.effect?.target?.contains(section)).map(a=>a.finished.catch(()=>{})));
      section.scrollIntoView({block:'center'});document.activeElement?.blur();
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    })()`);
    if (!process.env.ARTIFACTS_DIR) return;
    const {x,y,width,height}=await box('.provider-auth');
    const shot=await send('Page.captureScreenshot',{format:'png',clip:{x,y,width,height,scale:1}});
    await writeArtifact(name+'.png', Buffer.from(shot.data,'base64'));
  }
  for(const layout of ['desktop','sidebar-270','mobile-390']){
    const width=layout==='mobile-390'?390:1100;
    await send('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:width===390});
    await js('fixture.start()');
    if(width===390){
      await until('!!document.querySelector("nav.mobile-settings-list button:nth-child(2)")','mobile panels');
      await click('nav.mobile-settings-list button:nth-child(2)');
    }
    const press=async(sel)=>{await js(`document.querySelector(${JSON.stringify(sel)}).scrollIntoView({block:'center'})`);await click(sel)};
    await until('!!document.querySelector(".pool-add")','single account editor');
    // Constrain the real authentication section, not the viewport: keep desktop CSS active in the sidebar.
    if(layout==='sidebar-270')await js(`document.querySelector('.provider-auth').style.width='270px'`);
    await snapshot(layout+'-single');
    const trigger='.account-picker .control-select';
    const surface=sel=>js(`(()=>{const s=getComputedStyle(document.querySelector(${JSON.stringify(sel)}));return [s.borderTopWidth,s.borderTopStyle,s.borderTopColor,s.borderTopLeftRadius,s.backgroundColor]})()`);
    assert.equal(await js('document.querySelectorAll(".account-picker button:not(.control-select)").length'),1,'single picker has only unlink beside the selector');
    const single=await box(trigger),singleSurface=await surface(trigger);
    const iconStyle=sel=>js(`(()=>{const e=document.querySelector(${JSON.stringify(sel)}),s=getComputedStyle(e),r=e.getBoundingClientRect();return [s.maskImage,s.color,r.width,r.height,r.x]})()`);
    const singleIcon=await iconStyle(trigger+' .provider-icon');
    const singleName=await box(trigger+' .select-option-label > span:last-child');
    assert.match(singleIcon[0],/deepseek/i,'uses the actual catalog brand, not a generic icon');
    if(layout==='sidebar-270'){
      assert.equal((await box('.provider-auth')).width,270);
      assert.equal(await js(`(()=>{const name=document.querySelector('.account-picker .select-option-label > span:last-child');return name.clientWidth>=name.scrollWidth})()`),true,'single selected name remains readable');
    }
    async function add(id, candidates, order){
      const footer = await js('!!document.querySelector(".pool-surface > .pool-add")');
      await press('.pool-add');
      if (footer) assert.equal(await js('!!document.querySelector(".pool-surface > .pool-select:last-child")'),true,'picker replaces the footer in place');
      if (width===390) assert.ok((await box('.pool-select')).height>=44,'backup selector has a phone-sized target');
      await js('document.querySelector(".pool-field .control-select").focus()');
      for(const type of ['keyDown','keyUp'])await send('Input.dispatchKeyEvent',{type,key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
      await until(`!!document.querySelector('.control-select-option[data-value=${id}]')`,'backup options');
      assert.deepEqual(await js('[...document.querySelectorAll(".control-select-option")].map(e=>e.dataset.value)'),candidates);
      await press(`.control-select-option[data-value=${id}]`);
      await until(`${p}.credential_ids?.join() === '${order}' && !('credential_id' in ${p})`,'canonical pool '+order);
    }
    await add('b',['b','c','d','e'],'a,b');
    await add('c',['c','d','e'],'a,b,c');
    await snapshot(layout+'-three');
    const row=await box('.pool-list li'),frame=await box('.pool-surface');
    for(let i=1;i<=3;i++){
      const li=`.pool-list li:nth-child(${i})`;
      assert.deepEqual(await iconStyle(li+' .provider-icon'),singleIcon,'same icon, color, size and left edge: '+layout);
      assert.ok(Math.abs((await box(li+' .pool-name')).left-singleName.left)<1,'label starts at the same position');
    }
    assert.deepEqual(await js('[...document.querySelectorAll(".pool-identity")].map(n=>n.textContent.trim())'),['Alpha','Beta','Gamma'],'icon and name only, without numbering or a primary badge');
    assert.ok(Math.abs(frame.x-single.x)<1 && Math.abs(frame.right-single.right)<1,'both edges match actual SelectField: '+layout);
    assert.deepEqual(await surface('.pool-surface'),singleSurface,'border, radius and background match SelectField: '+layout);
    assert.ok(Math.abs(row.height-single.height)<=3,'row height tracks select trigger: '+layout);
    assert.equal(await js(`Array.from(document.querySelectorAll('.pool-list li')).every(li=>{
      const r=li.getBoundingClientRect(), controls=[...li.children].map(c=>c.getBoundingClientRect());
      return controls.every((b,i)=>b.x>=r.x && b.right<=r.right+1 && (!i||b.left>=controls[i-1].right) && Math.abs((b.top+b.bottom-r.top-r.bottom)/2)<=1);
    })`),true,'one aligned line without overlapping controls: '+layout);
    if(width===390)assert.equal(await js(`Array.from(document.querySelectorAll('.pool-editor button')).every(b=>b.offsetWidth>=44 && b.offsetHeight>=44)`),true,'44px touch targets');
    assert.equal(await js('!!document.querySelector(".pool-surface > .pool-add:last-child")'),true,'three members still offer an inline add row');
    await add('d',['d','e'],'a,b,c,d');
    await add('e',['e'],'a,b,c,d,e');
    assert.equal(await js('!!document.querySelector(".pool-add,.pool-select")'),false,'no add row when compatible accounts exhausted');
    await press('.pool-list li:nth-child(3) button:first-of-type');
    await until(`${p}.credential_ids.join()==='a,c,b,d,e'`,'move interior member up');
    await press('.pool-list li:nth-child(2) button:nth-of-type(2)');
    await until(`${p}.credential_ids.join()==='a,b,c,d,e'`,'move interior member down');
    for (const id of ['e','d','c']) {
      await press('.pool-list li:last-child button:last-of-type');
      await until(`!${p}.credential_ids.includes('${id}')`,'removed '+id);
      assert.equal(await js('!!document.querySelector(".pool-surface > .pool-add")'),true,'removal makes backup available again');
    }
    await press('.pool-list li:nth-child(2) button:first-of-type');
    await until(`${p}.credential_ids.join()==='b,a'`,'new primary');
    await press('.pool-list li:nth-child(2) button:last-of-type');
    assert.equal(await js(`${p}.credential_id==='b' && !('credential_ids' in ${p})`),true);
    await js("fixture.draft.value.accounts={b:fixture.draft.value.accounts.b};fixture.draft.value.account_order=[];fixture.mode.value='join'");
    await until('!!document.querySelector(".account-list .provider-add")','Accounts settings page');
    await press('.account-list .provider-add');
    await until('!!document.querySelector("[data-choice-key=example]")','account preset chooser');
    await press('[data-choice-key=example]');
    if(width>=900)await press('.picker-dialog-actions .primary');
    await until('!!document.querySelector(".account-editor input[type=password]")','new account editor');
    await js(`(()=>{const e=document.querySelector('.account-editor input[type=password]');e.value='fixture-only';e.dispatchEvent(new Event('input',{bubbles:true}))})()`);
    await press('.account-editor .primary');
    await until('document.querySelectorAll(".service-option").length===2','join and standalone offered');
    await js('[...document.querySelectorAll(".service-option")].find(e=>/账户池|account pool/i.test(e.innerText)).querySelector("input").click()');
    await press('[role=dialog]:has(.account-services-dialog) .primary');
    await until(`${p}.credential_ids?.join()==='b,example'`,'joined existing service');
    await until('!document.querySelector(".account-editor") && document.querySelectorAll(".account-service-tags").length===2','both account cards linked');
    await until(`!document.querySelector('[role=dialog], [data-state=closed].modal-card') && getComputedStyle(document.body).pointerEvents!=='none'`, 'editor releases input');
    await js('fixture.advance(500)');
    await press(width===390?'.account-list .ordered-settings-list > :nth-child(2) .settings-item-row':'.account-list .ordered-settings-list > :nth-child(2) .settings-item-title');
    await until('!!document.querySelector(".account-editor input[type=password]")','reopen new account from its card');
    await press('.account-editor .primary');
    await until('!document.querySelector(".account-editor,.account-services-dialog")','editing linked account does not suggest duplicate service');
    assert.deepEqual(await js('Object.keys(fixture.draft.value.providers)'),['p']);
    assert.deepEqual(await js('({...fixture.draft.value.defaults})'),{provider:'p',model:'keep'});
    assert.deepEqual(await js('[...fixture.draft.value.account_order]'),['b','example']);
    await js(`document.querySelector('.account-list .ordered-settings-list > :nth-child(2) :is(.settings-item-position,.settings-item-grip)').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowUp',bubbles:true}))`);
    await until(`fixture.draft.value.account_order.join()==='example,b'`,'move account from keyboard');
    assert.deepEqual(await js(`[...${p}.credential_ids]`),['b','example'],'display reorder preserves pool order');
    await js('fixture.status()');
    await until('document.querySelectorAll(".account-pool .account-card").length===2','member cards');
    await until('document.querySelector(".account-pool h3").textContent === "Pool service"','service group has its title');
    assert.deepEqual(await js('[...document.querySelectorAll(".account-card-title strong")].map(e=>e.textContent)'),['Alpha','Beta']);
    assert.match(await js('document.querySelector(".account-amount").textContent'),/2/);
    await click('.account-summary button:nth-child(2)');
    assert.match(await js('document.activeElement.innerText'), /上游服务未能完成请求/);
    assert.doesNotMatch(await js('document.activeElement.innerText'), /fixture unavailable/);
    await click('.account-problem button');assert.equal(await js('fixture.retried'),'p');
    const label='document.querySelector(".account-cooldown").innerText';
    assert.match(await js(label),/fixture-model.*2/);
    await js('fixture.advance(30000)');await until(`${label}.includes('1')`,'cooldown countdown ticks');
    await js('fixture.advance(60001)');await until('!document.querySelector(".account-cooldown") && document.querySelectorAll(".account-summary button").length===1','expired issue removed');
    assert.equal(await js('document.documentElement.scrollWidth <= innerWidth'),true,'no horizontal overflow at '+width);
    await js("fixture.mode.value='idle'");
  }
});
console.log('Account pool editor, join and cooldown status passed at desktop, 270px sidebar and 390px mobile.');

// Exercise the real settings pages: generation accounts are mandatory, so only
// optional bindings (search and fetch) should expose the unlink action.
await browserFixture(extensionPoolHtml, async ({ js, until, send }) => {
  const editor = '.pool-editor.extension';
  const box = (sel) => js(`document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect().toJSON()`);
  const near = (a, b, message) => assert.ok(Math.abs(a - b) <= 1, `${message}: ${a} vs ${b}`);
  for (const mobile of [false, true]) {
    await send('Emulation.setDeviceMetricsOverride', { width: mobile ? 390 : 1100, height: 844, deviceScaleFactor: 1, mobile });
    for (const section of ['search', 'fetch', 'image_generation']) {
      const optional = section === 'search' || section === 'fetch';
      await js(`fixture.reset('${section}')`);
      const card = mobile ? '.settings-item-row' : '.settings-item-title';
      await until(`!!document.querySelector('${card}')`, section + ' card');
      await js(`document.querySelector('${card}').click()`);
      await until(`!!document.querySelector('${editor} .pool-add')`, section + ' editor');
      await js(`(async()=>{const el=document.querySelector('${editor}');await document.fonts.ready;
        await Promise.all(document.getAnimations().filter(a=>a.effect?.target?.contains(el)).map(a=>a.finished.catch(()=>{})));
        el.scrollIntoView({block:'center'});})()`);
      const action = mobile ? 44 : 36;
      const minimum = 140 + (optional ? 2 : 1) * (action + 6);
      for (const width of [null, ...(mobile ? [] : [350]), minimum, minimum - 1]) {
        await js(`document.querySelector('${editor}').style.width='${width ? width + 'px' : ''}'`);
        const area = await box(editor), select = await box('.account-picker .control-select'), add = await box('.pool-add');
        const hasUnlink = await js('!!document.querySelector(".account-picker .icon-only")');
        assert.equal(hasUnlink, optional, 'only optional accounts may be unlinked');
        const first = optional ? await box('.account-picker .icon-only') : add;
        const context = `${section} ${mobile ? 'mobile' : 'desktop'} ${area.width}px`;
        near(area.left, select.left, context + ': selector touches start');
        near(area.right, add.right, context + ': add touches end');
        if (optional) {
          near(add.left - first.right, 6, context + ': action gap');
          near(first.top + first.height / 2, add.top + add.height / 2, context + ': actions aligned');
        }
        if (width === minimum - 1) {
          near(select.right, area.right, context + ': stacked selector spans all tracks');
          assert.ok(first.top >= select.bottom, context + ': actions below selector');
        } else {
          near(first.left - select.right, 6, context + ': selector and actions adjacent');
          near(select.top + select.height / 2, add.top + add.height / 2, context + ': one aligned line');
          assert.ok(select.width >= 139.99, context + ': readable selector');
        }
        assert.ok(area.x >= 0 && area.right <= (mobile ? 390 : 1100), context + ': controls in viewport');
        await js(`document.querySelector('.pool-add').click()`);
        const backup = await box('.pool-field > .pool-select');
        near(backup.left, area.left, context + ': backup starts at editor edge');
        near(backup.right, area.right, context + ': backup spans full row');
        // The centered dialog can move when the new row changes its height.
        assert.ok(backup.top >= (await box('.pool-add')).bottom, context + ': backup on its own row');
        await js(`document.querySelector('.pool-add').click()`);
        if (process.env.ARTIFACTS_DIR && (width === null || width === 350 || (section === 'search' && width < minimum))) {
          const {x,y,width:w,height} = await box(width === 350 ? editor : '.set-row:has(> .pool-editor)');
          const shot = await send('Page.captureScreenshot',{format:'png',clip:{x,y,width:w,height,scale:1}});
          await writeArtifact(`${section}-${mobile?'mobile':'desktop'}-${width ?? 'native'}.png`,Buffer.from(shot.data,'base64'));
        }
      }
      assert.ok(await js('document.documentElement.scrollWidth <= innerWidth'), 'no horizontal overflow: ' + section);
    }
  }
});
console.log('Extension single accounts: three real editors, inline and right-aligned wrapped actions, full-width backup picker passed.');
