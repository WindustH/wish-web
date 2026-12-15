import assert from 'node:assert/strict';
import { browserFixture } from './browserFixture.mjs';
import { writeScreenshot } from '../artifacts.mjs';

const html = `<!doctype html><html data-theme="dark"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>main{display:flex;height:100dvh}article{display:flex;flex-direction:column;flex:1;min-width:0;border-right:1px solid var(--line)}h3{margin:0;padding:10px 18px;font-size:14px;border-bottom:1px solid var(--line)}</style>
<body><div id="app"></div><script type="module">
import {createApp,h,ref} from 'vue';import {createRouter,createMemoryHistory} from 'vue-router';import {TooltipProvider} from 'reka-ui';
import {registerBrowserPlatform} from '/src/platform/browser/index.ts';import {use} from '/src/platform/index.ts';
import {createBackLayers,setBackLayers} from '/src/ui/backLayers.ts';
import {chat} from '/src/core/state/chatSlice.ts';
import Info from '/src/features/sessions/InfoPane.vue';
import Tasks from '/src/features/sessions/SessionTasks.vue';
import Agents from '/src/features/sessions/SessionSubagents.vue';
import '/src/styles/tokens.css';import '/src/styles/base.css';import '/src/styles/components.css';import '/src/styles/features.css';
window.__BUILD_ID__="test";
registerBrowserPlatform({namespace:'panel-lists-test',version:1});setBackLayers(createBackLayers(window));chat.sessionId.value='s';
const copied=[],only=ref(''),header=ref();use('clipboard',{writeText:async text=>copied.push(text)});
const generation={id:74,status:'Active',config:{model:'test',tools:[{name:'shell'},{name:'perceive'}]},compaction_cursor:2,source:null};
const names=['检查移动端布局','usage-cumulative','settings-input-exit','媒体播放测试','draft-rejection-check','会话生命周期','review-sidebar-navigation','引用与书签','检查工作区'];
const agents=names.map((name,i)=>({parent_id:'s',session:{id:'child'+i,name,updated_at:Date.now()-i*86400000,revision:1},status:{phase:'Idle',running:i===0,running_since:Date.now()-35000,config:{model:i===3?'glm-5-4':'gpt-6-2-sol'},last_run:i?{outcome:i===4?'failed':'completed',sequence:1}:null,unseen_completion:i?{sequence:1,token:'token'+i}:null}}));
const commands=['pnpm run build','cargo test --offline --workspace','node tools/check-assets.mjs','pnpm typecheck','python3 -m unittest tests.server_api.test_images','git diff --stat','pnpm format:check','printf done'];
const tasks=commands.map((command,i)=>({task_id:'task'+i,command,background:true,started_at:Date.now()-i*3600000,process:{status:'exited',exit_code:i===3?1:0,term_signal:null}}));
const messages=[{System:{content:[{Text:{text:'You are the agent operating this session. Use the provided tools to complete the task.'}}]}},{User:{content:[{Text:{text:'请检查侧栏的三种列表样式。'}}]}},{Assistant:{content:[{Text:{text:'我会分别检查桌面和手机上的排列。'}}]}},...commands.flatMap((command,i)=>[{ToolUse:{name:'shell',arguments:{command},call_id:'cmd'+i}},{ToolResult:{name:'shell',call_id:'cmd'+i,content:{status:'success',output:{exit_code:0},model_text:'检查通过'}}}])];
const items=messages.map((message,i)=>({id:i+1,recorded_at:0,origin:'Model',message}));
window.fetch=async input=>{
 const path=new URL(String(input),location.href).pathname;
 if(path.endsWith('/sessions'))return Response.json({items:agents,next:null});
 if(path.endsWith('/tasks'))return Response.json({tasks,matched:tasks.length,matched_running:0,total:tasks.length,running:0,revision:"r1"});
 if(path.endsWith('/generations'))return Response.json({items:[generation],next:null});
 if(path.endsWith('/structure'))return Response.json({generation,count:items.length,items,start:0,next:null,positions:items.map((_,i)=>i)});
 return Response.json({items:[]});
};
const panel=(key,title,child)=>h('article',{id:key,style:{display:only.value&&only.value!==key?'none':'flex'}},[h('h3',title),child]);
const router=createRouter({history:createMemoryHistory(),routes:[{path:'/',component:{render:()=>null}}]});
const props={session:'s',open:true,embedded:true};
createApp({render:()=>h(TooltipProvider,{},()=>h('main',[
  panel('context','上下文',h(Info,{...props,sidebar:true,initialSection:'context'})),
  panel('agents','子代理',h(Agents,{session:'s',onPreview:r=>window.preview=r.id})),
  panel('tasks','后台任务',h(Tasks,{...props,mobile:false,headerActions:header.value,commandTab:'background'})),
  h('div',{ref:header,style:'display:none'})]))}).use(router).mount('#app');
window.fixture={only,copied,commands};
</script></body></html>`;

