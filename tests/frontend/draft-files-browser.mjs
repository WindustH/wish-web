import assert from "node:assert/strict";
import { browserFixture } from "./browserFixture.mjs";
import { writeScreenshot } from "../artifacts.mjs";

// A real navigation discards all Vue refs and object URLs. No server is involved.
const html = `<!doctype html><html data-theme="dark"><body><style>#app{min-height:100dvh;display:flex;justify-content:center;padding:24px}</style><div id="app"></div><script type="module">
import {createApp, h, ref} from 'vue';
import {TooltipProvider} from 'reka-ui';
import Composer from '/src/domain/chat/Composer.vue';
import {registerBrowserPlatform} from '/src/platform/browser/index.ts';
import {platform,use} from '/src/platform/index.ts';
import {chat} from '/src/core/state/chatSlice.ts';
import {attachmentDraftsFor} from '/src/core/attachments.ts';
import {draftId, draftTokens, readDraftFile} from '/src/core/attachmentDraftStorage.ts';
import {setConnectionScope} from '/src/core/connectionScope.ts';
import '/src/styles/tokens.css';import '/src/styles/base.css';import '/src/styles/components.css';import '/src/styles/features.css';
registerBrowserPlatform({namespace:'draft-files',version:1});
const owner=ref(sessionStorage.slow ? 'busy' : 'new-session'), connection=sessionStorage.scope||'one';
let release,finish;
if(sessionStorage.slow){
 delete sessionStorage.slow;
 const files=platform('draftFiles');
 const wait=new Promise(resolve=>release=resolve);
 use('draftFiles',{...files,async read(key){await wait;return files.read(key)}});
}
setConnectionScope(connection);
const draw=document.createElement('canvas');draw.width=35;draw.height=24;
const ctx=draw.getContext('2d');ctx.fillStyle='#007399';ctx.fillRect(0,0,35,24);
const image=Uint8Array.from(atob(draw.toDataURL().split(',')[1]),c=>c.charCodeAt(0));
const editor=()=>document.querySelector('[contenteditable=true]');
const files=()=>attachmentDraftsFor(owner.value);
const paste=(text='')=>{
 const data=new DataTransfer();
 if(text) data.setData('text/plain',text);
 else {
   data.items.add(new File([image],'test.png',{type:'image/png'}));
   data.items.add(new File(['hello 文本'],'notes.txt',{type:'text/plain'}));
 }
 editor().dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));
};
const nativeFetch=window.fetch;
window.fetch=(input,opts)=>{if(String(input).includes('/api/')){sessionStorage.requests='unexpected';throw Error('Unexpected API call')}return nativeFetch(input,opts)};
let sent=null;
async function sendMessage(text,items){if(owner.value==='busy')return new Promise(resolve=>finish=resolve);sent={text,items};return 'accepted'}
createApp({render:()=>h(TooltipProvider,{},()=>h(Composer,{owner:owner.value,start:true,mobile:false,sendMessage}))}).mount('#app');
window.fixture={nonce:Math.random(),owner,files,image,editor,paste,release,get finish(){return finish},get sent(){return sent},
 tokens:()=>draftTokens(draftId(owner.value)),
 read:token=>readDraftFile(draftId(owner.value),owner.value,token),
 empty:()=>platform('draftFiles').clear(),
 text:()=>chat.getDraft(owner.value)};
</script></body></html>`;

