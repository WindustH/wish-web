import assert from "node:assert/strict";
import { browserFixture } from "./browserFixture.mjs";
import { writeScreenshot } from "../artifacts.mjs";
const html = `<!doctype html><html data-theme="dark"><meta name="viewport" content="width=device-width, initial-scale=1"><body><div id="app"></div><script type="module">
import { createApp,h,ref } from 'vue';
import InlineMessageEditor from '/src/domain/chat/InlineMessageEditor.vue';
import '/src/styles/tokens.css';import '/src/styles/base.css';import '/src/styles/components.css';import '/src/styles/features.css';
const token = '<file-'+'1'.repeat(64)+'>';
const original = '第一行\\n测试'+token+'abcdef 🤝 hello\\n另一行 abc\\n'+'more lines\\n'.repeat(24);
const editorRef=ref();const text=ref(original), attachments=[{name:'notes.txt',kind:'file',placeholder:token}];
window.fixture={token,original,text,opened:0,editorRef,attachments};
createApp({render:()=>h(InlineMessageEditor,{ref:editorRef,text:text.value,attachments,scope:'test',label:'test',placeholder:'',
style:'font:18px/30px sans-serif;margin:100px 12px;display:block;max-height:136px;height:136px;overflow:auto;width:355px;border:1px solid gray',
'onUpdate:text':v=>text.value=v,onActivate:()=>fixture.opened++})}).mount('#app');
window.editor=document.querySelector('[contenteditable]');window.chip=()=>editor.querySelector('[data-attachment-token]');
window.coords=()=>{editor.scrollTop=0;const b=chip().getBoundingClientRect();const r=document.createRange();r.setStart(chip().nextSibling,3);r.collapse(true);const t=r.getBoundingClientRect();return [{x:b.x+b.width/2,y:b.y+b.height/2},{x:t.left,y:t.top+t.height/2}]};
</script></body></html>`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
await browserFixture(html, async ({ js, send, until }) => {
  const unchanged = "fixture.text.value===fixture.original && !fixture.opened";
  const moved = `fixture.text.value===fixture.original.replace(fixture.token+'abc','abc'+fixture.token) && !fixture.opened`;
  const mouse = (type, p) =>
    send("Input.dispatchMouseEvent", {
      type,
      button: "left",
      buttons: type === "mouseReleased" ? 0 : 1,
      clickCount: 1,
      ...p,
    });
  const touch = (type, p) =>
    send("Input.dispatchTouchEvent", { type, touchPoints: p ? [p] : [] });
  const caret =
    'document.querySelector(".token-drop-caret")?.getBoundingClientRect()';
  const check = async (target) => {
    await until(
      `Math.abs(${caret}?.x+1-${target.x})<2`,
      "indicator aligns with precise insertion point",
    );
    assert.equal(await js(unchanged), true);
    assert.equal(
      await js("chip()===fixture.source && editor.childNodes.length===4"),
      true,
      "no DOM replacement",
    );
  };
  const undo = async () => {
    await js(
      `editor.focus();editor.dispatchEvent(new KeyboardEvent('keydown',{key:'z',ctrlKey:true,bubbles:true,cancelable:true}))`,
    );
    assert.equal(await js(unchanged), true, "one undo restores draft");
  };
  let [start, target] = await js("fixture.source=chip();coords()");
  assert.ok(
    await js(`(()=>{const edge=chip().getBoundingClientRect(),face=chip().querySelector('.inline-attachment-token').getBoundingClientRect();
    return edge.right-face.right>=4 && face.left-edge.left>=4})()`),
    "token leaves caret clearance on both sides",
  );
  await mouse("mousePressed", start);
  await mouse("mouseMoved", target);
  await check(target);
  await mouse("mouseReleased", target);
  assert.equal(await js(moved), true);
  await undo();
  await send("Emulation.setDeviceMetricsOverride", {
    width: 390,
    height: 800,
    deviceScaleFactor: 1,
    mobile: true,
  });
  await send("Emulation.setTouchEmulationEnabled", { enabled: true });
  [start, target] = await js("coords()");
  await touch("touchStart", start);
  for (const distance of [12, 28, 50, 78])
    await touch("touchMove", { ...start, y: start.y - distance });
  await sleep(500);
  await touch("touchEnd");
  assert.ok(await js("editor.scrollTop>10"), "swiping a token scrolls");
  assert.ok(await js(unchanged));
  await js(
    `editor.focus();fixture.focusEvents=[];for(const type of ['focusin','focusout'])document.addEventListener(type,e=>fixture.focusEvents.push([e.type,e.target.className]))`,
  );
  [start, target] = await js("fixture.source=chip();coords()");
  await touch("touchStart", start);
  await sleep(180);
  assert.equal(await js(`!!${caret}`), false, "no drag before hold");
  await sleep(420);
  assert.equal(await js(`!!${caret}`), true, "stationary hold starts drag");
  await touch("touchMove", target);
  await check(target);
  await writeScreenshot(send, "token-drop.png");
  assert.deepEqual(
    await js("fixture.focusEvents"),
    [],
    "drag never shifts focus",
  );
  await touch("touchEnd");
  assert.equal(await js(moved), true);
  await sleep(100);
  assert.deepEqual(
    await js("fixture.focusEvents"),
    [],
    "drop preserves the keyboard",
  );
  await undo();
  [start, target] = await js("coords()");
  await touch("touchStart", start);
  await sleep(450);
  await touch("touchMove", target);
  await touch("touchCancel");
  assert.ok(await js(unchanged));
  assert.equal(await js(`!!${caret}`), false);
  await js("editor.blur(); fixture.focusEvents=[]");
  await touch("touchStart", start);
  await sleep(640);
  await touch("touchMove", target);
  await touch("touchEnd");
  assert.equal(await js(moved), true);
  assert.deepEqual(
    await js("fixture.focusEvents"),
    [],
    "closed keyboard stays closed",
  );
  await undo();
  [start, target] = await js("coords()");
  await touch("touchStart", start);
  await touch("touchEnd");
  await until("fixture.opened===1", "single tap activates");
  await js(`fixture.opened=0;fixture.token='@skill(["notes","/dir/SKILL.md"])';fixture.original='开头'+fixture.token+'abcdef'+fixture.token+'结尾';fixture.text.value=fixture.original`);
  await until('editor.querySelectorAll("[data-skill]").length===2','duplicate skill mentions');
  [start,target]=await js('coords()');
  await touch('touchStart',start); await sleep(550); await touch('touchMove',target); await touch('touchEnd');
  assert.ok(await js(moved),'drag only the first occurrence of the skill on touch');
  await undo();
  [start,target]=await js('coords()');
  await mouse('mousePressed',start);await mouse('mouseMoved',target);await mouse('mouseReleased',target);
  assert.ok(await js(moved),'mouse moves skill as one token');
  await undo();
  await js('chip().querySelector("[data-token-remove]").click()');
  assert.ok(await js('fixture.text.value===fixture.original.replace(fixture.token,"")'), 'remove one skill');
  await undo();
  await js(`(()=>{
    const image='<image-'+'2'.repeat(64)+'>', reply='<reply-'+'3'.repeat(64)+'>';
    Object.assign(fixture,{image,reply});
    fixture.attachments.push({kind:'image',placeholder:image},{kind:'file',placeholder:reply,reply:{label:'引用'}});
    fixture.text.value='你'+image+reply+'好';
  })()`);
  await until('editor.querySelectorAll("[data-attachment-token]").length===2 && !!editor.querySelector(".reply-reference-token")','adjacent image and quote');
  await js(`editor.focus();getSelection().collapse(editor,2);document.execCommand('insertText', false, '中')`);
  assert.ok(await js(`fixture.text.value==='你'+fixture.image+'中'+fixture.reply+'好'`),'text lands between the two placeholders');
  await js(`(()=>{const node=editor.querySelector('.reply-reference-token').childNodes[1];getSelection().collapse(node,0);
    const insertion=fixture.editorRef.value.createInsertion();insertion.insert('前');insertion.dispose()})()`);
  assert.ok(await js(`fixture.text.value==='你'+fixture.image+'中前'+fixture.reply+'好'`),'a label-start endpoint is before the whole quote, not after it');
  await js(`fixture.text.value=fixture.image+'\\n'+fixture.reply`);
  await until(`editor.textContent.includes('\\n')`,'line-start token');
  await js(`editor.focus();fixture.editorRef.value.moveCaretToEnd();getSelection().modify('move','backward','character');document.execCommand('insertText',false,'行')`);
  assert.ok(await js(`fixture.text.value===fixture.image+'\\n行'+fixture.reply`),'one step back puts the caret before a line-start quote');
  console.log(
    "Token drag: stationary layout, exact mouse and touch insertion, swipe scroll, hold, undo, cancel and tap passed",
  );
});

