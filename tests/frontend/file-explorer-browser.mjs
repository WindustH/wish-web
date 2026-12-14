// Exercise the explorer through the real conversation, launcher, side pane and composer.
import assert from 'node:assert/strict';
import { browserFixture } from './browserFixture.mjs';
import { writeScreenshot } from '../artifacts.mjs';

const html = `<!doctype html><html data-theme="dark"><meta name="viewport" content="width=device-width,initial-scale=1">
<body><div id="app"></div><script type="module">
import {createApp,h} from 'vue';
import {createRouter,createMemoryHistory,RouterView} from 'vue-router';
import {TooltipProvider} from 'reka-ui';
import {registerBrowserPlatform} from '/src/platform/browser/index.ts';
import {use} from '/src/platform/index.ts';
import '/src/generated/fonts/maple.css';
import ChatPane from '/src/features/sessions/ChatPane.vue';
import {chat} from '/src/core/state/chatSlice.ts';
import {sessionView} from '/src/core/api/projections.ts';
import '/src/styles/tokens.css'; import '/src/styles/base.css'; import '/src/styles/layout.css';
import '/src/styles/components.css'; import '/src/styles/features.css';
registerBrowserPlatform({namespace:'file-explorer',version:1});
window.__BUILD_ID__='fixture';
const snapshot={session:{id:'s1',cwd:'/work/atlas',name:'项目目录',provider:'mock',revision:1},
  status:{phase:'Idle',running:false,config:{model:'model-one'},metadata:{},queue_count:0}};
const folders={
  '/work/atlas':[['.git','assets','docs','src','tests'],['.env','LICENSE','README.md','package.json','vite.config.ts']],
  '/work/atlas/src':[['components','domain','pages','styles'],['App.vue','main.ts','palette.css','routes.ts','settings.json']],
  '/work/atlas/docs':[['Design files'],['Guide.md']],
  '/work/atlas/docs/Design files':[[],[]],
  '/work/atlas/tests':[[],Array.from({length:5000},(_,i)=>'case-'+i+'.ts')],
};
const links=[],reads=[];
const id='a'.repeat(64);
use('clipboard',{writeText:async path=>window.copied=path});
window.fetch=async(input,init)=>{
  const url=new URL(String(input),location.href),path=url.pathname;
  if(path==='/api/directories'){
    const dir=url.searchParams.get('path');reads.push(dir);
    if(!folders[dir])return Response.json({error:{code:'request.invalid',message:'Not a folder'}},{status:400});
    return Response.json({path:dir,parent:dir.slice(0,dir.lastIndexOf('/')),directories:folders[dir][0],files:folders[dir][1]});
  }
  if(path.endsWith('/blobs/link')){
    links.push(JSON.parse(init.body));return Response.json({id,linked:true,mime_type:'text/plain',byte_count:10});
  }
  if(path.endsWith('/meta'))return Response.json({id,name:'main.ts',mime_type:'text/plain',byte_count:10,version:'1'});
  if(path.endsWith('/'+id))return new Response('const x=1;');
  if(path.endsWith('/tasks'))return Response.json({tasks:[],running:0});
  return Response.json({items:[]});
};
chat.open=async id=>{chat.sessionId.value=id;chat.snapshot.value=sessionView(snapshot);chat.loadingInitial.value=false;};
const router=createRouter({history:createMemoryHistory(),routes:[{path:'/s/:id',name:'chat',component:ChatPane}]});
await router.push('/s/s1');
createApp({render:()=>h(TooltipProvider,{},()=>h('main',{class:'sessions-split',style:'display:flex;width:100vw;height:100dvh'},h(RouterView)))}).use(router).mount('#app');
window.fixture={chat,links,reads};
</script></body></html>`;

