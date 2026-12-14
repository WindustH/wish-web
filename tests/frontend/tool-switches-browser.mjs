import { writeScreenshot } from '../artifacts.mjs';
import { browserSession } from './browserFixture.mjs';
// Tool delivery controls: dependent Task state and desktop/mobile layout.
// Run: node tests/run.mjs browser tool-switches-browser.mjs (CHROME may override the executable).
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createFixtureServer as createServer } from './browserFixture.mjs';
import vue from '@vitejs/plugin-vue';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const html = `<!doctype html><html data-theme="dark"><meta name="viewport" content="width=device-width, initial-scale=1"><body><div id="app"></div><script type="module">
import {createApp,h,ref} from 'vue';
import {TooltipProvider} from 'reka-ui';
import {extensionSwitchRows} from '/src/extensions/settings.ts';
import BuiltinToolSettings from '/src/domain/settings/BuiltinToolSettings.vue';
import ProviderIcon from '/src/domain/providers/ProviderIcon.vue';
import '/src/styles/tokens.css';import '/src/styles/base.css';import '/src/styles/components.css';import '/src/domain/settings/settings.css';
const tools=ref({shell:true,script_permissions:{blobs:7,shell:7,workspace:63,directories:[]},task_delivery:'command',history_search:true,history_search_delivery:'command',web_fetch:true,web_search:true,ask_user:true,mcp:true,skills:true,sessions:true});
window.fixture={tools};
createApp({render:()=>h(TooltipProvider,{},()=>h('div',{class:'settings'},[h(ProviderIcon,{brand:'RunningHub',id:'runninghub-icon'}),h(BuiltinToolSettings,{execution:'Parallel',background:true,extensionRows:extensionSwitchRows.value,modelValue:tools.value,'onUpdate:modelValue':value=>tools.value=value})]))}).mount('#app');
</script></body></html>`;
const server = await createServer({ configFile: false, root: process.cwd(), plugins: [vue(), {
  name: 'chat-regression', configureServer(server) { server.middlewares.use('/__tool_switches', async (_, res) => {
    res.setHeader('content-type', 'text/html'); res.end(await server.transformIndexHtml('/__tool_switches', html));
  }); },
}], server: { host: '127.0.0.1', port: 0 }, optimizeDeps: { entries: ['src/domain/settings/ToolSwitchRows.vue'], include: ['vue', '@mdit/plugin-tex', '@tanstack/vue-virtual', 'dompurify', 'markdown-it', 'motion-v', 'reka-ui', 'temml', 'vue-router'] } });
await browserSession(server, async ({ port, send, js, until, click, exceptions }) => {
  await send('Runtime.enable');await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await send('Emulation.setTouchEmulationEnabled',{enabled:true});
  await send('Page.navigate',{url:`http://127.0.0.1:${port}/__tool_switches`});
  await until('!!document.querySelector(".tool-settings-entry")','tools entry');
  const contextSwitch = '[data-setting=context] [role=switch]';
  assert.equal(await js(`!!document.querySelector('${contextSwitch}')`), false, 'older server omits context');
  await js('fixture.tools.value.context=false');
  await until(`!!document.querySelector('${contextSwitch}')`, 'context capability present');
  const choose = async (key, mode) => {
    await click(`[data-tool="${key}"] .delivery-select`);
    await until(`!!document.querySelector('[role="option"][data-value="${mode}"]')`, 'delivery options');
    await click(`[role="option"][data-value="${mode}"]`);
    await until('!document.querySelector("[role=listbox]")','selection closes');
  };
  for (const width of [390,1200]) {
    await send('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:width===390});
    await sleep(100);
    assert.ok(await js('!!document.querySelector("[role=switch][aria-label=Shell]") && !document.querySelector(".delivery-select")'),'Shell stays on the parent page');
    assert.equal(await js('fixture.tools.value.context'), false);
    const info = '[data-setting=context] .set-field-heading .setting-help-icon';
    const point = await js(`(()=>{
      const button=document.querySelector('${info}'), control=document.querySelector('${contextSwitch}');
      const box=button.getBoundingClientRect(), row=control.closest('.set-row');
      const description=document.getElementById(control.getAttribute('aria-describedby'));
      return {x:box.x+box.width/2,y:box.y+box.height/2,compact:!row.querySelector('small') && box.width>0 &&
        box.right<control.getBoundingClientRect().left && description?.textContent.includes('JavaScript')};
    })()`);
    assert.equal(point.compact,true,'context hint is collapsed into a labelled icon, separate from the switch');
    const toggleHint=async()=>{
      await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:point.x,y:point.y}]});
      await send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    };
    await writeScreenshot(send,`context-compact-${width}.png`);
    if(width===390) await toggleHint();
    else await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:point.x,y:point.y});
    await until(`document.querySelector('.setting-help-popup')?.textContent.match(/产生费用|incur charges/)`, 'cost disclosure on tap or hover');
    await sleep(220);
    await writeScreenshot(send,`context-hint-${width}.png`);
    if(width===390) await toggleHint();
    else await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:1,y:1});
    await until(`!document.querySelector('.setting-help-popup')`, 'context help closes');
    assert.equal(await js('fixture.tools.value.context'),false,'help does not change the grant');
    await click(contextSwitch);
    await until('fixture.tools.value.context === true && fixture.tools.value.shell', 'context enabled with shell');
    await click('[data-setting=builtin]');
    const page = '.tool-settings-dialog';
    await until(`document.querySelector('${page}')?.querySelectorAll('.delivery-select').length===6`, 'built-in delivery menus');
    assert.equal(await js(`document.querySelector('${page}').querySelector('[role=switch]')===null`),true);
    assert.equal(await js('document.documentElement.scrollWidth<=innerWidth'),true);
    assert.ok(await js(`Array.from(document.querySelectorAll('[data-tool]')).every(row=>{
      const bounds=row.getBoundingClientRect(),control=row.querySelector('.delivery-select').getBoundingClientRect();
      return control.width>=85 && control.left>=bounds.left && control.right<=bounds.right+1;
    })`),'delivery controls fit their rows');
    await choose('sessions','tool');
    await until('fixture.tools.value.sessions && fixture.tools.value.sessions_delivery==="tool"','session direct mode');
    await choose('browser','tool');
    await until('fixture.tools.value.browser && fixture.tools.value.browser_delivery==="tool"','browser direct mode');
    await choose('blob','off');
    await until('fixture.tools.value.blob===false','disable Blob');
    await choose('blob','command');
    await choose('task','tool');
    assert.equal(await js('fixture.tools.value.task_delivery'),'tool');
    const back = '.tool-settings-dialog .modal-foot button';
    await click(back);
    await until('!document.querySelector(".delivery-select")','back to parent');
    await click('[role=switch][aria-label=Shell]');
    await until('!fixture.tools.value.shell && fixture.tools.value.context', 'changing shell retains context');
    await click(contextSwitch);
    await until('!fixture.tools.value.context && !fixture.tools.value.shell', 'context disabled separately');
    assert.ok(await js(`['mcp','skills'].every(key=>{const el=document.querySelector('[data-setting='+key+'] [role=switch]');return el.disabled&&el.getAttribute('aria-checked')==='false'&&fixture.tools.value[key]})`),'shell-only settings are inactive, not forgotten');
    await js(`Object.assign(fixture.tools.value.script_permissions,{mcp:false,skills:false})`);
    for (const key of ['mcp','skills']) {
      const selector=`[data-setting=${key}] [role=switch]`;
      await until(`!document.querySelector('${selector}').disabled`,key+' available in JavaScript');
      await click(selector);
      await until(`fixture.tools.value.script_permissions.${key}===true`,key+' explicitly granted');
      await click(selector);
      await until(`fixture.tools.value.script_permissions.${key}===false && fixture.tools.value.${key}===true`,key+' grant does not change Shell');
    }
    await js('delete fixture.tools.value.script_permissions.mcp;delete fixture.tools.value.script_permissions.skills');
    await click('[data-setting=builtin]');
    await until('document.querySelector("[data-tool=task] button")?.disabled===true','Task follows Shell off');
    await click('[data-tool=blob] .delivery-select');
    await until('document.querySelector("[data-value=command]")?.hasAttribute("data-disabled")===false','commands available in script mode');
    await click('[data-value=tool]');
    await click(back);
    await until('!document.querySelector(".delivery-select")','back to Shell');
    await click('[data-setting=script]');
    await until('document.querySelectorAll(".bits input").length===18','permission matrix');
    assert.equal(await js('document.querySelectorAll(".bits input:disabled").length'),6);
    assert.equal(await js('document.querySelector(".permissions").scrollWidth<=document.querySelector(".permissions").clientWidth'),true);
    await sleep(220);
    assert.equal(await js(`document.querySelector('[data-root="/memory"]')===null`),true);
    const workspace = '[data-root="/workspace"]';
    const dirs = 'fixture.tools.value.script_permissions.directories';
    assert.equal(await js(`document.querySelectorAll('${workspace} :checked').length`),6,'workspace starts with all six permissions');
    assert.equal(await js(`document.querySelectorAll('.permissions p').length`),0,'help collapsed');
    await writeScreenshot(send, `permissions-${width}.png`);
    if(width===390){
      const tip=`${workspace} .setting-help-icon`;
      const point=await js(`(()=>{const r=document.querySelector('${tip}').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`);
      const tap=async()=>{await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});await send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})};
      await tap();
      await until('document.querySelector(".setting-help-popup")?.textContent.match(/专属目录|Private to this session/)','workspace help on touch');
      await writeScreenshot(send, 'permissions-tip.png');
      await tap();
      await until('!document.querySelector(".setting-help-popup")','second tap closes help');
    }
    const bit = n=>click(`${workspace} label:nth-child(${n}) input`);
    const permissions = 'fixture.tools.value.script_permissions';
    await bit(3);
    assert.deepEqual(await js(`[${permissions}.workspace,${permissions}.blobs,${dirs}.length]`),[59,7,0],'only workspace read changed');
    await bit(3);
    await js(`${dirs}=Array.from({length:32},(_,i)=>({path:'/tmp/'+i,permissions:7}))`);
    await until(`document.querySelector('.permissions .add button').disabled && document.querySelectorAll('${workspace} input:enabled').length===6`,'full allowlist does not lock workspace');
    await bit(6);
    assert.deepEqual(await js(`[${permissions}.workspace,${permissions}.blobs,${dirs}.length]`),[31,7,32],'no slot consumed or directory changed');
    await bit(6);
    await js(`${dirs}=[]`);
    await js(`(()=>{const path=document.querySelector('.permissions .add input');path.value='/home/test';path.dispatchEvent(new Event('input',{bubbles:true}));})()`);
    await js(`document.querySelector('.permissions .add button').scrollIntoView({block:'center'})`);
    await click('.permissions .add button');
    await until('fixture.tools.value.script_permissions.directories[0]?.permissions===7','read-only grant');
    await click('[data-root="/home/test"] label:last-child input');
    await until('fixture.tools.value.script_permissions.directories[0]?.permissions===39','per-directory delete');
    await click('[data-root="/home/test"] header button');
    await until('!fixture.tools.value.script_permissions.directories.length','remove grant');
    await click(back);
    await until('!document.querySelector(".permissions")','back to Shell');
    await click('[role=switch][aria-label=Shell]');
    await click('[data-setting=builtin]');
    await until('document.querySelector("[data-tool=task] button")?.disabled===false','Task follows Shell on');
    assert.equal(await js('fixture.tools.value.task_delivery'),'tool','prior Task mode survives');
    await click(back);
    await until('!document.querySelector(".delivery-select")','close editor');
  }
  assert.ok(await js(`(()=>{const icon=document.querySelector('#runninghub-icon');const css=getComputedStyle(icon);return icon.tagName==='SPAN'&&css.maskImage.includes('svg')&&css.backgroundColor===css.color;})()`),'RunningHub uses the same monochrome theme mask as other providers');
  assert.deepEqual(exceptions,[]);
  console.log(JSON.stringify({ok:true,checks:['Task three states','Shell follows and restores','desktop and mobile tool dialog','six delivery dropdowns']}));
});
