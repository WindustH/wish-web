import assert from 'node:assert/strict';
import { browserFixture } from './browserFixture.mjs';

const html = `<div id="app"></div><a id="docs" href="https://example.com/docs" target="_blank">Docs</a><script type="module">
import {createApp,h,ref} from 'vue';
import {TooltipProvider} from 'reka-ui';
import SubscriptionSignIn from '/src/features/providers/SubscriptionSignIn.vue';
import {setAccessToken} from '/src/core/api/client.ts';
import {installExternalLinks} from '/src/platform/native.ts';
import {registerBrowserPlatform} from '/src/platform/browser/index.ts';
import {use} from '/src/platform/index.ts';
registerBrowserPlatform({namespace:'oauth-test',version:1});
const kind=ref('google'), provider=ref('account:sample');
const f=window.fixture={kind,provider,opens:[],starts:0,checks:0,completed:0,popups:[],clipboard:[],status:'pending',response:200};
use('clipboard',{writeText:async text=>f.clipboard.push(text)});
setAccessToken('test-token');
f.relays=[];f.stopped=[];
f.native=window.__TAURI_INTERNALS__={transformCallback:()=>42,invoke:async(cmd,args)=>{
 if(cmd==='start_oauth_callback_relay'){f.relays.push(args);return f.relayAvailable!==false}
 if(cmd==='stop_oauth_callback_relay'){f.stopped.push(args.id);return}
 if(cmd!=='open_external_url')throw Error(cmd);f.opens.push(args.url)}};
window.open=()=>{const tab={opener:123,closed:false,location:{href:''},close(){this.closed=true}};f.popups.push(tab);return tab};
installExternalLinks(e=>{throw e});
let hidden=false;
Object.defineProperty(document,'hidden',{get:()=>hidden});
f.background=(value)=>{hidden=value;document.dispatchEvent(new Event('visibilitychange'))};
window.fetch=async(input,opts)=>{
 const path=new URL(input).pathname;
 if(path.endsWith('/complete')){
   f.callback=JSON.parse(opts.body).callback_url;
   if(f.callbackError)return Response.json({error:f.callbackError},{status:400});
   return Response.json({status:'complete'});
 }
 if(opts.method==='POST'){const n=++f.starts;return Response.json(kind.value==='copilot'?{verification_uri:'https://github.com/login/device',user_code:'WISH-'+n}:{authorization_url:'https://example.com/oauth/'+n})}
 f.checks++;
 if(f.networkFailure){f.networkFailure=false;throw new TypeError('disconnected')}
 if(f.hold){await new Promise((resolve,reject)=>opts.signal.addEventListener('abort',()=>{f.aborted=true;reject(opts.signal.reason)},{once:true}))}
 return Response.json({status:f.status,...f.statusError},{status:f.response});
};
createApp({render:()=>h(TooltipProvider,{},()=>h(SubscriptionSignIn,{kind:kind.value,provider:provider.value,save:async()=>true,onComplete:()=>f.completed++}))}).mount('#app');
</script>`;

