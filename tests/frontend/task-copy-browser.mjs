import assert from 'node:assert/strict';
import { browserFixture } from './browserFixture.mjs';
import { writeScreenshot } from '../artifacts.mjs';

const html = String.raw`<!doctype html><html data-theme="dark"><meta name="viewport" content="width=device-width,initial-scale=1"><body><div id="app"></div><script type="module">
import IslandSidebar from '/src/ui/components/IslandSidebar.vue';
import {createApp,h,ref} from 'vue';import {TooltipProvider} from 'reka-ui';
import Tasks from '/src/features/sessions/SessionTasks.vue';
import {registerBrowserPlatform} from '/src/platform/browser/index.ts';import {use} from '/src/platform/index.ts';
import {createBackLayers,setBackLayers} from '/src/ui/backLayers.ts';
import {applyTokens} from '/src/ui/applyTokens.ts';
import '/src/styles/tokens.css';import '/src/styles/base.css';import '/src/styles/components.css';
registerBrowserPlatform({namespace:'task-copy',version:1});applyTokens();
const copied=[], unexpected=[];use('clipboard',{writeText:async text=>copied.push(text)});
const commands={running:'sleep 30\necho ready',ok:'printf "%s\\n" "$HOME"\n'+Array.from({length:20},(_,i)=>'echo line-'+i).join('\n')};
const tasks=Object.entries(commands).map(([id,command])=>({task_id:id,command,background:true,started_at:Date.now()-15000,
 process:{status:id==='running'?'running':'exited',exit_code:id==='running'?null:0,term_signal:null,error:null}}));
window.fetch=async(url,options={})=>{
 if(new URL(String(url),location.href).pathname.endsWith('/tasks')){
  if(!options.method||options.method==='GET')return Response.json({running:1,total:2,matched:2,matched_running:1,revision:'1',tasks});
  const body=JSON.parse(options.body||'{}');
  if(body.action==='show') return Response.json(tasks.find(t=>t.task_id===body.task_id));
  if(body.operation?.operation==='poll')return Response.json({text:'done',output_bytes:4,next_offset:4,process:tasks.find(t=>t.task_id===body.operation.execution_id).process});
  unexpected.push(body);
 }
 return new Response(null,{status:404});
};
setBackLayers(createBackLayers(window));const mobile=ref(false),open=ref(true);
createApp({render:()=>h(TooltipProvider,{},()=>h('div',{id:'workspace',style:'position:relative;display:flex;justify-content:flex-end;margin-left:auto;width:100vw;height:100dvh'},h(IslandSidebar,{title:'Tasks',open:open.value,overlay:mobile.value,onClose:()=>open.value=false,onBack:()=>open.value=false},()=>h(Tasks,{session:'fixture',open:open.value,mobile:mobile.value,onClose:()=>open.value=false}))))}).mount('#app');
window.fixture={commands,copied,unexpected,mobile,open};
</script></body></html>`;

