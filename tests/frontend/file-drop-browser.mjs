import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { browserFixture } from './browserFixture.mjs';
import { writeScreenshot } from '../artifacts.mjs';

// Exercise the real chat and start page. Only the server and file contents are fixtures.
const html = `<!doctype html><html data-theme="dark"><meta name="viewport" content="width=device-width,initial-scale=1"><body><div id="app"></div><script type="module">
import {createApp,h,KeepAlive} from 'vue';
import {createRouter,createMemoryHistory,RouterView} from 'vue-router';
import {TooltipProvider} from 'reka-ui';
import {registerBrowserPlatform} from '/src/platform/browser/index.ts';
import {applyTokens} from '/src/ui/applyTokens.ts';
import ChatPane from '/src/features/sessions/ChatPane.vue';
import StartChat from '/src/features/sessions/StartChat.vue';
import {chat} from '/src/core/state/chatSlice.ts';
import {attachmentDraftsFor} from '/src/core/attachments.ts';
import {sessionView} from '/src/core/api/projections.ts';
import {useToasts} from '/src/ui/toast.ts';
import '/src/styles/tokens.css'; import '/src/styles/base.css'; import '/src/styles/layout.css';
import '/src/styles/components.css'; import '/src/styles/features.css';
registerBrowserPlatform({namespace:'file-drop',version:1});applyTokens();
const writes=[], defaults={cwd:'/tmp',provider:'mock',model:'static'};
window.fetch=async (input,opts)=>{
 const path=new URL(String(input),location.href).pathname;
 if(opts?.method==='POST')writes.push(path);
 if(path==='/api/providers')return Response.json({items:[{id:'mock',preset:'custom',enabled:true,models:{static:{}}}]});
 if(path==='/api/defaults')return Response.json({defaults,session_config:{}});
 if(path==='/api/config')return Response.json({config:{defaults}});
 return Response.json({items:[],tasks:[]});
};
chat.open=async id=>{
 chat.sessionId.value=id;chat.loadingInitial.value=false;
 chat.snapshot.value=sessionView({session:{id,name:'资料整理',revision:1,provider:'mock'},status:{phase:'Idle',running:false,config:{model:'static'},metadata:{},queue_count:0}});
};
const router=createRouter({history:createMemoryHistory(),routes:[{path:'/sessions',name:'sessions',component:StartChat},{path:'/new',name:'new-chat',component:StartChat},{path:'/s/:id',name:'chat',component:ChatPane}]});
await router.push('/new');
createApp({render:()=>h(TooltipProvider,{},()=>h('div',{class:'shell desktop'},h('main',{class:'sessions-split'},h('div',{class:'content-pane'},h(RouterView,{}, {default:({Component})=>h(KeepAlive,{include:'StartChat'},()=>Component)})))))}).use(router).mount('#app');
window.fixture={router,chat,writes,files:attachmentDraftsFor,toasts:useToasts()};
</script></body></html>`;

