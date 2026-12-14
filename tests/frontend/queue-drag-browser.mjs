import assert from "node:assert/strict";
import { browserFixture } from "./browserFixture.mjs";

const html = `<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><div id="app"></div><script type="module">
import {createApp,h,ref,shallowRef} from 'vue';import {TooltipProvider} from 'reka-ui';import QueueDock from '/src/features/sessions/QueueDock.vue';
import {createEmptyStream} from '/src/core/state/chatStream.ts';import '/src/styles/tokens.css';import '/src/styles/base.css';import '/src/styles/components.css';import '/src/styles/features.css';
const items=shallowRef([]),pending=shallowRef([]),calls=[];function reset(n){items.value=Array.from({length:n+1},(_,i)=>({id:String(i),mode:i===n?'queue':'steer',state:'queued',text:'Row '+i,attachments:[]}));calls.length=0}reset(4);
const queue={snapshot:ref(null),sessionId:ref(null),stream:shallowRef(createEmptyStream()),retryingRun:ref(false),async moveQueued(id,before){calls.push([id,before]);const row=items.value.find(r=>r.id===id),rest=items.value.filter(r=>r!==row);rest.splice(before===null?rest.length:rest.findIndex(r=>r.id===before),0,row);items.value=rest;}};
createApp({render:()=>h(TooltipProvider,{},()=>h('div',{style:'position:fixed;left:8px;bottom:40px'},h(QueueDock,{items:items.value,pending:pending.value,queue,refill:()=>{}})))}).mount('#app');window.fixture={calls,reset,image(stage){const id='c'.repeat(64),placeholder='<image-'+id+'>',text='前'+placeholder+'中'+placeholder+'后',attachments=[{kind:'image',blob_id:'demo/'+id,placeholder,bytes:new ArrayBuffer(0)}];items.value=stage==='queued'?[{id:'0',client_request_id:'r',state:'queued',mode:'steer',text,attachments}]:[];pending.value=[{id:'r',owner:'demo',mode:'steer',draft:{text,attachments}}]}};
</script>`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
await browserFixture(html, async ({ js, until, send, click }) => {
  const row = ".queue-mode[data-mode=steer] .queue-item";
  const start = () =>
    js(
      `(()=>{const e=Array.from(document.querySelectorAll('${row}')).find(e=>e.querySelector('.queue-text').textContent==='Row 0');const r=e.getBoundingClientRect();return {x:r.x+r.width*.38,y:r.y+r.height/2,h:r.height}})()`,
    );
  const order = () =>
    js(
      `Array.from(document.querySelectorAll('${row} .queue-text'),e=>e.textContent)`,
    );
  for (const [touch, reduced] of [
    [false, false],
    [true, false],
    [false, true],
  ]) {
    await send("Emulation.setDeviceMetricsOverride", {
      width: touch ? 390 : 1100,
      height: 800,
      deviceScaleFactor: 1,
      mobile: touch,
    });
    await send("Emulation.setTouchEmulationEnabled", { enabled: touch });
    await send("Emulation.setEmulatedMedia", {
      features: [
        {
          name: "prefers-reduced-motion",
          value: reduced ? "reduce" : "no-preference",
        },
      ],
    });
    await js("fixture.reset(4)");
    await js(`window.motion=[];window.watchQueue=true;requestAnimationFrame(function sample(){
      for(const el of document.querySelectorAll('.queue-item, .queue-bubble')) {
        const style=getComputedStyle(el);
        if(Number(style.opacity)>0 && style.transform!=='none') motion.push(style.transform);
      }
      if(window.watchQueue) requestAnimationFrame(sample);
    });`);
    await click(".composer-queue");
    await until(
      `document.querySelectorAll('${row}').length===4`,
      "queue opens",
    );
    await sleep(320);
    await js('window.watchQueue=false');
    assert.deepEqual(await js('window.motion'), [], 'opening queue fades in place, without row projection or scaling');
    const { x, y, h } = await start();
    const pointer = async (type, dy) =>
      touch
        ? send("Input.dispatchTouchEvent", {
            type: { down: "touchStart", move: "touchMove", up: "touchEnd" }[
              type
            ],
            touchPoints: type === "up" ? [] : [{ x, y: y + dy }],
          })
        : send("Input.dispatchMouseEvent", {
            type: {
              down: "mousePressed",
              move: "mouseMoved",
              up: "mouseReleased",
            }[type],
            x,
            y: y + dy,
            button: type === "move" ? "none" : "left",
            buttons: type === "up" ? 0 : 1,
            clickCount: 1,
          });
    await pointer("down", 0);
    if (touch) await sleep(300);
    const deltas = [];
    for (let dy = 4; dy <= 2 * h; dy += 4) {
      await pointer("move", dy);
      await sleep(35);
      deltas.push(Math.round((await start()).y - y - dy));
    }
    const during = await order();
    await pointer("up", 2 * h);
    await sleep(400);
    const after = await order(),
      calls = await js("fixture.calls");
    assert.deepEqual(
      during,
      ["Row 1", "Row 2", "Row 0", "Row 3"],
      "two swaps while the pointer is still held",
    );
    assert.deepEqual(after, during, "release keeps previewed order");
    assert.ok(
      deltas.every((d) => Math.abs(d) < 9),
      "row stays under the pointer across both swaps",
    );
    assert.deepEqual(calls, [["0", "3"]], "persist only the final order once");
    await js("document.querySelector('.composer-queue').click()");
    await until("!document.querySelector('.queue-bubble')", "close queue");
  }
  await send("Emulation.setTouchEmulationEnabled", { enabled: true });
  await js("fixture.reset(24)");
  await click(".composer-queue");
  await until(`document.querySelectorAll('${row}').length===24`, "long queue");
  await sleep(350);
  await js("document.querySelector('.queue-scroll').scrollTop=0");
  const { x, y, h } = await start();
  for (const [index, dy] of [5 * h, 4 * h, 3 * h, 2 * h, h].entries()) {
    await send("Input.dispatchTouchEvent", {
      type: index ? "touchMove" : "touchStart",
      touchPoints: [{ x, y: y + dy }],
    });
    await sleep(20);
  }
  await send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await until(
    "document.querySelector('.queue-scroll').scrollTop>20",
    "a quick swipe scrolls the queue",
  );
  assert.deepEqual(await js("fixture.calls"), [], "scrolling must not reorder");
  for (const stage of ["pending", "queued"]) {
    await js(`fixture.image('${stage}')`);
    await until(
      "document.querySelectorAll('.queue-text .queue-image-token').length===2 && document.querySelectorAll('.queue-text').length===1",
      "both occurrences rendered",
    );
    assert.deepEqual(
      await js(
        `Array.from(document.querySelector('.queue-text').childNodes).filter(n=>n.nodeType!==8).map(n=>n.nodeType===3?n.textContent:'[image]').filter(Boolean)`,
      ),
      ["前", "[image]", "中", "[image]", "后"],
    );
    assert.equal(
      await js("document.querySelectorAll('.queue-item.queue-pending').length"),
      stage === "pending" ? 1 : 0,
    );
  }
});
