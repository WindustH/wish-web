// Exercise login, reload and account switching against two credentials on the same endpoint.
import assert from "node:assert/strict";
import { browserFixture } from "./browserFixture.mjs";

const html = `<!doctype html><div id="app"></div><script type="module">
import {createApp,h} from 'vue';
import '/src/styles/tokens.css';
import '/src/styles/base.css';
import '/src/styles/components.css';
import ConnectView from '/src/features/connection/ConnectView.vue';
import {registerBrowserPlatform} from '/src/platform/browser/index.ts';
import {platform} from '/src/platform/index.ts';
import {applyConnection,isSignedOut,signOut} from '/src/core/connection.ts';
import {generateKey,deleteKey,getKey,withStoredKey} from '/src/features/connection/sshKeys.ts';
import {rememberAccount,forgetAccount} from '/src/core/connectionAccounts.ts';
import {authHeaders} from '/src/core/api/client.ts';
import {readCached,writeCached} from '/src/core/util/responseCache.ts';
registerBrowserPlatform({namespace:'test-accounts',version:1});
const store=platform('storage');
if(!store.get('initialized')){store.set('initialized','1');store.set('connection.signedOut','1')}
await applyConnection();
createApp(isSignedOut()?ConnectView:{render:()=>h('button',{id:'leave',onClick:signOut},'Leave')}).mount('#app');
window.fixture={readCached,writeCached,authHeaders,generateKey,deleteKey,getKey,withStoredKey,rememberAccount,forgetAccount,store};
</script>`;
await browserFixture(
  html,
  async ({ js, until, send, click: pointerClick }) => {
    const click = (selector) =>
      js("document.querySelector(" + JSON.stringify(selector) + ").click()");
    async function login(name, token) {
      await until("!!document.querySelector('.token-toggle')","account form ready");
      assert.ok(await js("!!document.querySelector('.connection-editor.compact > .modal-body .modal-flow-title')"), "desktop uses compact form");
      assert.equal(await js("document.querySelector('.token-toggle').getAttribute('aria-expanded')"),"false");
      await click(".token-toggle");
      await until(
        '!!document.querySelector("#server-account-form input[type=password]")',
        "manual form",
      );
      await js(
        `(()=>{const inputs=document.querySelectorAll('#server-account-form input');for(const [i,value] of [${JSON.stringify(name)},location.origin,${JSON.stringify(token)}].entries()){inputs[i].value=value;inputs[i].dispatchEvent(new Event('input',{bubbles:true}))}document.querySelector('.connection-editor .connect-submit').click()})()`,
      );
      await until('!!document.querySelector("#leave")', "login completed");
    }
    async function leave() {
      await click("#leave");
      await until(
        '!!document.querySelector(".account-login")',
        "saved accounts visible after logout",
      );
    }
    await until("!!document.querySelector('.add-account')", "empty chooser");
    assert.deepEqual(await js(`(async()=>{
      const f=fixture,key=await f.generateKey('Fixture');
      const login={method:'ssh',identity:key.id,apiPort:9780,token:'',fingerprint:'',address:'host1'};
      const blocked=()=>f.deleteKey(key.id).then(()=>false,()=>true);
      let first; await f.withStoredKey(key.id,()=>{first=f.rememberAccount(login,'One')});
      const second=f.rememberAccount({...login,address:'host2'},'Two');
      const both=await blocked();f.forgetAccount(first.id);const one=await blocked();
      f.store.set('ssh.connected','1');f.store.set('ssh.identity',key.id);f.forgetAccount(second.id);
      const active=await blocked();f.store.remove('ssh.connected');f.store.remove('ssh.identity');f.store.remove('connection.activeAccount');
      const selected=await f.deleteKey(key.id,key.id).then(()=>false,()=>true);
      await f.deleteKey(key.id);
      return [both,one,active,selected,!await f.getKey(key.id)];
    })()`),[true,true,true,true,true]);
    await click(".add-account");
    await login("Work", "work-token");
    await js("fixture.writeCached('shared-id','work data')");
    await leave();
    await click(".add-account");
    await login("Personal", "personal-token");
    assert.equal(
      await js("(async()=>await fixture.readCached('shared-id')??null)()"),
      null,
    );
    await js("fixture.writeCached('shared-id','personal data')");
    await leave();
    assert.deepEqual(
      await js(
        "Array.from(document.querySelectorAll('.account-text strong'),el=>el.textContent)",
      ),
      ["Personal", "Work"],
    );
    await send("Emulation.setDeviceMetricsOverride",{width:1100,height:800,deviceScaleFactor:1,mobile:false});
    await until("(()=>{const [a,b,c]=[...document.querySelector('.account-list').children].map(e=>e.getBoundingClientRect());return a.top===c.top && b.left>a.left})()", "desktop grid");
    await send("Emulation.setDeviceMetricsOverride",{width:360,height:740,deviceScaleFactor:1,mobile:false});
    assert.equal(
      await js(
        "(()=>{const [a,b,c]=[...document.querySelector('.account-list').children].map(el=>el.getBoundingClientRect());return a.top===b.top && c.top>b.top && a.left===c.left && Math.abs(a.height-c.height)<1})()",
      ),
      true,
      "two columns with add in the next available cell",
    );
    const spacing = await js("(()=>{const header=document.querySelector('.account-header').getBoundingClientRect();const grid=document.querySelector('.account-list').getBoundingClientRect();return [header.top-document.querySelector('.account-chooser').getBoundingClientRect().top,grid.top-header.bottom]})()");
    assert.deepEqual(spacing,[8,12],"mobile account header sits directly below safe area");
    await pointerClick(".account-more");
    await until("!!document.querySelector('.menu-item:not(.menu-danger)')","edit action");
    await pointerClick(".menu-item:not(.menu-danger)");
    await until("!!document.querySelector('#server-account-form input')","edit form");
    assert.ok(await js("!!document.querySelector('.connection-editor.modal-page .modal-head > button')"), "mobile edit has a page back button");
    assert.equal(await js("document.querySelector('.token-toggle').getAttribute('aria-expanded')"),"true", "existing credential available to edit");
    await js("(()=>{const el=document.querySelector('#server-account-form input');el.value='Private';el.dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('.connect-submit').click()})()");
    await until("!document.querySelector('.connection-editor') && document.querySelector('.account-text strong').textContent==='Private'","renamed without login");
    for (const [name, token, text] of [
      ["Work", "work-token", "work data"],
      ["Private", "personal-token", "personal data"],
    ]) {
      await js(
        `Array.from(document.querySelectorAll('.account-login')).find(el=>el.querySelector('strong').textContent===${JSON.stringify(name)}).click()`,
      );
      await until(
        '!!document.querySelector("#leave")',
        "one-click reauthentication",
      );
      assert.equal(
        await js("fixture.authHeaders().authorization"),
        "Bearer " + token,
      );
      assert.equal(await js("fixture.readCached('shared-id')"), text);
      await leave();
    }
    await pointerClick(".account-more");
    await until("!!document.querySelector('.menu-danger')", "account menu");
    await pointerClick(".menu-danger");
    await until(
      "!!document.querySelector('[role=dialog] .danger')",
      "confirm removal",
    );
    await click("[role=dialog] .danger");
    assert.equal(
      await js("document.querySelectorAll('.account-login').length"),
      1,
    );
    console.log(
      "Account cards: two logins, isolated caches across reloads, one-click switching and removal passed",
    );
  },
  {
    middleware(req, res, next) {
      if (req.url?.split("?")[0] === "/api/version") {
        res.setHeader("content-type", "application/json");
        res.statusCode = [
          "Bearer work-token",
          "Bearer personal-token",
        ].includes(req.headers.authorization)
          ? 200
          : 401;
        res.end(JSON.stringify({ name: "wish", api_contract: 5 }));
      } else next();
    },
  },
);