await browserFixture(html,async({js,send,until,click})=>{
  const resize=width=>send('Emulation.setDeviceMetricsOverride',{width,height:800,deviceScaleFactor:1.5,mobile:width<900});
  const shown=selector=>until(`document.querySelector(${JSON.stringify(selector)})?.offsetWidth>0`,selector);
  const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  await resize(1340);
  await click('[data-sidebar-toggle]');
  await shown('.launcher-pane');
  await js(`[...document.querySelectorAll('.launcher-row')].find(el=>el.textContent.includes('本地文件')).click()`);
  await shown('.explore-tree .explore-item');
  const tree=name=>'.explore-tree .explore-item[title="/work/atlas/'+name+'"]';
  const item=name=>'.explore-list .explore-item[title="/work/atlas/'+name+'"]';
  assert.deepEqual(await js('fixture.reads'),['/work/atlas']);
  assert.equal(await js('!!document.querySelector(".file-picker-modal")'),false);
  await click(tree('src'));
  await shown(item('src/main.ts'));
  await js('document.fonts.ready.then(()=>true)');
  await wait(350);
  assert.ok(await js(`(() => {
    const row=document.querySelector('.explore-tree .selected');
    const fg=getComputedStyle(row.querySelector('.explore-item')).color;
    return ['.nf-file-icon','.explore-expand svg'].every(sel=>getComputedStyle(row.querySelector(sel)).color===fg);
  })()`),'folder and disclosure icons follow the selected path');
  await writeScreenshot(send,'desktop.png');
  assert.equal(await js('fixture.links.length'),0,'browsing does not link any file');
  const menu=async(selector,index,longPress=false)=>{
    const p=await js(`(()=>{const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()`);
    if(longPress){
      await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[p]});
      await shown('[role=menuitem]');
      await send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    }else{
      for(const type of ['mousePressed','mouseReleased'])await send('Input.dispatchMouseEvent',{type,...p,button:'right',clickCount:1});
    }
    await shown('[role=menuitem]');await wait(180);
    if(selector===item('src/main.ts') && index===1)await writeScreenshot(send,'actions.png');
    await js(`document.querySelectorAll('[role=menuitem]')[${index}].click()`);
    await until('!document.querySelector("[role=menuitem]")','menu closes');
  };
  await menu(item('src/main.ts'),1);
  assert.equal(await js('window.copied'),'/work/atlas/src/main.ts');
  await menu('.file-explorer .address',0);
  assert.equal(await js('window.copied'),'/work/atlas/src');
  await menu(item('src/main.ts'),2);
  await shown('.file-mention-token');
  assert.deepEqual(await js('fixture.links'),[{path:'/work/atlas/src/main.ts',temporary:true}]);
  await menu(tree('docs'),1);
  await until('document.querySelector(".composer-input").textContent.includes("@/work/atlas/docs")','directory inserted at caret');
  assert.equal(await js('fixture.links.length'),1,'directory mention is not uploaded');
  await click(item('src/main.ts'));
  await shown('.sp-tab.active[data-tab-id^="file:"]');
  await click('.sp-tab[data-tab-id=explorer]');
  await shown(item('src/main.ts'));
  await click('.explore-bar button[aria-label="后退"]');
  await shown(item('README.md'));
  assert.equal(await js('!!document.querySelector("[title*=\\\".env\\\"]")'),false);
  await click('.explore-bar button[aria-pressed]');await shown(item('.env'));
  await click(tree('tests'));await shown(item('tests/case-0.ts'));
  assert.ok(await js('document.querySelectorAll(".explore-list .explore-item").length<60'));
  await js(`const filter=document.querySelector('.file-explorer .filter input');filter.value='case-4999';filter.dispatchEvent(new Event('input'))`);
  await shown(item('tests/case-4999.ts'));
  await click('.file-explorer .address');
  await js(`const address=document.querySelector('input.address');address.value='/work/atlas/src';address.dispatchEvent(new Event('input'));address.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}))`);
  await shown(item('src/main.ts'));
  await resize(390);
  await send('Emulation.setTouchEmulationEnabled',{enabled:true});
  await wait(450);await shown(item('src/main.ts'));
  await writeScreenshot(send,'mobile.png');
  await menu(item('src/App.vue'),1,true);
  assert.equal(await js('window.copied'),'/work/atlas/src/App.vue');
  console.log('Launcher, tree, header, clipboard, file and folder mentions, preview tab, history, 5000 files and phone long press passed');
});
