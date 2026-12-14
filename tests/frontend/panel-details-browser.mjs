import assert from 'node:assert/strict';
import { browserFixture } from './browserFixture.mjs';
import { writeScreenshot } from '../artifacts.mjs';

const html = `<!doctype html><html data-theme="dark"><meta name="viewport" content="width=device-width,initial-scale=1"><body><div id="app"></div><script type="module">
import {createApp,h,ref} from 'vue';import {createRouter,createMemoryHistory} from 'vue-router';import {TooltipProvider} from 'reka-ui';
import {registerBrowserPlatform} from '/src/platform/browser/index.ts';
import {createBackLayers,setBackLayers} from '/src/ui/backLayers.ts';
import {chat} from '/src/core/state/chatSlice.ts';
import Pane from '/src/features/sessions/SessionSidePane.vue';
import '/src/styles/tokens.css';import '/src/styles/base.css';import '/src/styles/components.css';import '/src/styles/features.css';
window.__BUILD_ID__='details';
registerBrowserPlatform({namespace:'panel-details',version:1});setBackLayers(createBackLayers(window));chat.sessionId.value='s';
const generation={id:74,status:'Active',tool_count:2,compaction_cursor:2,source:null};
const children=Array.from({length:90},(_,i)=>({parent_id:'s',session:{id:'child'+i,name:'预览任务 '+i,updated_at:Date.now()-i*60000,revision:1},status:{phase:'Idle',running:false,config:{model:'test'}}}));
const tasks=Array.from({length:800},(_,i)=>({task_id:'task'+i,command:'echo task '+i,background:true,started_at:Date.now()-i*1000,process:{status:'exited',exit_code:0,term_signal:null}}));
const items=Array.from({length:180},(_,i)=>({id:i+1,recorded_at:0,origin:'Model',role:'Assistant',bytes:98,preview:'检查第 '+i+' 条消息'}));
const transcript=Array.from({length:24},(_,i)=>({
 record:{sequence:24-i,recorded_at:1700000000000-i,model_call_id:24-i},
 content:{kind:'entry',value:{id:24-i,origin:'Model',message:{Assistant:{content:[{Text:{text:'进度 '+(24-i)+'：子代理正在检查会话详情，切换标签后应保留当前阅读位置。'}}]}}}},
}));
const calls=[];
window.fetch=async(input,opts={})=>{
 const url=new URL(String(input),location.href),path=url.pathname,params=url.searchParams;
 const start=Number(params.get('start')||0),limit=Number(params.get('limit')||0),body=JSON.parse(opts.body||'{}');
 calls.push({path,start,limit,action:body.action});
 if(path.endsWith('/blobs'))return Response.json({items:[],next:null,total:0,folders:[]});
 if(path.endsWith('/sessions'))return Response.json({items:children.slice(start,start+limit),next:start+limit<children.length?start+limit:null});
 if(path.endsWith('/tasks')){
   if(body.action==='show')return Response.json(tasks.find(t=>t.task_id===body.task_id));
   if(body.action==='execute')return Response.json({text:'done',output_bytes:4,next_offset:4,process:tasks[0].process});
   const filtered=tasks.filter(t=>t.command.includes(params.get('query')||''));
   return Response.json({total:tasks.length,matched:filtered.length,matched_running:0,running:0,revision:'r1',tasks:filtered.slice(start,start+limit)});
 }
 if(path.endsWith('/generations'))return Response.json({items:[generation],next:null});
 if(path.endsWith('/generations/74'))return Response.json({...generation,config:{tools:[{name:'perceive'},{name:'shell'}]}});
 if(path.endsWith('/structure')){
   const rows=items.slice(start,start+limit);return Response.json({generation,count:items.length,items:rows,start,next:start+limit<items.length?start+limit:null,positions:rows.map((r)=>r.id-1)});
 }
 if(path.includes('/entries/')){const id=Number(path.split('/').at(-1));return Response.json({...items[id-1],message:{Assistant:{content:[{Text:{text:'完整内容 '+id+'：这里是上下文条目的详细内容，返回后仍保留原来的阅读位置。'}}]}}});}
 if(path.endsWith('/child0'))return Response.json(children[0]);
 if(path.endsWith('/child58'))return Response.json(children[58]);
 if(path.endsWith('/child58/history'))return Response.json({items:params.has('after')?[]:transcript,next:null});
 if(path.endsWith('/child58/events'))window.childSignal=opts.signal;
 if(path.endsWith('/events'))return new Response(new ReadableStream({}),{headers:{'Content-Type':'text/event-stream'}});
 return Response.json({items:[],next:null});
};
const pane=ref();const router=createRouter({history:createMemoryHistory(),routes:[{path:'/',component:{render:()=>null}}]});
createApp({render:()=>h(TooltipProvider,{},()=>h('main',{style:'display:flex;width:100vw;height:100dvh;position:relative;justify-content:flex-end'},h(Pane,{ref:pane,session:'s',libraryOwner:'s',entries:[],mobile:false,open:true,libraryRevision:0})))}).use(router).mount('#app');
window.fixture={calls,pane};
</script></body></html>`;
await browserFixture(html, async ({ js, until, send, click }) => {
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const show = async (name) => {
    await js(`fixture.pane.value.openPanel('${name}')`);
    await wait(300);
  };
  async function middle(selector) {
    const point = await js(
      `(()=>{const el=document.querySelector(${JSON.stringify(selector)});const b=el.getBoundingClientRect();return {x:b.x+32,y:b.y+b.height/2}})()`,
    );
    for (const type of ['mousePressed', 'mouseReleased'])
      await send('Input.dispatchMouseEvent', { type, button: 'middle', clickCount: 1, ...point });
  }
  const open = async (id) => {
    await until(`!!document.querySelector('.sp-tab[data-tab-id="${id}"]')`, id + ' exists');
    await wait(320);
    await js(`document.querySelector('.sp-tab[data-tab-id="${id}"]').click()`);
    await wait(250);
  };
  const selected = () => js(`document.querySelector('.sp-tab.active').dataset.tabId`);
  await show('context');
  await until(`!!document.querySelector('.generation-entry[data-role=Assistant]')`, 'list loaded');
  const item = '.generation-entry[data-role=Assistant]';
  await middle(item);
  await until(`!!document.querySelector('.sp-tab[data-tab-id="context:74:1"]')`, 'entry tab');
  assert.equal(await selected(), 'context');
  assert.equal(
    await js(`fixture.calls.filter(c=>c.path.includes('/entries/')).length`),
    0,
    'opening background tab does not fetch body',
  );
  await open('context:74:1');
  await until(
    `document.querySelector('.sp-detail .generation-full-text')?.textContent.includes('完整内容 1')`,
    'background detail reads by ID',
  );
  await open('context');
  await middle('.generation-entry[data-role=Tools]');
  await open('context:74:tools');
  await until(
    `document.querySelector('.sp-detail .generation-full-text')?.textContent.includes('perceive')`,
    'tool definitions read by generation',
  );
  await open('context');
  await js(`document.querySelector('.generation-cards').scrollTop=295`);
  await wait(200);
  const before = await js(`document.querySelector('.generation-cards').scrollTop`);
  await js(`document.querySelectorAll('.generation-entry[data-role=Assistant]')[5].click()`);
  await until(`!!document.querySelector('.generation-detail-body .generation-full-text')`, 'inline detail');
  assert.ok(
    await js(
      `!!document.querySelector('#session-sidebar .generation-detail')&&!document.querySelector('.modal-card')`,
    ),
  );
  const content = await js(`document.querySelector('.generation-full-text').textContent`);
  await click('.generation-detail [aria-label=下一条]');
  await until(
    `document.querySelector('.generation-full-text') && document.querySelector('.generation-full-text').textContent!==${JSON.stringify(content)}`,
    'navigate in place',
  );
  await writeScreenshot(send, 'inline-context.png');
  await click('.generation-detail [aria-label=返回]');
  await wait(180);
  assert.equal(await selected(), 'context');
  assert.ok(
    Math.abs((await js(`document.querySelector('.generation-cards').scrollTop`)) - before) < 3,
    'list retained scroll',
  );
  await show('subagents');
  await until(`!!document.querySelector('[data-child-id=child0]')`, 'children');
  assert.ok(
    await js(
      `document.querySelectorAll('[data-child-id]').length<25 && fixture.calls.filter(c=>c.path.endsWith('/sessions')).at(-1).limit===30`,
    ),
  );
  await middle('.subagent-open');
  assert.equal(await selected(), 'subagents');
  await open('child:child0');
  await until(`!!document.querySelector('.sp-detail .readonly-transcript')`, 'child preview');
  await open('subagents');
  assert.equal(
    await js(`fixture.calls.filter(c=>c.path.endsWith('/sessions')&&c.limit===30).length`),
    1,
    'child list retained',
  );
  assert.equal(
    await js(`fixture.calls.filter(c=>c.path.endsWith('/tasks')&&c.limit===40).length`),
    0,
    'no task page while visiting children',
  );
  await js(`document.querySelector('.subagent-panel .panel-list-scroll').scrollTop=99999`);
  await wait(300);
  await js(`document.querySelector('.subagent-more button').click()`);
  await until(
    `fixture.calls.some(c=>c.path.endsWith('/sessions')&&c.start===30) && document.querySelectorAll('[data-child-id]').length<25`,
    'second child page',
  );
  await js(`document.querySelector('.subagent-panel .panel-list-scroll').scrollTop=99999`);
  await until(
    `document.querySelector('[data-child-id=child59]') && document.querySelectorAll('[data-child-id]').length<25`,
    'virtual children at bottom',
  );
  const preview = '.tasks-embedded .readonly-transcript .chatlog';
  const child = '[data-child-id=child58] .subagent-open';
  // Open before the list's delayed scroll-end read, which runs while the list is hidden.
  const listTop = await js(`(() => {
    const list = document.querySelector('.subagent-panel .panel-list-scroll');
    const top = list.scrollTop;
    list.dispatchEvent(new Event('scroll'));
    document.querySelector('${child}').click();
    return top;
  })()`);
  await until(`document.querySelector('${preview}')?.scrollTop > 600`, 'inline transcript loaded at tail');
  await js(`{
    const el=fixture.preview=document.querySelector('${preview}');
    el.dispatchEvent(new WheelEvent('wheel',{bubbles:true,deltaY:-500}));
    el.scrollTop-=500;
  }`);
  await until(`fixture.preview.dataset.following==='false'`, 'reading earlier messages');
  const reading = await js('fixture.preview.scrollTop');
  async function returnToChild() {
    await open('subagents');
    assert.ok(
      await js(`fixture.preview.offsetHeight>0 && !window.childSignal.aborted`),
      'same preview reactivated',
    );
    assert.equal(
      await js(`document.querySelector('.tasks-embedded-title').textContent.trim()`),
      '预览任务 58',
    );
    assert.ok(Math.abs((await js('fixture.preview.scrollTop')) - reading) < 3, 'retained transcript scroll');
  }
  await show('library');
  assert.equal(await selected(), 'library');
  assert.ok(
    await js(`!fixture.preview.offsetHeight && window.childSignal.aborted`),
    'hidden preview pauses events',
  );
  await returnToChild();
  await show('background');
  await until(`!!document.querySelector('.task-open')`, 'tasks');
  assert.ok(
    await js(`!fixture.preview.offsetHeight && !document.querySelector('.tasks-embedded-title')`),
    'background has its own header',
  );
  assert.ok(
    await js(
      `document.querySelectorAll('.task-row').length<25 && fixture.calls.filter(c=>c.path.endsWith('/tasks')&&c.limit===40).length===1`,
    ),
  );
  await until(
    `fixture.calls.some(c=>c.path.endsWith('/tasks')&&c.limit===0 && !c.action)`,
    'unchanged list probes revision',
  );
  assert.equal(await js(`fixture.calls.filter(c=>c.path.endsWith('/tasks')&&c.limit===40).length`), 1);
  await middle('.task-open');
  assert.equal(await selected(), 'background');
  assert.equal(await js(`fixture.calls.filter(c=>c.action==='show').length`), 0);
  await open('task:task0');
  await until(`document.querySelector('.sp-detail .task-output')?.textContent==='done'`, 'task output');
  await open('background');
  assert.equal(await js(`!!document.querySelector('.task-detail')`), false);
  await js(`document.querySelector('.task-list-scroll').scrollTop=28500`);
  await until(
    `fixture.calls.some(c=>c.path.endsWith('/tasks')&&c.start>=360)&&[...document.querySelectorAll('.task-cmd')].some(c=>c.textContent.includes('task 4'))`,
    'jump to a distant page',
  );
  assert.ok(
    await js(
      `!fixture.calls.some(c=>c.path.endsWith('/tasks')&&c.start===160)&&document.querySelectorAll('.task-row').length<25`,
    ),
    'no intermediate page fetch',
  );
  await js(
    `{const q=document.querySelector('.task-toolbar input');q.value='task 789';q.dispatchEvent(new Event('input'))}`,
  );
  await until(
    `document.querySelectorAll('.task-row').length===1 && document.querySelector('.task-cmd').textContent==='echo task 789'`,
    'server-side search',
  );
  await click('.task-open');
  await until(
    `document.querySelector('.task-command-box code')?.textContent==='echo task 789'`,
    'inline task',
  );
  await click('.tasks-embedded-bar [aria-label=返回]');
  await until(`document.querySelector('.task-open')?.offsetWidth>0`, 'back to filtered list');
  assert.equal(await js(`document.querySelector('.task-toolbar input').value`), 'task 789');
  await returnToChild();
  await click('.tasks-embedded-bar [aria-label=返回]');
  await until(
    `document.querySelector('${child}')?.offsetHeight>0 && !fixture.preview.isConnected`,
    'back to paged child list',
  );
  assert.equal(await js(`document.querySelector('.subagent-panel .panel-list-scroll').scrollTop`), listTop);
  await click(child);
  await until(`document.querySelector('${preview}')?.offsetHeight>0`, 'reopened child');
  await js(`document.querySelector('.sp-tab[data-tab-id=subagents] .sp-tab-close').click()`);
  await until(
    `!document.querySelector('${preview}')`,
    'closing subagents discards preview even with background open',
  );
  await show('subagents');
  await until(
    `document.querySelector('.subagent-panel')?.offsetHeight>0`,
    'new subagents tab starts at list',
  );
});
