import assert from "node:assert/strict";
import { browserFixture } from "./browserFixture.mjs";
import { writeScreenshot } from "../artifacts.mjs";
const html = String.raw`<!doctype html><html><meta name="viewport" content="width=device-width,initial-scale=1"><body><div id="app"></div><script type="module">
import {createApp,h,ref,KeepAlive} from 'vue';import {TooltipProvider} from 'reka-ui';
import {createRouter,createMemoryHistory} from 'vue-router';
import StartChat from '/src/features/sessions/StartChat.vue';
import SessionSideQuestion from '/src/features/sessions/SessionSideQuestion.vue';
import SessionCommands from '/src/features/sessions/SessionCommands.vue';
import KeymapEditor from '/src/features/settings/KeymapEditor.vue';
import ShortcutSettings from '/src/features/settings/ShortcutSettings.vue';import Modal from '/src/ui/components/Modal.vue';
import Composer from '/src/domain/chat/Composer.vue';import ChatLog from '/src/features/sessions/ChatLog.vue';
import {accountDialogOpen} from '/src/features/account/accountDialog.ts';
import {notificationsOpen} from '/src/ui/toast.ts';
import {chat} from '/src/core/state/chatSlice.ts';import {shortcuts} from '/src/core/state/shortcutsSlice.ts';
import {installShortcuts} from '/src/features/shell/shortcuts.ts';
import {btwSession,saveBtw} from '/src/domain/chat/btwSessions.ts';
import {registerBrowserPlatform} from '/src/platform/browser/index.ts';import {applyTokens} from '/src/ui/applyTokens.ts';
import {sessionView} from '/src/core/api/projections.ts';
import '/src/domain/settings/settings.css';import '/src/styles/tokens.css';import '/src/styles/base.css';import '/src/styles/components.css';import '/src/styles/features.css';
registerBrowserPlatform({namespace:'command-test',version:1});applyTokens();window.__BUILD_ID__='test';
const side=ref(false), starting=ref(false);const settings=ref(false);const id=ref('one'), mobile=ref(false), composer=ref(), commands=ref(), log=ref();
window.requests=[];window.streams=[];window.uploads=[];window.failSave=false;window.failCatalog=false;
const configs=new Map();function snapshot(id){if(!configs.has(id))configs.set(id,{session:{id,name:id,provider:'alpha',revision:1},status:{config:{model:'shared',reasoning:{effort:'high'}},phase:'Idle',metadata:{},running:false,queue_count:0}});return configs.get(id)}
const providers=['alpha','beta'].map(id=>({id,display_name:id==='alpha'?'Alpha Display':id,enabled:true,models:{shared:{supports_reasoning:true,reasoning_required:true,reasoning_efforts:{low:1,high:2}}}}));
window.fetch=async(input,init={})=>{
 const url=new URL(String(input),location.href);const path=url.pathname;const method=init.method||'GET';requests.push({path,method,body:typeof init.body==='string'?JSON.parse(init.body):null});
 if(path.endsWith('/defaults'))return Response.json({defaults:{cwd:'/tmp',provider:'alpha',model:'shared',tools:{shell:true,skills:true}}});
 if(path.endsWith('/skills')){
   window.skillRoot=url.searchParams.get('cwd');
   return Response.json({skills:[{name:'project-notes',dir:'/work shop/actual-dir',description:'整理笔记',category:'writing',standing:'used'},
    {name:'hidden',description:'hidden',disabled:true,standing:'used'}, {name:'conflict',standing:'conflict'},
    {name:'project-notes',dir:'/work shop/actual-dir',description:'old rules',standing:'shadowed'}]});
 }
 if(path.endsWith('/providers'))return Response.json({items:providers});
 if(path.endsWith('/ask'))return new Response(new ReadableStream({start(controller){streams.push(controller);init.signal?.addEventListener('abort',()=>controller.error(new DOMException('aborted','AbortError')))}}),{headers:{'content-type':'text/event-stream'}});
 if(path.endsWith('/blobs')&&method==='POST'){
   if(failSave)return Response.json({error:{message:'disk full'}},{status:500});
   uploads.push({path,previous:url.searchParams.get('previous_chat'),name:url.searchParams.get('name'),text:await init.body.text()});return Response.json({id:'a'.repeat(64),byte_count:100});
 }
 const match=path.match(/\/sessions\/([^/]+)$/);if(match){const value=snapshot(match[1]);if(method==='PATCH'){const body=JSON.parse(init.body);Object.assign(value.session,{provider:body.provider??value.session.provider,name:body.name??value.session.name,revision:value.session.revision+1});if(body.config)value.status.config=body.config;}return Response.json(value)}
 if(path.endsWith('/history'))return Response.json({items:[],next:null});
 return Response.json({items:[],next:null});
};
installShortcuts({openNewSession(){},openSettings(){},focusSessionSearch:async()=>{},focusChatSearch:async()=>{},canSearchChat:()=>true,sidebarToggle:()=>null});
chat.sessionId.value='one';chat.snapshot.value=sessionView(snapshot('one'));chat.reload=async()=>{};chat.reloadCapabilities=async()=>{};
chat.entries.value=Array.from({length:80},(_,i)=>({kind:i%2?'assistant_message':'user_message',seq:i+1,id:String(i),created_at:0,payload:{content:[{type:'text',text:'Message '+i+'\n\n'+('Testing conversation scroll. '.repeat(25))}]}}));
const router=createRouter({history:createMemoryHistory(),routes:[{path:'/',component:{render:()=>null}},{path:'/stats',component:{render:()=>null}},{path:'/data',component:{render:()=>null}},{path:'/new',name:'new-chat',component:{render:()=>null}},{path:'/account',component:{render:()=>null}},{path:'/settings',component:{render:()=>null}}]});await router.push('/');
createApp({setup(){return()=>h(TooltipProvider,{},()=>starting.value?h(KeepAlive,null,()=>h(StartChat)):h('div',{style:'height:100vh;display:flex;flex-direction:column'},[
 h(Modal,{open:settings.value,title:'Shortcuts',onClose:()=>settings.value=false},()=>h(router.currentRoute.value.query.advanced==='keymap'?KeymapEditor:ShortcutSettings)),
 h(SessionCommands,{ref:commands,skills:{enabled:true,cwd:'/test project'},onSkill:name=>composer.value.mentionSkill(name),onBtw:()=>side.value=true,sessionId:id.value,mobile:mobile.value,onFocus:()=>composer.value.focus(),onScroll:(direction,message)=>log.value.navigate(direction,message)}),
 side.value && h('aside',{style:'position:fixed;inset:0 0 0 auto;width:min(400px,100vw);display:flex;background:var(--bg);z-index:1'},[
   h(SessionSideQuestion,{session:id.value,mobile:mobile.value,active:true}),
 ]),
 h('button',{id:'open',onClick:()=>commands.value.open()},'Commands'),
 h('div',{style:'height:500px;min-height:0;position:relative;display:flex'},[h(ChatLog,{ref:log,sessionId:id.value,mobile:mobile.value})]),
 h(Composer,{ref:composer,owner:id.value,mobile:mobile.value}),
]))}}).use(router).mount('#app');
window.fixture={side,starting,accountDialogOpen,notificationsOpen,router,settings,id,mobile,chat,shortcuts,commands,log,btwSession,saveBtw};
window.delta=(text)=>streams.at(-1).enqueue(new TextEncoder().encode('event: model_event\ndata: '+JSON.stringify({TextDelta:{delta:text}})+'\n\n'));
window.finish=()=>{streams.at(-1).enqueue(new TextEncoder().encode('event: done\ndata: {}\n\n'));streams.at(-1).close()};
</script></body></html>`;
await browserFixture(html, async ({ click, js, until, send }) => {
  await until('!!document.querySelector("[contenteditable]")', "composer");
  assert.equal(
    await js('!!document.querySelector(".composer-btw")'),
    false,
    "removed BTW button",
  );
  const press = async (key, extra = {}) =>
    js(
      `(()=>{const e=new KeyboardEvent('keydown',${JSON.stringify({ key, bubbles: true, cancelable: true, ...extra })});(document.activeElement||document.body).dispatchEvent(e);return e.defaultPrevented})()`,
    );
  await js("document.activeElement?.blur()");
  await press("i");
  assert.equal(await js("document.activeElement.isContentEditable"), true);
  await press(":");
  assert.equal(
    await js('!!document.querySelector(".session-commands")'),
    false,
    "typing does not open commands",
  );
  await press("Escape");
  assert.equal(
    await js("document.activeElement.isContentEditable"),
    false,
    "Esc blurs",
  );
  // Real native edits are required to verify sequence removal and ordinary typing.
  await js(
    'fixture.shortcuts.setNavigation({...fixture.shortcuts.value.value.navigation,exitSequence:"ji"});document.querySelector("[contenteditable]").focus()',
  );
  await send("Input.insertText", { text: "hello" });
  await send("Input.dispatchKeyEvent", {
    type: "keyDown",
    key: "j",
    code: "KeyJ",
    text: "j",
  });
  await send("Input.dispatchKeyEvent", {
    type: "keyUp",
    key: "j",
    code: "KeyJ",
  });
  await send("Input.dispatchKeyEvent", {
    type: "keyDown",
    key: "i",
    code: "KeyI",
    text: "i",
  });
  await send("Input.dispatchKeyEvent", {
    type: "keyUp",
    key: "i",
    code: "KeyI",
  });
  await until("!document.activeElement.isContentEditable", "sequence exits");
  assert.equal(await js('fixture.chat.getDraft("one")'), "hello");
  await press("i");
  await press("z", { ctrlKey: true });
  assert.equal(
    await js('fixture.chat.getDraft("one")'),
    "",
    "undo does not restore consumed sequence",
  );
  await press("z", { ctrlKey: true, shiftKey: true });
  assert.equal(await js('fixture.chat.getDraft("one")'), "hello");
  await press("Escape");
  await js('document.querySelector("[contenteditable]").focus()');
  await send("Input.dispatchKeyEvent", {
    type: "keyDown",
    key: "j",
    code: "KeyJ",
    text: "j",
  });
  await new Promise((resolve) => setTimeout(resolve, 400));
  await send("Input.dispatchKeyEvent", {
    type: "keyDown",
    key: "i",
    code: "KeyI",
    text: "i",
  });
  assert.equal(
    await js("document.activeElement.isContentEditable"),
    true,
    "slow ji is literal",
  );
  assert.equal(await js('fixture.chat.getDraft("one")'), "helloji");
  await press("Escape");
  await js('document.querySelector(".chatlog-wrap > .chatlog").scrollTop=0');
  await press("j");
  assert.ok(
    await js('document.querySelector(".chatlog-wrap > .chatlog").scrollTop>0'),
  );
  const atUserRow = (index) =>
    `(()=>{const row=document.querySelector('.chat-virtual-row[data-index="${index}"]');return !!row && Math.abs(document.querySelector('.chatlog-wrap > .chatlog').scrollTop-(row.getBoundingClientRect().top-row.parentElement.getBoundingClientRect().top))<3})()`;
  await press("J", { shiftKey: true });
  await until(
    atUserRow(2),
    "J skips the assistant reply and reaches the next user message",
  );
  await press("K", { shiftKey: true });
  await until(atUserRow(0), "K returns to the previous user message");
  for (let index = 2; index <= 20; index += 2) {
    await press("J", { shiftKey: true });
    await until(
      atUserRow(index),
      "user-message navigation reaches virtual row " + index,
    );
  }
  await press("K", { shiftKey: true });
  await until(
    atUserRow(18),
    "K skips an assistant reply beyond the initial viewport",
  );
  await js('document.querySelector(".chatlog-wrap > .chatlog").scrollTop=1e9');
  await press("K", { shiftKey: true });
  await until(atUserRow(78), "K from the end reaches the last user message");
  const lastUserOffset = await js(
    'document.querySelector(".chatlog-wrap > .chatlog").scrollTop',
  );
  await press("J", { shiftKey: true });
  assert.equal(
    await js('document.querySelector(".chatlog-wrap > .chatlog").scrollTop'),
    lastUserOffset,
    "J at the last user message does not jump into the final assistant reply",
  );
  const open = async () => {
    await js("document.activeElement?.blur()");
    await press(":", { shiftKey: true });
    await until(
      '!!document.querySelector(".session-commands input")',
      "command palette",
    );
  };
  const enter = async (text) => {
    await js(
      `(()=>{const input=document.querySelector('.session-commands input');input.value=${JSON.stringify(text)};input.dispatchEvent(new Event('input',{bubbles:true}));input.focus()})()`,
    );
    await press("Enter");
  };
  const mentionSkill = async (mobile) => {
    const draft = await js('document.querySelector(".composer-input").textContent');
    const sends = await js('requests.filter(r=>r.method==="POST").length');
    await open();
    await enter('skill');
    await until('document.querySelector(".command-options .completion-name")?.textContent==="project-notes"', 'available skill');
    assert.equal(await js('window.skillRoot'), mobile ? '/tmp' : '/test project');
    assert.equal(await js('document.querySelectorAll(".command-options [role=option]").length'),1);
    await send('Input.insertText',{text:'笔记'});
    await until('document.querySelector(".command-options small mark")?.textContent==="笔记"','filter by skill description');
    await new Promise(resolve=>setTimeout(resolve,240));
    await writeScreenshot(send,mobile?'skill-mobile.png':'skill-desktop.png');
    assert.equal(await js('!!document.querySelector(".command-argument-hint")'),false);
    if(mobile){
      await send("Emulation.setTouchEmulationEnabled",{enabled:true});
      const point=await js(`(()=>{const b=document.querySelector('.command-options [role=option]').getBoundingClientRect();return {x:b.x+b.width/2,y:b.y+b.height/2}})()`);
      await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});
      await send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    } else await press('Enter');
    await until('!document.querySelector(".session-commands") && document.activeElement.matches(".composer-input")','caret restored after mention');
    const value=await js('document.querySelector(".composer-input").textContent');
    assert.equal(await js('document.querySelector(".composer-input [data-skill]").dataset.attachmentToken'), '@skill(["project-notes","/work shop/actual-dir/SKILL.md"])');
    assert.equal(await js('document.querySelector(".skill-mention-token").textContent'), 'project-notes');
    await writeScreenshot(send,mobile?'skill-token-mobile.png':'skill-token-desktop.png');
    assert.ok(value.includes(draft),value);
    assert.equal(await js('requests.filter(r=>r.method==="POST").length'),sends,'mention does not send');
  };
  await mentionSkill(false);
  await js(`window.origSubmit=fixture.chat.submitDraft;fixture.chat.submitDraft=async(owner,text,attachments)=>{window.skillBody={text,attachments};return ''};document.querySelector('.composer .send-btn').click()`);
  await until('!!window.skillBody','captured outgoing message');
  assert.ok(await js(`skillBody.text.includes('/work shop/actual-dir/SKILL.md') && !skillBody.text.includes('@skill(') && !skillBody.text.includes('project-notes') && !skillBody.attachments.length`));
  await js('fixture.chat.submitDraft=window.origSubmit');
  await press('Escape');
  await open();
  await until(
    '[...document.querySelectorAll(".command-options .completion-name")].some(label=>label.textContent==="archive")',
    "command completions",
  );
  await new Promise((resolve) => setTimeout(resolve, 220));
  await writeScreenshot(send, "command-palette-desktop.png");
  await js(`(()=>{const input=document.querySelector('.session-commands input');input.value='c';input.dispatchEvent(new Event('input',{bubbles:true}))})()`);
  await until('document.querySelectorAll(".command-options button").length===4', 'prefix completions');
  assert.deepEqual(
    await js(`Array.from(document.querySelectorAll('.command-options button'), row => ({text:row.querySelector('.completion-name').textContent, marks:Array.from(row.querySelectorAll('.completion-name mark'), mark => mark.textContent), hintMarks:row.querySelectorAll('small mark').length}))`),
    [{text:'config',marks:['c'],hintMarks:0},{text:'context',marks:['c'],hintMarks:0},{text:'clear',marks:['c'],hintMarks:0},{text:'compact',marks:['c'],hintMarks:0}],
    'command completion highlights only the matching prefix, not repeated letters or descriptions',
  );
  await press('ArrowDown');
  assert.equal(await js(`getComputedStyle(document.querySelector('.command-options button.active .completion-name')).color === getComputedStyle(document.querySelector('.command-options button.active mark')).color`), false, 'selected completion retains distinct matching characters');
  await writeScreenshot(send, 'command-prefix-highlight.png');
  await js(`(()=>{const input=document.querySelector('.session-commands input');input.value='';input.dispatchEvent(new Event('input',{bubbles:true}))})()`);
  await press("Backspace", { isComposing: true });
  assert.ok(
    await js('!!document.querySelector(".session-commands")'),
    "IME Backspace does not dismiss commands",
  );
  await press("Backspace", { ctrlKey: true });
  assert.ok(
    await js('!!document.querySelector(".session-commands")'),
    "modified Backspace does not dismiss commands",
  );
  await send("Input.insertText", { text: "b" });
  await send("Input.dispatchKeyEvent", {
    type: "keyDown",
    key: "Backspace",
    code: "Backspace",
    windowsVirtualKeyCode: 8,
  });
  await send("Input.dispatchKeyEvent", {
    type: "keyUp",
    key: "Backspace",
    code: "Backspace",
    windowsVirtualKeyCode: 8,
  });
  assert.equal(
    await js('document.querySelector(".session-commands input").value'),
    "",
    "Backspace deletes command text first",
  );
  await press("Backspace");
  await until(
    '!document.querySelector(".session-commands")',
    "Backspace removes the empty command prompt",
  );
  await open();

  const setQuery = async (value) => js(`(()=>{const input=document.querySelector('.session-commands input');input.value=${JSON.stringify(value)};input.dispatchEvent(new Event('input',{bubbles:true}));})()`);
  await setQuery(': C');
  await until('document.querySelectorAll(".command-options button").length===4', 'case insensitive command with colon whitespace');
  assert.deepEqual(await js('[...document.querySelectorAll(".command-options mark")].map(m=>m.textContent)'), ['c','c','c','c']);
  await enter("model shared high");
  await until(
    'document.querySelector(".command-options button")?.textContent.includes("low") || document.querySelector(".command-feedback.error")',
    "catalog load",
  );
  await new Promise((resolve) => setTimeout(resolve, 120));
  await enter("model shared high");
  await until(
    'document.querySelector(".command-feedback.error")?.textContent.includes("provider/")',
    "ambiguity",
  );
  assert.equal(await js('requests.filter(r=>r.method==="PATCH").length'), 0);
  await enter("model alpha/shared invalid");
  await until(
    'document.querySelector(".command-feedback.error")?.textContent.includes("思考")',
    "invalid effort",
  );
  await enter("model");
  await until(
    'document.querySelectorAll(".command-options button").length===2',
    "available model completions",
  );
  await setQuery('model Display');
  await until('document.querySelectorAll(".command-options button").length===1', 'provider display name is searchable');
  assert.equal(await js('document.querySelector(".command-options mark")?.textContent'), 'Display');
  await setQuery('model SHARED');
  await until('document.querySelectorAll(".command-options button").length===2', 'model search ignores case');
  await press("Tab");
  assert.equal(
    await js('document.querySelector(".session-commands input").value'),
    "model alpha/shared ",
  );
  await until(
    'document.querySelectorAll(".command-options button").length===2',
    "model effort completions",
  );
  assert.equal(await js('document.querySelectorAll(".command-options mark").length'), 0, 'empty effort does not highlight model name');
  await setQuery('model alpha/shared H');
  await until('document.querySelectorAll(".command-options button").length===1', 'effort prefix ignores case');
  assert.equal(await js('document.querySelector(".command-options mark")?.textContent'), 'h');
  await enter("model beta/shared low");
  await until('!document.querySelector(".session-commands")', "model applied");
  assert.equal(await js("fixture.chat.snapshot.value.provider"), "beta");
  assert.equal(await js("fixture.chat.snapshot.value.reasoning_effort"), "low");
  await open();
  await enter("effort high");
  await until('!document.querySelector(".session-commands")', "effort applied");
  assert.equal(
    await js("fixture.chat.snapshot.value.reasoning_effort"),
    "high",
  );
  await open();
  await enter("rename A renamed session");
  await until('!document.querySelector(".session-commands")', 'rename applied');
  assert.equal(await js('fixture.chat.snapshot.value.name'), 'A renamed session');
  await open();await enter('notification extra');
  await until('document.querySelector(".command-feedback.error")?.textContent.includes("不接受参数")','notification rejects arguments');
  assert.equal(await js('fixture.notificationsOpen.value'),false);
  await enter(':notification');
  await until('fixture.notificationsOpen.value && !document.querySelector(".session-commands")','notification opens the desktop notification center');
  await js('fixture.notificationsOpen.value=false');
  for (const [name, prefix] of [['status', 'statu'], ['usage', 'usa']]) {
    await open();
    await setQuery(prefix);
    await until('document.querySelectorAll(".command-options button").length===1', name + ' completion');
    assert.equal(await js('document.querySelector(".command-options mark")?.textContent'), prefix);
    await enter(name + ' extra');
    await until('document.querySelector(".command-feedback.error")?.textContent.includes("不接受参数")', name + ' rejects arguments');
    assert.equal(await js('fixture.accountDialogOpen.value'),false);
    await enter(':' + name);
    await until('fixture.accountDialogOpen.value && !document.querySelector(".session-commands")', name + ' opens desktop account panel');
    await js('fixture.accountDialogOpen.value=false');
  }
  for (const [command, prefix, path] of [['config','conf','/settings'],['debug','deb','/settings?section=debug'],['stats','stats','/stats'],['storage','stor','/data']]) {
    await open();
    await setQuery(prefix);
    await press('Tab');
    assert.equal(await js('document.querySelector(".session-commands input").value'), command);
    await enter(command + ' extra');
    await until('document.querySelector(".command-feedback.error")?.textContent.includes("不接受参数")', command + ' rejects arguments');
    await enter(':' + command);
    await until(`fixture.router.currentRoute.value.fullPath === ${JSON.stringify(path)} && !document.querySelector(".session-commands")`, command + ' opens its page');
  }
  await open(); await enter('new');
  await until('fixture.router.currentRoute.value.path === "/new"', 'new session page');
  await open();
  await js('(()=>{const input=document.querySelector(".session-commands input");input.value="comp";input.dispatchEvent(new Event("input",{bubbles:true}));})()');
  await until('document.querySelector(".command-options mark")?.textContent === "comp"','matching characters highlighted');
  await enter("clear extra");
  await until(
    '!!document.querySelector(".command-feedback.error")',
    "clear rejects args",
  );
  assert.equal(
    await js('requests.filter(r=>r.path.endsWith("/context/clear")).length'),
    0,
  );
  await enter("clear");
  await until(
    '!document.querySelector(".session-commands")',
    "context cleared",
  );
  assert.equal(
    await js('requests.filter(r=>r.path.endsWith("/context/clear")).length'),
    1,
  );
  await open();
  await enter("compact");
  await until('!document.querySelector(".session-commands")', "compact");
  assert.equal(
    await js('requests.filter(r=>r.path.endsWith("/compact")).length'),
    1,
  );
  await open();
  await enter("btw explain this code");
  await until(
    'streams.length===1 && !!document.querySelector(".side-question-pane")',
    "BTW opens",
  );
  await js('delta("A streamed answer")');
  await until(
    'document.querySelector(".ask-log")?.textContent.includes("A streamed answer")',
    "stream visible",
  );
  await new Promise((resolve) => setTimeout(resolve, 220));
  await writeScreenshot(send, "btw-result-desktop.png");
  await js('fixture.side.value=false');
  await until('!document.querySelector(".side-question-pane")', "close BTW");
  await js(
    'fixture.id.value="two";fixture.chat.sessionId.value="two";delta(" continued after closing");finish()',
  );
  await until("uploads.length===1", "saved after closing and switching");
  assert.equal(await js("uploads[0].path"), "/api/sessions/one/blobs");
  assert.ok(await js('uploads[0].name.endsWith(".wishchat")'));
  assert.ok(
    await js(
      'uploads[0].text.includes("explain this code")&&uploads[0].text.includes("continued after closing")',
    ),
  );
  await js('fixture.id.value="one";fixture.chat.sessionId.value="one"');
  await open();
  await enter("btw");
  await until(
    'document.querySelector(".ask-log")?.textContent.includes("continued after closing")',
    "reopen stored answer",
  );
  assert.equal(await js("streams.length"), 1, "no new generation");
  await js('fixture.side.value=false');
  await until('!document.querySelector(".side-question-pane")', "closed");
  await open();
  await enter("btw another question");
  await until("streams.length===2", "second BTW");
  await js('failSave=true;delta("Keep this despite failed save");finish()');
  await until('!!document.querySelector(".ask-error button")', "save error visible");
  await js('window.failSave=false');
  await click('.ask-error button');
  await until("uploads.length===2", "save retry");
  assert.equal(await js('uploads[1].previous'), 'a'.repeat(64));
  assert.equal(await js('JSON.parse(uploads[1].text).format'), 'wish.side-chat/1');
  assert.deepEqual(await js('JSON.parse(uploads[1].text).turns.map(t=>t.question)'), ['explain this code','another question']);
  assert.equal(
    await js("streams.length"),
    2,
    "retry saves without regenerating",
  );
  await js('fixture.side.value=false');
  await until('!document.querySelector(".side-question-pane")', "closed retry");
  await open();
  await enter("btw partial response");
  await until("streams.length===3", "interruptible BTW");
  await js('delta("Do not save this partial answer")');
  await until('!!document.querySelector(".ask-composer .stop")', "BTW stop");
  await js('document.querySelector(".ask-composer .stop").click()');
  await until(
    '!fixture.btwSession("one").busy && !!document.querySelector(".ask-error")',
    "interrupted BTW",
  );
  assert.equal(
    await js("uploads.length"),
    2,
    "interrupted answer is not saved",
  );
  await js('fixture.side.value=false');
  await until('!document.querySelector(".side-question-pane")', "closed interruption");
  await js("fixture.settings.value=true");
  await until(
    '!!document.querySelector(".shortcut-settings .settings-page-link")',
    "advanced shortcuts",
  );
  await js('document.querySelector(".shortcut-settings .settings-page-link").click()');
  await until('!!document.querySelector(".keymap #navigation-enabled")','unified keymap opens');
  await js(`document.querySelector('[data-shortcut="focus"] .binding').click()`);
  await until('document.activeElement.matches(".record")','recorder focus');
  await press(";");
  await until('!!document.querySelector(".keymap [role=alert]")','application shortcut conflict');
  await press("a");
  assert.equal(
    await js("fixture.shortcuts.value.value.navigation.keys.focus"),
    "a",
  );
  await js("fixture.shortcuts.load()");
  assert.equal(
    await js("fixture.shortcuts.value.value.navigation.keys.focus"),
    "a",
    "custom binding persists",
  );
  await new Promise((resolve) => setTimeout(resolve, 220));
  await writeScreenshot(send, "advanced-shortcuts.png");
  await send('Emulation.setDeviceMetricsOverride', {width:1100,height:800,deviceScaleFactor:1,mobile:false});
  await js("fixture.settings.value=false");
  await until(
    `!document.querySelector('[role="dialog"]')`,
    "settings closed",
  );
  await js("document.activeElement?.blur()");
  await press("a");
  assert.equal(
    await js("document.activeElement.isContentEditable"),
    true,
    "custom focus key",
  );
  await press("Escape");
  await js(
    "fixture.shortcuts.setNavigation({...fixture.shortcuts.value.value.navigation,enabled:false})",
  );
  await press("a");
  assert.equal(
    await js("document.activeElement.isContentEditable"),
    false,
    "navigation can be disabled",
  );
  await js("fixture.shortcuts.reset()");
  await press("i", { isComposing: true });
  assert.equal(
    await js("document.activeElement.isContentEditable"),
    false,
    "IME ignores navigation",
  );
  await js(
    'fixture.shortcuts.setNavigation({...fixture.shortcuts.value.value.navigation,keys:{...fixture.shortcuts.value.value.navigation.keys,command:"F7"}})',
  );
  await press("F7");
  await until(
    '!!document.querySelector(".session-commands")',
    "custom navigation key takes priority over blocked browser caret shortcut",
  );
  await press("Escape");
  await until(
    '!document.querySelector(".session-commands")',
    "F7 palette closes",
  );
  await js("fixture.shortcuts.reset()");
  await send("Emulation.setDeviceMetricsOverride", {
    width: 390,
    height: 844,
    deviceScaleFactor: 1,
    mobile: true,
  });
  await js("fixture.mobile.value=true");
  await open(); await enter(':notification');
  await until('fixture.notificationsOpen.value && !document.querySelector(".session-commands")', 'notification also opens from a mobile palette');
  await js('fixture.notificationsOpen.value=false');
  await open(); await enter(':debug');
  await until('fixture.router.currentRoute.value.fullPath === "/settings?section=debug" && !document.querySelector(".session-commands")', 'mobile debug opens the Debug section');
  await open(); await enter(':usage');
  await until('fixture.router.currentRoute.value.path === "/account" && !document.querySelector(".session-commands")', 'mobile usage opens account page');
  assert.equal(await js('fixture.accountDialogOpen.value'),false,'mobile does not open hidden desktop panel');
  await open();
  await new Promise((resolve) => setTimeout(resolve, 220));
  await writeScreenshot(send, "command-palette-mobile.png");
  assert.ok(
    await js("document.documentElement.scrollWidth<=innerWidth"),
    "mobile no overflow",
  );
  await press("Escape");
  await until(
    '!document.querySelector(".session-commands")',
    "mobile palette closed",
  );
  await open();
  await enter("btw");
  await until(
    '!!document.querySelector(".side-question-pane")',
    "mobile BTW pane",
  );
  await until(
    'document.querySelector(".side-question-pane").getBoundingClientRect().bottom<=innerHeight+1',
    "mobile pane visible",
  );
  await writeScreenshot(send, "btw-result-mobile.png");
  assert.ok(
    await js(
      'document.querySelector(".side-question-pane").getBoundingClientRect().bottom<=innerHeight+1',
    ),
    "mobile pane fits",
  );
  await js('fixture.starting.value=true;fixture.router.push("/new")');
  await until('!!document.querySelector(".start-chat .composer-input")', 'new session');
  await js('document.activeElement.blur()');
  await press('i');
  assert.ok(await js('document.activeElement.matches(".start-chat .composer-input")'), 'new-session focus shortcut');
  await send('Input.insertText', {text:'keep this draft'});
  await press('Escape');
  await mentionSkill(true);
  await press('Escape');
  await open();
  assert.deepEqual(await js('Array.from(document.querySelectorAll(".completion-name"),el=>el.textContent)'), ['new','config','debug','storage','stats','notification','status','usage','skill <name>','model <model> [effort]','effort <level>']);
  const requestCount=await js('requests.length');
  for(const text of ['rename blocked','clear','compact','btw question']){
    await enter(text);
    await until('!!document.querySelector(".session-commands [role=alert]")','reject session-only command');
  }
  assert.equal(await js('requests.length'),requestCount,'no session or catalog request from a rejected command');
  await setQuery('model ');
  await until('document.querySelectorAll(".command-options button").length>=2','new-session model catalog loaded');
  await enter('model alpha/shared low');
  await until('!document.querySelector(".session-commands")','new-session model command applied');
  await until('document.querySelector(".start-chat .model-chip")?.textContent.includes("SHARED") && document.querySelector(".start-chat .reasoning-chip")?.textContent.trim()==="LOW"','new-session chips updated by model command');
  await open();
  await setQuery('effort ');
  await until('document.querySelectorAll(".command-options button").length>=2','new-session effort completions loaded');
  await enter('effort high');
  await until('!document.querySelector(".session-commands")','new-session effort command applied');
  await until('document.querySelector(".start-chat .reasoning-chip")?.textContent.trim()==="HIGH"','new-session chip updated by effort command');
  await open();
  await enter('new');
  await until('!document.querySelector(".session-commands")','new on the current route closes the palette');
  await js('document.querySelector(".composer-menu").dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",bubbles:true}))');
  await until('!!document.querySelector("[role=menuitem]")','new-session mobile actions');
  assert.ok(await js('![...document.querySelectorAll("[role=menuitem]")].some(el=>el.textContent.includes("命令面板"))'), 'attachment menu contains attachment actions');
  await press("Escape");
  await until('!document.querySelector("[role=menu]")', 'attachment menu closed');
  await send("Emulation.setDeviceMetricsOverride",{width:1100,height:844,deviceScaleFactor:1,mobile:false});
  await until('!!document.querySelector(".start-chat .composer.desktop")','desktop new session');
  assert.equal(await js('document.querySelectorAll(".composer-toolbar button[aria-label=命令面板]").length'),0);
  await js('fixture.shortcuts.setNavigation({...fixture.shortcuts.value.value.navigation,keys:{...fixture.shortcuts.value.value.navigation.keys,focus:"v"}});document.activeElement.blur()');
  await press("v");
  assert.ok(await js('document.activeElement.matches(".start-chat .composer-input")'),'new-session custom focus key');
  await press("Escape");
  assert.equal(await press("J"),false,'no message navigation before a session exists');
  await open();
  await enter('stats');
  await until('fixture.router.currentRoute.value.path==="/stats"','new-session stats command');
  assert.equal(await js('document.querySelector(".start-chat .composer-input").textContent'),'keep this draftproject-notes');
  console.log(
    "Session commands, live BTW save/reopen/ownership/retry, editor escape sequences and virtual message navigation passed",
  );
});
