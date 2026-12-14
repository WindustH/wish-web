import assert from 'node:assert/strict';
import { browserFixture } from './browserFixture.mjs';

const html = `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><div id="app"></div><script type="module">
import {createApp,h,ref} from 'vue';
import {createRouter,createMemoryHistory} from 'vue-router';
import {TooltipProvider} from 'reka-ui';
import SessionList from '/src/features/sessions/SessionList.vue';
import Archives from '/src/features/data/ArchivesList.vue';
import {sessions} from '/src/core/state/sessionsSlice.ts';
import {chat} from '/src/core/state/chatSlice.ts';
import {saveAttachmentDrafts,attachmentDraftsFor} from '/src/core/attachments.ts';
import {setBaseUrl} from '/src/core/api/client.ts';
import {bus} from '/src/core/bus.ts';
import {i18n} from '/src/core/i18n/index.ts';
import {registerBrowserPlatform} from '/src/platform/browser/index.ts';
import {createBackLayers,setBackLayers} from '/src/ui/backLayers.ts';
import '/src/styles/tokens.css';import '/src/styles/base.css';import '/src/styles/components.css';import '/src/styles/features.css';
registerBrowserPlatform({namespace:'folder-release',version:1});setBaseUrl('/api');setBackLayers(createBackLayers(window));
i18n.setLocale('en');
const empty={render:()=>null};
const router=createRouter({history:createMemoryHistory(),routes:[{path:'/s/:id',name:'chat',component:empty},{path:'/sessions',name:'sessions',component:empty},{path:'/new',name:'new-chat',component:empty}]});
await router.push('/s/reading');
chat.setDraft('unsent note','reading');
saveAttachmentDrafts('reading',[{kind:'file', mime:'text/plain', bytes:new ArrayBuffer(8)}]);
const folder={id:'work',name:'Course',items:1,parent:null};
const record={archive_id:'folder-zip',folder_id:'work',name:'Course',kind:'folder',archived_at:1,archive_bytes:42,original_bytes:84};
const data={removed:false,records:[],changed:0,requests:[],downloads:[],reject:true};
bus.on('archives.changed',()=>data.changed++);
HTMLAnchorElement.prototype.click=function(){data.downloads.push({href:this.href,name:this.download})};
window.fetch=async (input,opts)=>{
  const url=new URL(input,location.href);
  if(url.pathname==='/api/folders/work/preview')return Response.json({sessions:7,subfolders:3,revision:'confirmed'});
  if(url.pathname==='/api/folders/work/archive' || url.pathname==='/api/folders/work'){
    data.requests.push([opts.method,url.pathname,url.searchParams.get('revision')]);
    if(data.reject)return Response.json({error:{code:data.reject==='other'?'unknown.conflict':'folder.contents_changed',message:'Different diagnostic'}},{status:409});
    data.removed=true;
    const archive=opts.method==='POST'?record:null;
    if(archive)data.records.push(archive);
    return Response.json({session_ids:['reading', 'other','a','b','c','d','e'],subfolders:3,archive});
  }
  if(url.pathname==='/api/folders')return Response.json(data.removed?[]:[folder]);
  if(url.pathname==='/api/archives/folder-zip' && opts.method==='DELETE'){data.records=[];return new Response(null,{status:204});}
  if(url.pathname==='/api/archives/folder-zip/download-grant')return Response.json({download_url:'/api/archives/folder-zip/download?sig=example'});
  if(url.pathname==='/api/archives')return Response.json({items:data.records,next:null});
  return Response.json({items:data.removed?[]:[{kind:'folder',folder}],next:null});
};
const archives=ref(false);
createApp({render:()=>h(TooltipProvider,null,()=>h('div',{class:'shell',style:'display:flex;width:390px;height:720px'},[archives.value?h(Archives,{revision:0}):h(SessionList)]))}).use(router).mount('#app');
window.fixture={archives,router,data,sessions,chat,i18n,attachmentDraftsFor};
</script>`;

