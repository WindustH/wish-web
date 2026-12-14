import assert from 'node:assert/strict';
import { browserFixture } from './browserFixture.mjs';

const html = String.raw`<!doctype html><html><body><script type="module">
// Importing the state before registering platform adapters mirrors main.ts.
import {sessions} from '/src/core/state/sessionsSlice.ts';
import {registerBrowserPlatform} from '/src/platform/browser/index.ts';
import {use} from '/src/platform/index.ts';
import {createBrowserResponseCache} from '/src/platform/browser/responseCache.ts';
import * as coreCache from '/src/core/util/responseCache.ts';
import {browserFs} from '/src/platform/browser/fs.ts';
import {browserNotify} from '/src/platform/browser/notify.ts';
localStorage.setItem('audit-platform.v1.list.folder','folder_saved');
const before=sessions.folder.value;
registerBrowserPlatform({namespace:'audit-platform',version:1});
sessions.hydrate();
window.fixture={sessions,before,use,coreCache,createBrowserResponseCache,cache:createBrowserResponseCache('audit-cache'),browserFs,browserNotify};
</script></body></html>`;

await browserFixture(html, async ({js,exceptions,send}) => {
  await send('Page.bringToFront');
  assert.equal(await js('fixture.before'), null);
  assert.equal(await js('fixture.sessions.folder.value'), 'folder_saved', 'startup restores after adapter registration');
  await js('fixture.sessions.hydrate()');
  assert.equal(await js('fixture.sessions.folder.value'), 'folder_saved');
  console.log('hydration passed');

  assert.equal(await js(`(async()=>{
    await fixture.cache.write('account',{name:'old account'});
    const original=IDBObjectStore.prototype.clear;let committed=false;
    IDBObjectStore.prototype.clear=function(){this.transaction.addEventListener('complete',()=>{committed=true});return original.call(this)};
    try { await fixture.cache.clear();return committed && await fixture.cache.read('account')===undefined; }
    finally {IDBObjectStore.prototype.clear=original;}
  })()`),true,'cache clear resolves after transaction commit');
  console.log('cache commit passed');
  assert.equal(await js(`(async()=>{
    const original=IDBObjectStore.prototype.clear;
    IDBObjectStore.prototype.clear=function(){const result=original.call(this);this.transaction.abort();return result};
    try {await fixture.cache.clear();return false;} catch {return true;}
    finally {IDBObjectStore.prototype.clear=original;}
  })()`),true,'failed cache deletion must be visible to sign-out');
  console.log('cache abort passed');
  assert.equal(await js(`(async()=>{
    const cache=fixture.createBrowserResponseCache('audit-retry'),original=IDBFactory.prototype.open;
    IDBFactory.prototype.open=()=>{throw new Error('temporarily unavailable')};
    await cache.read('key');IDBFactory.prototype.open=original;
    await cache.write('key','recovered');return await cache.read('key');
  })()`),'recovered','failed IndexedDB initialization can retry');
  console.log('cache retry passed');

  assert.equal(await js(`(async()=>{
    const click=HTMLInputElement.prototype.click;
    HTMLInputElement.prototype.click=function(){window.picker=this};
    try {const picked=fixture.browserFs.pickFiles();window.dispatchEvent(new Event('focus'));const files=await picked;return files.length===0&&!picker.isConnected;}
    finally {HTMLInputElement.prototype.click=click;}
  })()`),true,'legacy picker cancellation resolves and removes its input');
  console.log('picker cancel passed');
  assert.equal(await js(`(async()=>{
    const click=HTMLInputElement.prototype.click;
    HTMLInputElement.prototype.click=function(){window.picker=this};
    try {const picked=fixture.browserFs.pickFiles();window.dispatchEvent(new Event('focus'));
      const files=new DataTransfer();files.items.add(new File(['hello'],'hello.txt',{type:'text/plain'}));picker.files=files.files;picker.dispatchEvent(new Event('change'));
      const result=await picked;return result.length===1&&result[0].name==='hello.txt'&&new TextDecoder().decode(await result[0].read())==='hello';}
    finally {HTMLInputElement.prototype.click=click;}
  })()`),true,'file change wins over the cancellation fallback');

  assert.equal(await js(`(async()=>{
    const original=window.Notification,sw=Object.getOwnPropertyDescriptor(navigator,'serviceWorker');let shown=0;
    window.Notification=class {static permission='granted';constructor(){throw new TypeError('Illegal constructor')}};
    Object.defineProperty(navigator,'serviceWorker',{configurable:true,value:{getRegistration:async()=>({active:{},showNotification:async()=>{shown++}})}});
    try {return await fixture.browserNotify.show({title:'Run finished'})&&shown===1;}
    finally {window.Notification=original;if(sw)Object.defineProperty(navigator,'serviceWorker',sw);else delete navigator.serviceWorker;}
  })()`),true,'Android notifications use the service worker, not the illegal constructor');

  assert.equal(await js(`(async()=>{
    let resolveRead,resolveClear,writes=0,cleared=false;
    fixture.use('responseCache',{read:()=>new Promise(r=>resolveRead=r),write:async()=>{writes++},clear:()=>new Promise(r=>resolveClear=r)});
    const pending=fixture.coreCache.readCached('late');
    const clear=fixture.coreCache.clearCached({suspend:true}).then(()=>{cleared=true});
    await Promise.resolve();if(cleared)return false;
    resolveRead({value:'old account',at:Date.now()});resolveClear();await clear;
    fixture.coreCache.writeCached('late','stale network response');
    return await pending===undefined&&writes===0;
  })()`),true,'connection changes reject late reads and writes while awaiting durable clearing');
  assert.deepEqual(exceptions,[]);
  console.log('Platform lifecycle: hydration, committed cache clearing/retry, picker cancellation, SW notifications, stale account responses passed');
});