await browserFixture(html, async ({ js, until, send, click }) => {
  await until('document.querySelectorAll(".task-row").length===2', 'running and finished rows');
  assert.equal(await js('document.querySelectorAll(".task-row .task-row-btn.stop").length'), 0);
  assert.equal(await js(`document.querySelector('.task-row .task-row-actions [aria-label="删除记录"]')`), null);
  for (const [layout, width] of [
    ['desktop', 1100],
    ['sidebar', 270],
    ['mobile', 390],
  ]) {
    if (layout === 'mobile') {
      await send('Emulation.setDeviceMetricsOverride', { width, height: 844, deviceScaleFactor: 1, mobile: true });
    }
    await js(
      `document.querySelector('#workspace').style.width='${width}px';fixture.mobile.value=${layout === 'mobile'}`,
    );
    await until(
      layout === 'desktop'
        ? 'innerWidth===1100 && !!document.querySelector(".island-sidebar:not(.island-overlay)")'
        : `document.querySelector('.island-${layout === 'mobile' ? 'sheet' : 'drawer'}')?.getBoundingClientRect().width===${width}`,
      layout + ' dimensions',
    );
    await js(`Promise.all(document.querySelector('.island-sidebar').getAnimations().map(a=>a.finished))`);
    assert.ok(
      await js(`Array.from(document.querySelectorAll('.task-row')).every(row=>{
      const open=row.querySelector('.task-open'),actions=row.querySelector('.task-row-actions');
      const [copy,arrow]=actions.children;
      if(actions.children.length!==2 || !copy.matches('.copy-btn[aria-label="复制命令"]') || !arrow.matches('.task-chevron') || open.nextElementSibling!==actions)return false;
      const r=row.getBoundingClientRect(),c=copy.getBoundingClientRect(),a=arrow.getBoundingClientRect();
      return c.left>=open.getBoundingClientRect().right-1 && c.top>=r.top && c.bottom<=r.bottom && a.left>=c.right && a.right<=r.right && r.right<=innerWidth && Math.abs(c.top+c.height/2-a.top-a.height/2)<=1;
    })`),
      `${layout}: copy and chevron stay aligned beside the open button`,
    );
    await writeScreenshot(send, `task-copy-${layout}.png`);
  }

  for (const tone of ['running', 'ok']) {
    const row = `.task-row[data-tone="${tone}"]`;
    const command = await js(`fixture.commands.${tone}`);
    await click(`${row} .copy-btn`);
    await until(`fixture.copied.at(-1)===fixture.commands.${tone}`, `${tone} copies full multiline command`);
    assert.equal(await js('!!document.querySelector(".task-detail")'), false, 'copy does not open task');
    await click(`${row} .task-open`);
    await until('!!document.querySelector(".task-detail .task-command-box .copy-btn")', 'details open');
    if (tone === 'running') {
      assert.deepEqual(
        await js(`Array.from(document.querySelectorAll('.task-controls button'),b=>b.textContent.trim())`),
        ['终止', '强杀'],
      );
      assert.ok(
        await js(`(()=>{const stop=document.querySelector('.task-controls button'),kill=stop.nextElementSibling;
        const a=stop.getBoundingClientRect(),b=kill.getBoundingClientRect();return kill.matches('.danger') && Math.max(b.left-a.right,b.top-a.bottom)>=8})()`),
        'force kill is marked as dangerous and separated from stop',
      );
    } else {
      assert.equal(await js(`document.querySelector('.task-controls button').textContent.trim()`), '重跑');
      assert.ok(await js(`!!document.querySelector('.task-controls button[aria-label="删除记录"]')`));
    }
    const count = await js('fixture.copied.length');
    await click('.task-command-box .copy-btn');
    await until(`fixture.copied.length===${count + 1}`, 'detail clipboard write');
    assert.equal(await js('fixture.copied.at(-1)'), command);
    if (tone === 'running') await js('history.back()');
    else await click('.tasks-embedded-bar [aria-label="返回"]');
    await until(
      'document.querySelectorAll("#session-sidebar .task-row").length===2',
      'Back retraces task opened from list',
    );
  }
  await js(`document.querySelector('.tasks-embedded-bar [aria-label="运行后台命令"]').click()`);
  await until('!!document.querySelector(".task-launch")', 'launch form opened');
  await js('history.back()');
  await until(
    '!!document.querySelector("#session-sidebar") && !document.querySelector(".task-launch")',
    'Back closes launch form only',
  );
  await js('history.back()');
  await until('!fixture.open.value && !document.querySelector("#session-sidebar")', 'empty task history closes sheet');
  await js('fixture.open.value=true');
  await until('!!document.querySelector("#session-sidebar .task-open")', 'new task visit');
  await js(`document.querySelector('.task-row[data-tone="ok"] .task-open').click()`);
  await until('!!document.querySelector(".task-detail")', 'finished task opened');
  await js('document.querySelector(".island-close").click()');
  await until('!document.querySelector("#session-sidebar")', 'explicit close');
  await js('fixture.open.value=true');
  await until(
    `document.querySelector('#session-sidebar .task-command-box code')?.textContent===fixture.commands.ok`,
    'new visit at remembered task detail',
  );
  await js('history.back()');
  await until(
    '!fixture.open.value && !document.querySelector("#session-sidebar")',
    'no invented task list when opening directly at details',
  );
  assert.deepEqual(await js('fixture.unexpected'), [], 'opening and copying never mutate tasks');
  console.log('Task rows: safe actions and alignment in three layouts, full command copy, and detail controls passed');
});