await browserFixture(html, async ({ js, until, send, click }) => {
  const size = (width) =>
    send('Emulation.setDeviceMetricsOverride', {
      width,
      height: 640,
      deviceScaleFactor: 1,
      mobile: width < 900,
    });
  await size(1548);
  await until(
    `document.querySelector('.generation-entry.link-after') && document.querySelectorAll('.task-row').length===8 && document.querySelectorAll('[data-child-id]').length===9`,
    'all three lists render',
  );
  const settle = () => js('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
  await settle();
  const layout = await js(
    `Array.from(document.querySelectorAll('.panel-list-frame'),el=>{const box=el.getBoundingClientRect(),mark=el.querySelector('.panel-list-mark').getBoundingClientRect(),head=el.querySelector('.panel-list-head');return [box.top,box.width,mark.width,mark.x-box.x,head.getBoundingClientRect().x-box.x,getComputedStyle(head.querySelector('strong')).fontSize]})`,
  );
  assert.equal(layout.length, 3);
  assert.deepEqual(layout[0], layout[1]);
  assert.deepEqual(layout[1], layout[2]);
  for (const theme of ['dark', 'light']) {
    await js(`document.documentElement.dataset.theme='${theme}'`);
    await settle();
    await writeScreenshot(send, `panel-lists-${theme}.png`);
  }
  await click('.task-row .copy-btn');
  await until('fixture.copied[0]===fixture.commands[0]', 'copy does not open a task');
  await click('#agents [value=running]');
  await until('document.querySelectorAll("[data-child-id]").length===1', 'running filter');
  await click('#agents [value=unread]');
  await until('document.querySelectorAll("[data-child-id]").length===7', 'unread filter');
  await click('#agents [value=all]');
  await js(`{const q=document.querySelector('#agents input');q.value='glm';q.dispatchEvent(new Event('input'))}`);
  await until(
    `document.querySelectorAll('[data-child-id]').length===1 && document.querySelector('[data-child-id=child3]')`,
    'model filter',
  );
  await click('#agents [aria-haspopup=menu]');
  await until(`!!document.querySelector('[role=menuitem]')`, 'subagent menu is independent');
  await js(
    `document.querySelector('[role=menu]').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))`,
  );
  await until(`!document.querySelector('[role=menu]')`, 'menu closes');
  assert.equal(await js('window.preview??null'), null);
  await click('.subagent-open');
  assert.equal(await js('window.preview'), 'child3');
  await js(`{const q=document.querySelector('#agents input');q.value='';q.dispatchEvent(new Event('input'))}`);
  const picked = () =>
    js(
      `Array.from(document.querySelectorAll('#agents .subagent-open[aria-pressed=true]'),el=>el.closest('li').dataset.childId)`,
    );
  const pick = (index, modifier) =>
    js(
      `document.querySelector('[data-child-id=child${index}] .subagent-open').dispatchEvent(new MouseEvent('click',{bubbles:true,${modifier}:true}))`,
    );
  await until(`document.querySelectorAll('[data-child-id]').length===9`, 'all agents again');
  await pick(1, 'ctrlKey');
  await pick(4, 'shiftKey');
  assert.deepEqual(await picked(), ['child1', 'child2', 'child3', 'child4']);
  assert.equal(await js('window.preview'), 'child3', 'selecting never previews');
  await writeScreenshot(send, 'subagents-selected.png');
  await click('#agents [value=unread]');
  assert.deepEqual(await picked(), ['child1', 'child2', 'child3'], 'hidden failed child is not an action target');
  await click('#agents .sl-select-head button:last-child');
  assert.equal((await picked()).length, 7, 'select all respects filter');
  await click('#agents .sl-select-head button:last-child');
  assert.equal((await picked()).length, 0);
  assert.ok(await js(`document.querySelector('#agents .sl-select-actions .danger').disabled`));
  await click('#agents .subagent-select');
  await click('#agents [value=all]');
  for (const width of [392, 280]) {
    await size(width);
    for (const id of ['context', 'agents', 'tasks']) {
      await js(`fixture.only.value='${id}'`);
      await settle();
      assert.ok(
        await js(
          `(()=>{const el=document.querySelector('#${id} .panel-list-scroll');return el.clientWidth>0 && el.scrollWidth<=el.clientWidth+1 && [...el.querySelectorAll('.panel-list-actions')].every(a=>a.getBoundingClientRect().right<=innerWidth)})()`,
        ),
        id + ' fits ' + width,
      );
      if (width === 392) await writeScreenshot(send, `panel-list-${id}.png`);
      if (id === 'agents') {
        await click('#agents .subagent-select');
        await click('[data-child-id=child1] .subagent-open');
        await click('[data-child-id=child2] .subagent-open');
        assert.deepEqual(await picked(), ['child1', 'child2']);
        assert.ok(
          await js(
            `document.querySelector('#agents .sl-select-actions .danger').getBoundingClientRect().right<=innerWidth`,
          ),
        );
        if (width === 392) await writeScreenshot(send, 'subagents-selected-mobile.png');
        await click('#agents .sl-select-head button:first-child');
        await until(`!document.querySelector('#agents .sl-select-bar')`, 'exit selection');
      }
    }
  }
});