await browserFixture(html, async ({ js, until, click, send }) => {
  const dialog = '[role=dialog]';
  const openMenu = async () => {
    await until('!!document.querySelector(".sl-folder .sl-row")', 'folder at root');
    if (await js("matchMedia('(pointer:coarse)').matches")) {
      await until(
        `(() => {
        const row=document.querySelector('.sl-folder .sl-row');
        if(!row)return false;
        const r=row.getBoundingClientRect();
        return row.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
      })()`,
        'folder row receives touch after the previous dialog closes',
      );
      const touch = await js(
        "(() => {const r=document.querySelector('.sl-folder .sl-row').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()",
      );
      await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [touch] });
      await until('!!document.querySelector("[role=menuitem]")', 'long press opens folder menu');
      await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } else {
      await until(
        `(() => {
          const button = document.querySelector('.sl-folder .sl-menu-trigger');
          if (!button) return false;
          button.click();
          return true;
        })()`,
        'desktop folder menu trigger mounted',
      );
    }
    await until('!!document.querySelector("[role=menuitem]")', 'folder menu');
    const labels = await js('[...document.querySelectorAll("[role=menuitem]")].map(el=>el.textContent.trim())');
    assert.deepEqual(labels.slice(-2), ['Archive folder…', 'Delete folder']);
  };
  const choose = (label) =>
    js(
      `[...document.querySelectorAll('[role=menuitem]')].find(el=>el.textContent.trim()===${JSON.stringify(label)}).click()`,
    );
  await openMenu();
  await choose('Archive folder…');
  await until(
    `document.querySelector('${dialog}')?.textContent.includes('Save the folder tree')`,
    'direct archive action',
  );
  await js(`[...document.querySelectorAll('${dialog} button')].find(el=>el.textContent.trim()==='Cancel').click()`);
  await until('!document.querySelector("[role=dialog]")', 'dismiss archive');
  await openMenu();
  await choose('Delete folder');
  await until(
    `document.querySelector('${dialog}')?.textContent.includes('3 subfolders and 7 sessions')`,
    'server totals include unloaded descendants',
  );
  assert.match(await js(`document.querySelector('${dialog}').textContent`), /Permanently delete.*all nested/);
  await js(
    `[...document.querySelectorAll('${dialog} button')].find(el=>el.textContent.trim()==='Archive instead').click()`,
  );
  await click(dialog + ' .btn.primary');
  await until('!!document.querySelector("[role=alert]")', 'busy tree refusal');
  assert.equal(await js('fixture.router.currentRoute.value.path'), '/s/reading');
  assert.equal(await js("fixture.chat.getDraft('reading')"), 'unsent note');
  await until(`document.querySelector('${dialog} .btn.primary:not(:disabled)')`, 'current revision refresh');
  await js('fixture.data.reject="other"');
  await click(dialog + ' .btn.primary');
  await until(`document.querySelector('${dialog} .btn.primary:disabled') && document.querySelector('${dialog} [role=alert]')`, 'unknown conflict does not refresh or re-submit');
  await js('fixture.data.reject=false');
  await js(`[...document.querySelectorAll('${dialog} button')].find(b=>b.textContent.trim()==='Reload').click()`);
  await until(`document.querySelector('${dialog} .btn.primary:not(:disabled)')`, 'manual review after unknown conflict');
  await click(dialog + ' .btn.primary');
  await until(
    "fixture.router.currentRoute.value.name==='new-chat' && !document.querySelector('[role=dialog]')",
    'leave archived session',
  );
  assert.equal(await js("fixture.chat.getDraft('reading')"), '');
  assert.equal(await js("fixture.attachmentDraftsFor('reading').length"), 0);
  assert.equal(await js('fixture.data.changed'), 1);
  assert.deepEqual(
    await js('fixture.data.requests'),
    Array(3).fill(['POST', '/api/folders/work/archive', 'confirmed']),
  );
  await js('fixture.archives.value=true');
  await until("document.querySelector('.archives li')?.textContent.includes('Session folder')", 'folder archive label');
  await js('document.querySelector(\'[aria-label="Download archive Course"]\').click()');
  await until('fixture.data.downloads.length===1','granted download begins');
  assert.equal(await js('fixture.data.downloads[0].name'), 'archive-folder-folder-zip.zip');
  await js("fixture.data.records[0].name='';fixture.i18n.setLocale('zh');fixture.archives.value=false");
  await until("!document.querySelector('.archives')", 'list remounts');
  await js('fixture.archives.value=true');
  await until("document.querySelector('.archives li')?.textContent.includes('会话文件夹')", 'localized archive type');
  assert.equal(await js("document.querySelector('.archives li strong').textContent"), 'work');
  await js('document.querySelector(\'[aria-label="删除归档 work"]\').click()');
  await click(dialog + ' .btn.danger');
  await until('fixture.data.records.length===0', 'delete stored folder archive');
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await send('Emulation.setTouchEmulationEnabled', { enabled: true });
  await js(
    "fixture.i18n.setLocale('en');fixture.data.removed=false;fixture.archives.value=false;fixture.router.push('/s/reading')",
  );
  await openMenu();
  await choose('Delete folder');
  await until(`document.querySelector('${dialog} .btn.danger:enabled')`, 'ready to delete');
  await click(dialog + ' .btn.danger');
  await until("fixture.router.currentRoute.value.name==='sessions'", 'leave deleted session on mobile');
  assert.deepEqual(await js('fixture.data.requests.at(-1)'), ['DELETE', '/api/folders/work', 'confirmed']);
});