await browserFixture(html,async({js,until})=>{
  const click=(selector)=>js(`document.querySelector(${JSON.stringify(selector)}).click()`);
  const primary='.subscription-signin .primary';
  const restart='.subscription-signin button.ghost:not(.copy-btn)';
  const callback='.subscription-signin input';
  await click(primary);
  await until('fixture.opens.length===1','native OAuth opens in the system browser');
  assert.deepEqual(await js('fixture.popups'),[]);
  await click(primary);
  await until('fixture.opens.length===2','reopen');
  assert.equal(await js('fixture.starts'),1);
  await click('.copy-btn');
  assert.equal(await js('fixture.clipboard[0]'),'https://example.com/oauth/1');
  assert.equal(await js('fixture.relays.length'),1,'reopen retains its relay');
  assert.deepEqual(await js('const {id,confirmed,...args}=fixture.relays[0];args'),{apiContract:5,provider:'account:sample',kind:'google',authorizationUrl:'https://example.com/oauth/1',authorization:'Bearer test-token'});
  await click(restart);
  await until('fixture.starts===2 && fixture.opens.length===3','restart issues a fresh authorization URL');
  await until('fixture.stopped.includes(fixture.relays[0].id) && fixture.relays.length===2','restart replaces relay');
  await js(`const box=document.querySelector('${callback}');box.value='http://localhost:51121/auth/callback?code=sample';box.dispatchEvent(new Event('input'));fixture.background(true);fixture.response=503;fixture.background(false)`);
  await until('fixture.checks===1','resume checks status immediately');
  assert.match(await js(`document.querySelector('${callback}').value`),/code=sample/);
  await js("fixture.response=200;fixture.networkFailure=true;window.dispatchEvent(new Event('pageshow'))");
  await until('fixture.checks===2','pageshow retries after 503');
  await js("fixture.hold=true;window.dispatchEvent(new Event('focus'));window.dispatchEvent(new Event('focus'))");
  await until('fixture.checks===3','simultaneous foreground events share a request');
  await js('fixture.background(true)');
  await until('fixture.aborted','background cancels suspended check');
  await js('fixture.hold=false;fixture.background(false)');
  await until('fixture.checks===4','foreground starts a fresh check');
  await click('.subscription-signin input + button');
  await until('fixture.completed===1 && !document.querySelector(".subscription-signin input")','pasted callback finishes once');
  assert.match(await js('fixture.callback'),/localhost:51121/);
  await until('fixture.stopped.includes(fixture.relays[1].id)','successful manual completion releases relay');
  await js("fixture.kind.value='copilot'");await click(primary);
  await until("document.querySelector('.subscription-signin code')?.textContent==='WISH-3'",'device code');
  await click('.subscription-signin code + button');
  assert.equal(await js('fixture.clipboard.at(-1)'),'WISH-3');
  await js("fixture.networkFailure=true;window.dispatchEvent(new Event('focus'))");
  await until('fixture.checks===5','Copilot status network error');
  assert.equal(await js("document.querySelector('.subscription-signin code').textContent"),'WISH-3');
  await js("fixture.background(true);fixture.status='complete';fixture.background(false)");
  await until('fixture.completed===2 && !document.querySelector(".subscription-signin code")','Copilot succeeds on return');
  assert.equal(await js('fixture.relays.length'),2,'device login never starts a loopback listener');
  await js("fixture.relayAvailable=false;fixture.kind.value='chatgpt';fixture.status='pending';fixture.response=403");await click(primary);
  await until('fixture.opens.length===5','Codex external browser');
  assert.equal(await js('!!document.querySelector(".subscription-signin input")'),true,'occupied port preserves manual callback');
  await js("window.dispatchEvent(new Event('focus'))");
  await until('!document.querySelector(".subscription-signin input")','business error ends attempt');
  // A freshly opened native editor can submit the callback left in Chrome after process death.
  await js("document.querySelector('.subscription-signin > button').click()");
  await js(`const recovered=document.querySelector('${callback}');recovered.value='http://localhost:1455/auth/callback?code=restored';recovered.dispatchEvent(new Event('input'))`);
  await click('.subscription-signin input + button');
  await until('fixture.completed===3 && fixture.starts===4','restores an earlier callback without replacing the server grant');
  assert.match(await js('fixture.callback'),/code=restored/);
  await click('#docs');await until("fixture.opens.at(-1)==='https://example.com/docs'",'documentation opens outside the main window');
  assert.equal(await js('fixture.popups.length'),0);
  await js('delete window.__TAURI_INTERNALS__;fixture.response=200');
  await click(primary);await until("fixture.popups[0]?.location.href==='https://example.com/oauth/5'",'ordinary browser uses reserved tab');
  assert.equal(await js('fixture.popups[0].opener'),null);
  await js("window.__TAURI_INTERNALS__=fixture.native;fixture.relayAvailable=true;fixture.status='pending';fixture.provider.value='other'");
  await click(primary);
  await until('fixture.relays.length===4','new native attempt registered');
  const checksBeforeRelay=await js('fixture.checks');
  await js('fixture.background(true);fixture.relays[0].confirmed.onmessage();fixture.relays.at(-1).confirmed.onmessage()');
  assert.equal(await js('fixture.completed'),3,'suspended page defers refresh until foreground');
  await js('fixture.background(false)');
  await until('fixture.completed===4','native acknowledgement finishes the originating attempt on resume');
  assert.equal(await js('fixture.checks'),checksBeforeRelay,'confirmed relay needs no second network round trip');
  await js(`fixture.status='failed';fixture.statusError={error:'New diagnostic',error_code:'login.declined',error_details:null}`);
  await click(primary);
  await until('fixture.starts===7','fresh attempt for status DTO');
  await js("window.dispatchEvent(new Event('focus'))");
  await until('document.querySelector(".subscription-signin [role=status]")?.textContent.includes("授权已被拒绝")','coded 200 failure localized without the prose');
  await js(`fixture.kind.value='google';fixture.status='pending';fixture.statusError=undefined;
    fixture.callbackError={code:'login.account_ineligible',message:'PRIVATE_REASON_HTTP',details:{reasonMessage:'PRIVATE_REASON_HTTP'}}`);
  await click(primary);
  await until('fixture.starts===8 && fixture.opens.at(-1)==="https://example.com/oauth/8"','Google sign-in opens');
  await js(`{const box=document.querySelector('${callback}');box.value='http://localhost:51121/auth/callback?code=ineligible';box.dispatchEvent(new Event('input'))}`);
  await click('.subscription-signin input + button');
  const statusText = 'document.querySelector(".subscription-signin [role=status]")?.textContent';
  await until(`${statusText}?.includes("此 Google 账号无法使用 Antigravity")`,'Google callback 400 is localized');
  assert.equal(await js('document.querySelector("#app").textContent.includes("PRIVATE_REASON_HTTP")'),false);
  await js(`fixture.status='failed';fixture.statusError={error:'PRIVATE_REASON_POLL',error_code:'login.account_ineligible',error_details:{reasonMessage:'PRIVATE_REASON_POLL'}};
    window.dispatchEvent(new Event('focus'))`);
  await until('!document.querySelector(".subscription-signin input")','Google failure status ends the attempt');
  assert.match(await js(statusText),/此 Google 账号无法使用 Antigravity/);
  assert.equal(await js('document.querySelector("#app").textContent.includes("PRIVATE_REASON_POLL")'),false);
  assert.equal(await js('fixture.completed'),4,'neither enrollment response completes sign-in');
  console.log('Subscription sign-in: native/web opening, stale poll cancellation, resume, retry, copy, callback, terminal errors, Google enrollment refusals and device approval passed');
});