await browserFixture(html, async ({ js, send, click, until }) => {
  const editor = '.composer-input';
  const chips = `document.querySelectorAll('[data-attachment-token]').length`;
  const overlay = `document.querySelector('.composer-file-drop')`;
  const dir = await mkdtemp(join(tmpdir(), 'wish-drop-'));
  try {
    const files = [join(dir, '笔记.txt'), join(dir, 'photo.png')];
    await writeFile(files[0], '一份本地笔记');
    const image = await js(`document.createElement('canvas').toDataURL().split(',')[1]`);
    await writeFile(files[1], Buffer.from(image, 'base64'));
    const drag = async (type, selector, paths = files) => {
      const point = await js(
        `(()=>{const box=document.querySelector('${selector}').getBoundingClientRect();return {x:Math.round(box.left+box.width/2),y:Math.round(box.top+box.height/2)}})()`,
      );
      await send('Input.dispatchDragEvent', {
        type,
        ...point,
        data: { items: [], files: paths, dragOperationsMask: 1 },
      });
    };
    const hover = async (selector, paths) => {
      await drag('dragEnter', selector, paths);
      await drag('dragOver', selector, paths);
      await until(`!!${overlay}`, 'files over chat');
    };
    await click(editor);
    await send('Input.insertText', { text: '请对比这两份资料' });
    await until(`!document.querySelector('.send-btn').disabled`, 'start page ready');
    await hover('.start-brand');
    await writeScreenshot(send, 'hover.png');
    await drag('dragOver', editor);
    assert.ok(await js(`!!${overlay}`), 'moving over children keeps the overlay');
    await drag('drop', editor);
    await until(`${chips}===2 && !${overlay}`, 'both files inserted');
    const startFiles = `fixture.files('new-session')`;
    assert.deepEqual(await js(`${startFiles}.map(f=>[f.name,f.kind])`), [
      ['笔记.txt', 'file'],
      ['photo.png', 'image'],
    ]);
    assert.equal(await js(`new TextDecoder().decode(${startFiles}[0].bytes)`), '一份本地笔记');
    assert.equal(
      await js(
        `fixture.chat.getDraft('new-session')==='请对比这两份资料'+${startFiles}.map(f=>f.placeholder).join('')`,
      ),
      true,
    );
    await writeScreenshot(send, 'draft.png');
    await js(`fixture.router.push('/s/one')`);
    await until(`document.querySelector('.chat-pane .composer-input') && !${chips}`, 'independent chat draft');
    await hover('.chatlog');
    await drag('dragCancel', '.chatlog');
    await until(`!${overlay} && !${chips}`, 'cancel without reading');
    await hover('.chatlog');
    await drag('dragOver', '.chatbar');
    await until(`!${overlay}`, 'leaving the chat pane clears the hint');
    await drag('drop', '.chatbar');
    assert.equal(await js(`fixture.files('one').length`), 0, 'drop outside the pane is ignored');
    await click(editor);
    await send('Input.insertText', { text: '保留我的草稿' });
    await js(`getSelection().selectAllChildren(document.querySelector('${editor}'))`);
    await hover('.chatlog');
    await drag('drop', '.chatlog');
    await until(`${chips}===2`, 'conversation drop outside editor');
    assert.ok(await js(`fixture.chat.getDraft('one').startsWith('保留我的草稿')`));
    assert.equal(await js(`${startFiles}.length`), 2);
    await writeScreenshot(send, 'chat.png');
    const mixed = [dir, files[0]];
    await hover('.chatlog', mixed);
    await drag('drop', '.chatlog', mixed);
    await until(
      `${chips}===3 && fixture.toasts.value.some(t=>t.text.includes('文件夹'))`,
      'ignore directory, accept sibling',
    );
    assert.equal(await js(`fixture.files('one').length`), 2, 'same bytes share the existing attachment');
    assert.ok(
      await js(
        `(()=>{const dataTransfer=new DataTransfer();dataTransfer.setData('text/plain','text');return document.querySelector('.chatlog').dispatchEvent(new DragEvent('dragover',{dataTransfer,bubbles:true,cancelable:true}))})()`,
      ),
      'do not claim text drags',
    );
    // Reading is asynchronous, but the drop belongs to this editor and draft only.
    await js(`window.slowDrop=()=>{
      const dataTransfer=new DataTransfer();
      const f=new File(['delayed'],'waiting.txt',{type:'text/plain'});
      f.arrayBuffer=()=>new Promise(resolve=>window.releaseFile=()=>resolve(new TextEncoder().encode('delayed').buffer));
      dataTransfer.items.add(f);
      document.querySelector('.chatlog').dispatchEvent(new DragEvent('drop',{dataTransfer,bubbles:true,cancelable:true}));
    };window.slowDrop()`);
    await until(`!!window.releaseFile && document.querySelector('.send-btn').disabled`, 'cannot send a partial read');
    await js(`fixture.router.push('/s/two')`);
    await until(`fixture.chat.sessionId.value==='two' && !${chips}`, 'new conversation');
    await js(`releaseFile();new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))`);
    assert.equal(await js(`${chips}`), 0);
    assert.equal(await js(`fixture.files('two').length`), 0);
    assert.equal(await js(`fixture.files('one').length`), 2);
    assert.deepEqual(await js(`fixture.writes`), [], 'no implicit uploads or sends');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
