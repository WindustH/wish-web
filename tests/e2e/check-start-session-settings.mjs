import assert from "node:assert/strict";
import { access, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { browserSession } from "../frontend/browserFixture.mjs";
import { writeArtifact, writeScreenshot } from "../artifacts.mjs";

const [base, viewport, tmp, swap] = process.argv.slice(2);
assert.equal(new URL(base).hostname, "127.0.0.1");
const width = Number(viewport),
  mobile = width === 390;
const initialText = mobile ? "MOBILE-FIRST" : "DESKTOP-FIRST";
const title = "设置",
  instructions = "附加系统提示词";
const q = (selector) => `document.querySelector(${JSON.stringify(selector)})`;
const editor = ".composer-input";
const dialog = '.start-session-settings[role="dialog"]';
const newField = `${dialog} textarea[aria-label="${instructions}"]`;
const previousField = ".session-instructions-editor textarea";
const A = "SESSION-A: 保留内容\nsecond line",
  B = "SESSION-B: later only";
await browserSession(undefined, async (b) => {
  await b.send("Emulation.setDeviceMetricsOverride", {
    width,
    height: 844,
    deviceScaleFactor: 1,
    mobile,
  });
  if (mobile)
    await b.send("Emulation.setTouchEmulationEnabled", { enabled: true });
  await b.send("Page.addScriptToEvaluateOnNewDocument", {
    source: `(() => {
    const fetchReal = window.fetch.bind(window);
    window.__nativeFetch = fetchReal; window.__wire = []; window.__apiCalls = [];
    window.fetch = async (input, init) => {
      const path = new URL(String(input), location.href).pathname;
      const method = init?.method?.toUpperCase() ?? 'GET';
      if (path.startsWith('/api/')) window.__apiCalls.push({path, method, contract: new Headers(init.headers).get('x-wish-api-contract')});
      if (['POST','PATCH'].includes(method) && path.startsWith('/api/sessions')) {
        window.__wire.push({path, method, body: typeof init.body==='string' ? JSON.parse(init.body) : null, revision: new Headers(init.headers).get('if-match')});
      }
      const response = await fetchReal(input, init);
      if (window.__dropFirstCreate && method === 'POST' && path === '/api/sessions' && response.ok) {
        window.__dropFirstCreate = false;
        await response.clone().json();
        throw new TypeError('Fixture lost the successful response');
      }
      return response;
    };
  })()`,
  });
  await b.send("Page.navigate", { url: base + "/#/new" });
  await b.until(`!!${q(editor)}`, "new conversation composer");
  assert.deepEqual((await b.js('__apiCalls'))[0], {path: '/api/version', method: 'GET', contract: '5'});
  async function tap(selector) {
    if (!mobile) return b.click(selector);
    const point = await b.js(
      `(() => {const e=${q(selector)},r=e.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()`,
    );
    await b.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [point],
    });
    await new Promise(resolve => setTimeout(resolve, 70));
    await b.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
  }
  async function textButton(label, area = dialog) {
    const token = "data-test-settings-action";
    await b.until(
      `(() => {for(const e of document.querySelectorAll(${JSON.stringify(area + " button")})) {
      if(e.textContent.trim()!==${JSON.stringify(label)} || e.disabled) continue;
      const r=e.getBoundingClientRect(), hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
      if(e.contains(hit)) {e.setAttribute('${token}','');return true;}
    }return false;})()`,
      "available action: " + label,
    );
    await tap(`${area} button[${token}]`);
    await b.js(
      `document.querySelector('[${token}]')?.removeAttribute('${token}')`,
    );
  }
  async function openSettings() {
    const plus = ".composer-start .composer-menu";
    assert.ok(await b.js(`(() => {
      const a=${q(plus)}.getBoundingClientRect(), b=${q('.composer-start .send-btn')}.getBoundingClientRect();
      return a.right<b.left && Math.abs(a.y+a.height/2-b.y-b.height/2)<1 && ${q(editor)}.getBoundingClientRect().bottom<=a.top;
    })()`), "plus and send are on one row below the draft");
    await tap(plus);
    const menu = '.menu-pop[role="menu"]';
    await b.until(`!!${q(menu)}`, "attachment + menu opens");
    const item = await b.js(
      `(() => {const e=[...document.querySelectorAll('${menu} [role="menuitem"]')].find(e=>e.textContent.trim()===${JSON.stringify(title)});e?.setAttribute('data-test-session-settings','');return !!e;})()`,
    );
    assert.ok(item);
    await tap("[data-test-session-settings]");
    await b.until(`!${q(menu)}`, "menu relinquishes focus before dialog");
    await b.until(
      `!!${q(newField)}`,
      "same settings editor, not a new conversation or global settings",
    );
    assert.equal(await b.js(`location.hash`), "#/new");
    assert.ok(
      await b.js(
        `(() => {const r=${q(dialog)}.getBoundingClientRect();return r.left>=0 && r.right<=innerWidth+1;})()`,
      ),
    );
  }
  async function setField(selector, text) {
    await b.js(`(() => {const e=${q(selector)};e.focus();e.select();})()`);
    if (text) await b.send("Input.insertText", { text });
    else {
      await b.send("Input.dispatchKeyEvent", {
        type: "keyDown",
        key: "Backspace",
        code: "Backspace",
        windowsVirtualKeyCode: 8,
      });
      await b.send("Input.dispatchKeyEvent", {
        type: "keyUp",
        key: "Backspace",
        code: "Backspace",
        windowsVirtualKeyCode: 8,
      });
    }
    await b.until(
      `${q(selector)}?.value===${JSON.stringify(text)}`,
      "typed field value",
    );
  }
  async function enter(text) {
    await b.js(`${q(editor)}.focus()`);
    await b.send("Input.insertText", { text });
    await b.until(
      `${q(editor)}?.textContent.includes(${JSON.stringify(text)})`,
      "composer entered native text",
    );
  }
  async function submit(marker) {
    const send = ".composer .send-btn:not(.stop):enabled";
    await b.until(`!!${q(send)}`, "composer ready to send");
    await tap(send);
    if (marker)
      await b.until(
        `!!${q('.work-readout[data-activity="completed"]')} && ${q(".chatlog")}?.textContent.includes(${JSON.stringify(marker)})`,
        "real model call completed for " + marker,
      );
  }
  const closeDialog = () => b.until(`!${q(dialog)}`, "settings dialog closed");
  await enter(initialText);
  await openSettings();
  assert.equal(await b.js(`${q(newField)}.value`), "GLOBAL-SESSION-DEFAULT");
  await setField(newField, "DO NOT APPLY");
  await textButton("取消");
  await closeDialog();
  assert.equal(
    await b.js(`${q(editor)}.textContent`),
    initialText,
    "cancel leaves composer text untouched",
  );
  assert.equal(
    await b.js(`__wire.length`),
    0,
    "opening, editing and cancelling do not create or send",
  );
  await openSettings();
  assert.equal(
    await b.js(`${q(newField)}.value`),
    "GLOBAL-SESSION-DEFAULT",
    "cancel leaves the prior one-off settings unchanged",
  );
  if (mobile) {
    await setField(newField, "");
    await b.until(`${q(newField)}?.value === ""`, "touch clears the one-off instructions");
    await textButton("应用");
    await closeDialog();
    assert.equal(await b.js(`__wire.length`), 0);
    await submit(initialText);
    if (swap) {
      await enter('DRAFT-MUST-NOT-BE-SENT');
      await b.js(`window.dispatchEvent(new PageTransitionEvent('pagehide', {persisted:true})); window.__apiCalls.length=0`);
      await writeFile(resolve(tmp, 'armed'), 'ok');
      await b.until('!document.querySelector(".connection-workspace") || document.querySelector(".connection-workspace").inert', 'paused active tab freezes workspace');
      for (let i=0; i<200; i++) {
        if (await access(resolve(tmp, 'switched')).then(() => true, () => false)) break;
        await new Promise(resolve => setTimeout(resolve, 50));
      }
      await access(resolve(tmp, 'switched'));
      await b.js(`window.dispatchEvent(new PageTransitionEvent('pageshow', {persisted:true}))`);
      await b.until(`!!${q('[data-testid="connection-contract"]')} && !${q(editor)}`, 'old Core blocks restored tab before business');
      await b.js(`window.dispatchEvent(new Event('online'))`);
      // Long enough to outlast the first SSE backoff if a legacy timer survived the switch.
      await new Promise(resolve => setTimeout(resolve, 1800));
      assert.deepEqual(await b.js('__apiCalls'), [{path: '/api/version', method: 'GET', contract: '5'}]);
      assert.ok(await b.js(`document.querySelector('.connection-pairing-status').textContent.includes('更新网页')`));
      console.log('cached active tab + true old Core: only one handshake, no reads/writes/SSE or automatic retries');
    }

  } else {
    await setField(newField, A);
    await textButton("串行");
    await b.js(`document.querySelector('[data-setting="builtin"]').scrollIntoView({block:"center"})`);
    await tap('[data-setting="builtin"]');
    const tool = '[data-tool="ask_user"] button[role="combobox"]';
    await b.until(`!!${q(tool)}`, "existing built-in capability picker reused");
    await tap(tool);
    await b.until(
      `!!document.querySelector('[role="option"]')`,
      "tool delivery choices are selectable",
    );
    const option = await b.js(
      `(() => {const e=[...document.querySelectorAll('[role="option"]')].find(e=>e.textContent.trim()==='工具');e?.setAttribute('data-test-tool','');return !!e;})()`,
    );
    assert.ok(option);
    await tap("[data-test-tool]");
    await b.send("Input.dispatchKeyEvent", {
      type: "keyDown",
      key: "Escape",
      code: "Escape",
      windowsVirtualKeyCode: 27,
    });
    await b.send("Input.dispatchKeyEvent", {
      type: "keyUp",
      key: "Escape",
      code: "Escape",
      windowsVirtualKeyCode: 27,
    });
    await b.until(
      `!${q('[data-tool="ask_user"]')} && !!${q(newField)}`,
      "back from tools without closing the parent",
    );
    await writeScreenshot(b.send, "settings-desktop.png");
    await textButton("应用");
    await closeDialog();
    assert.equal(await b.js(`__wire.length`), 0);
    await b.js(
      `(() => {const e=${q(editor)};e.focus();const sel=getSelection();sel.collapse(e,e.childNodes.length);const data=new DataTransfer();data.items.add(new File(['fixture attachment text'], 'review.txt', {type:'text/plain'}));e.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:data}));})()`,
    );
    await b.until(
      `!!${q(".composer-input [data-attachment-token]")} && ${q(editor)}.textContent.includes('DESKTOP-FIRST')`,
      "draft contains the real file attachment and text",
    );
    await b.js("window.__dropFirstCreate = true");
    await submit();
    const recovery = ".toast:has(.toast-copy)";
    await b.until(
      `[...document.querySelectorAll(${JSON.stringify(recovery)})].some(el=>el.textContent.includes('重试发送'))`,
      "lost initial receipt leaves recoverable draft",
    );
    await textButton("重试发送", recovery);
    await b.until(
      `!!${q('.work-readout[data-activity="completed"]')}`,
      "exact retry reaches the original session",
    );
    const sid = await b.js('location.hash.split("/")[2]');
    assert.ok(sid);
    await b.js(`location.hash=${JSON.stringify("#/s/" + sid + "/settings")}`);
    await b.until(
      `${q(previousField)}?.value===${JSON.stringify(A)}`,
      "existing session shows authoritative instructions",
    );
    await setField(previousField, B);
    const changed = await b.js(
      `(async()=>{const p=${JSON.stringify("/api/sessions/" + sid)}, response=await __nativeFetch(p,{headers:{'x-wish-api-contract':'5'}}), s=await response.json();const latest=await __nativeFetch(p,{method:'PATCH',headers:{'x-wish-api-contract':'5','content-type':'application/json','if-match':String(s.session.revision)},body:JSON.stringify({custom_instructions:'CONCURRENT-EDIT'})});return latest.status;})()`,
    );
    assert.equal(changed, 200, "a parallel client changed the stored revision");
    await textButton("保存提示词", ".session-instructions-editor");
    await b.until(
      `${q(".instruction-conflict")}?.textContent.includes('CONCURRENT-EDIT')`,
      "stale revision asks for review",
    );
    assert.equal(
      await b.js(`${q(previousField)}.value`),
      B,
      "conflict does not wipe the draft",
    );
    await textButton("继续使用我的草稿", ".session-instructions-editor");
    await textButton("保存提示词", ".session-instructions-editor");
    await b.until(
      `!!${q(".session-instructions-editor button.primary:disabled")}`,
      "updated instructions save safely",
    );
    await writeScreenshot(b.send, "settings-existing.png");
    await b.js(`location.hash=${JSON.stringify("#/s/" + sid)}`);
    await enter("DESKTOP-EDITED");
    await submit("DESKTOP-EDITED");
    await b.js(`location.hash=${JSON.stringify("#/s/" + sid + "/settings")}`);
    await b.until(
      `${q(previousField)}?.value===${JSON.stringify(B)}`,
      "latest instructions preserved on reopening",
    );
    await setField(previousField, "");
    await textButton("保存提示词", ".session-instructions-editor");
    await b.until(
      `!!${q(".session-instructions-editor button.primary:disabled")}`,
      "cleared instructions saved",
    );
    await b.js(`location.hash=${JSON.stringify("#/s/" + sid)}`);
    await enter("DESKTOP-CLEARED");
    await submit("DESKTOP-CLEARED");
    await b.js(`location.hash='#/new'`);
    await b.until(
      `!!${q(".composer-start " + editor)}`,
      "a fresh conversation draft",
    );
    await enter("DESKTOP-NEXT");
    await openSettings();
    assert.equal(
      await b.js(`${q(newField)}.value`),
      "GLOBAL-SESSION-DEFAULT",
      "next conversation has no previous override",
    );
    await textButton("取消");
    await closeDialog();
    await submit("DESKTOP-NEXT");
  }
  const requests = await b.js("__wire");
  await writeFile(resolve(tmp, "wire.json"), JSON.stringify(requests, null, 2));
  await writeArtifact("settings-wire.json", JSON.stringify(requests, null, 2));
});
