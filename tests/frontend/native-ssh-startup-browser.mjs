import assert from 'node:assert/strict';
import { browserFixture } from './browserFixture.mjs';

// Mount the actual root pairing screen. The native restore deliberately ignores abort
// and returns late; neither its success nor an online event may reselect that account.
const html = `<html><meta name="viewport" content="width=device-width,initial-scale=1"><body><div id="app"></div><script type="module">
import {createApp} from 'vue';
import {createMemoryHistory,createRouter} from 'vue-router';
import App from '/src/App.vue';
import {pairing} from '/src/core/api/pairing.ts';
import {installConnectionLifecycle} from '/src/features/connection/connectionLifecycle.ts';
import {registerBrowserPlatform} from '/src/platform/browser/index.ts';
import {platform} from '/src/platform/index.ts';
registerBrowserPlatform({namespace:'startup-fixture',version:1});
const store=platform('storage');
if (!store.get('connection.accounts')) {
  const account={id:'a',scope:'account:a',name:'Original',method:'ssh',address:'test.local',apiPort:9780,token:'',identity:'',fingerprint:'trusted'};
  store.set('connection.accounts',JSON.stringify([account,{...account,id:'b',scope:'account:b',name:'Other',method:'http',address:'https://other.invalid/api'}]));
  store.set('connection.activeAccount','a');store.set('ssh.connected','1');store.set('ssh.address',account.address);
}
let finish,fail,logout,signal;let attempts=0;
window.__TAURI_INTERNALS__={invoke:async(cmd)=>{
  if(cmd==='native_session')return null;
  if(cmd==='native_logout')return new Promise(resolve=>logout=resolve);
  if(cmd==='native_http')return location.origin+'/other/api';
  throw Error('Unexpected transport: '+cmd);
}};
async function restore(s){signal=s;attempts++;return new Promise((ok,no)=>{finish=()=>ok(location.origin+'/stale/api');fail=no;});}
const router=createRouter({history:createMemoryHistory(),routes:[{path:'/',redirect:'/sessions'},{path:'/sessions',name:'sessions',component:{render:()=>null}}]});
const lifecycle=installConnectionLifecycle(restore);
createApp(App,{retryConnection:lifecycle.retry}).use(router).mount('#app');
window.fixture={store,finish:()=>finish(),fail:()=>fail(Error('offline')),release:()=>logout(),get closing(){return !!logout},get aborted(){return signal?.aborted},get status(){return pairing.value.status},get attempts(){return attempts}};
</script></body></html>`;
let staleProbes=0;
await browserFixture(html,async({js,until,click,send})=>{
  await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  const switcher='.connection-pairing-status .ghost';
  await until(`fixture.attempts===1 && document.querySelector('${switcher}')?.textContent.includes('切换账户')`,'switch is visible before a failure');
  await js('fixture.fail()');
  await until("fixture.status==='error' && !!document.querySelector('.connection-pairing-status [role=alert]')",'retryable failure');
  await click('.connection-pairing-status button:not(.ghost)');
  await until(`fixture.attempts===2 && !document.querySelector('.connection-pairing-status [role=alert]') && !!document.querySelector('${switcher}')`,'switch remains available during retry');
  await click(switcher);
  await until('fixture.closing && fixture.aborted','switch cancels unfinished handshake without confirmation');
  await js('fixture.finish();window.dispatchEvent(new Event("online"))');
  assert.deepEqual(await js('[fixture.status,fixture.attempts]'),['signed-out',2]);
  await js('fixture.release()');
  await until("document.querySelectorAll('.account-login').length===2",'both saved accounts available after disconnect');
  await click('.saved-account:nth-child(2) .account-login');
  await until("window.fixture?.store.get('connection.activeAccount')==='b' && fixture.status==='ready'",'new account authenticated');
  assert.equal(staleProbes,0,'superseded bridge never probed');
}, {middleware(req,res,next){
  if(req.url?.startsWith('/stale/api/'))staleProbes++;
  if(req.url==='/other/api/version'){res.setHeader('content-type','application/json');return res.end(JSON.stringify({name:'wish',api_contract:5}));}
  if(req.url?.startsWith('/other/api/')){res.statusCode=503;return res.end();}
  next();
}});