// Exercise the WebKit-only caret anchor with an insertion bookmark just
// like the file picker. Measure the caret itself, not just the text offset.
await browserFixture(html.replace('createApp({render:', `
  const supports=CSS.supports.bind(CSS);
  CSS.supports=(...args)=>args[0]==='-webkit-nbsp-mode'||supports(...args);
  createApp({render:`),async({js,until,send})=>{
  await js(`fixture.text.value=''`);
  await until(`!editor.childNodes.length`,'empty editor');
  await js(`(()=>{editor.focus();const m=fixture.editorRef.value.createInsertion();m.insert(fixture.token);m.dispose()})()`);
  const aligned=`(()=>{const box=[...editor.querySelectorAll('[data-attachment-token]')].at(-1)?.getBoundingClientRect(),s=getSelection();if(!box||!s.rangeCount)return false;
    const r=s.getRangeAt(0).getBoundingClientRect();return r.height>0 && Math.abs(r.left-box.right)<1.5 && r.top+r.height/2>=box.top && r.top+r.height/2<=box.bottom})()`;
  await until(aligned,'caret is immediately beside the only attachment');
  await js(`editor.style.width='710px'`);
  assert.ok(await js(aligned),'a wider editor does not move the caret to the right margin');
  await send('Input.insertText',{text:'继续'});
  assert.ok(await js(`fixture.text.value===fixture.token+'继续'`),'native typing never submits the caret marker');
  await js(`fixture.text.value='前文'+fixture.token+fixture.token`);
  await until(aligned,'caret follows the last adjacent attachment');
  await js(`editor.dispatchEvent(new InputEvent('beforeinput',{inputType:'deleteContentBackward',cancelable:true,bubbles:true}))`);
  assert.ok(await js(`fixture.text.value==='前文'+fixture.token`),'backspace removes exactly one attachment');
  assert.ok(await js(aligned),'remaining token keeps its caret');
});