await browserFixture(html, async ({ js, send, until }) => {
  const reload = async () => {
    const nonce = await js("fixture.nonce");
    await send("Page.reload");
    await until(
      `!!window.fixture && fixture.nonce !== ${nonce}`,
      "new document mounted",
    );
  };
  const ready = `fixture.files().length===3 && !document.querySelector('.send-btn').disabled && document.querySelectorAll('.inline-attachment-token').length===3`;
  await js("fixture.editor().focus()");
  await send("Input.insertText", { text: "查看这些附件：" });
  await js("fixture.paste()");
  await until("fixture.files().length===2", "pasted local files");
  await js(`fixture.paste('文'.repeat(1100))`);
  await until(ready, "three draft chips");
  const original = await js("fixture.text()");
  const oldUrl = await js("fixture.files()[0].localUrl");
  const tokens = await js("fixture.tokens()");
  assert.equal(tokens.length, 3);
  await reload();
  await until(ready, "attachments restored after reload");
  assert.equal(await js("fixture.text()"), original);
  assert.notEqual(await js("fixture.files()[0].localUrl"), oldUrl);
  assert.equal(
    await js(
      `(async()=>{const img=new Image();img.src=fixture.files()[0].localUrl;await img.decode();return img.naturalWidth})()`,
    ),
    35,
  );
  assert.equal(
    await js(`new TextDecoder().decode(fixture.files()[1].bytes)`),
    "hello 文本",
  );
  assert.equal(await js(`fixture.files()[2].pastedText`), true);
  assert.equal(
    await js(`fixture.editor().innerText.includes('<image-')`),
    false,
  );
  await writeScreenshot(send, "restored.png");
  await js(`fixture.owner.value='other'`);
  await until(
    "!fixture.text()&&!fixture.files().length&&!fixture.editor().innerText.trim()",
    "different session",
  );
  await js(`fixture.owner.value='new-session';sessionStorage.scope='two'`);
  await reload();
  assert.equal(await js(`fixture.text()`), "");
  assert.deepEqual(await js(`fixture.tokens()`), []);
  // Leaving another session's pending send must not replace the new owner's
  // loading chips with an empty list from the memory cache.
  await js(`sessionStorage.scope='one';sessionStorage.slow='1'`);
  await reload();
  await js("fixture.editor().focus()");
  await send("Input.insertText", { text: "still sending" });
  await js(`document.querySelector('.send-btn').click()`);
  await until("!!fixture.finish", "other session sending");
  await js(`fixture.owner.value='new-session'`);
  await until(
    `fixture.text()===${JSON.stringify(original)}`,
    "return to unloaded session",
  );
  assert.equal(await js(`document.querySelector('.send-btn').disabled`), true);
  assert.equal(
    await js(`document.querySelectorAll('.inline-attachment-token').length`),
    3,
  );
  await js(`fixture.finish('accepted');fixture.release()`);
  await until(ready, "back on original connection");
  await js(
    `document.querySelector('[data-hint="notes.txt"] [data-token-remove]').click()`,
  );
  await until(`fixture.files().length===2`, "removed file");
  assert.equal(await js(`fixture.read('${tokens[1]}').then(Boolean)`), false);
  await reload();
  await until(
    `fixture.files().length===2 && !document.querySelector('.send-btn').disabled`,
    "only kept files restore",
  );
  await js(`document.querySelector('.send-btn').click()`);
  await until(
    "!!fixture.sent && !fixture.text() && !fixture.files().length",
    "send consumes the restored draft",
  );
  assert.equal(
    await js(
      `fixture.sent.items.length===1 && String(new Uint8Array(fixture.sent.items[0].bytes))===String(fixture.image)`,
    ),
    true,
  );
  assert.equal(await js(`fixture.sent.text.includes('文'.repeat(1100))`), true);
  for (const token of tokens)
    assert.equal(await js(`fixture.read('${token}').then(Boolean)`), false);
  await reload();
  assert.deepEqual(await js("[fixture.text(),fixture.tokens()]"), ["", []]);
  await js("fixture.paste()");
  await until("fixture.files().length===2", "second paste");
  await js("fixture.empty()");
  await reload();
  await until(
    `document.querySelectorAll('.inline-attachment-token.unavailable').length===2`,
    "missing files become warnings",
  );
  assert.equal(await js(`document.querySelector('.send-btn').disabled`), true);
  assert.equal(await js("sessionStorage.requests"), undefined);
});
