import assert from 'node:assert/strict';
import { writeArtifact } from '../artifacts.mjs';
import { browserFixture } from './browserFixture.mjs';

const quoteJpeg = Buffer.from(
  '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAAQABgDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAX/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAAAAb/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwCQAoUsAA//2Q==',
  'base64',
);
const html = String.raw`<!doctype html><html><meta name="viewport" content="width=device-width,initial-scale=1"><body><div id="app"></div><script type="module">
import {createApp,h} from 'vue';import {createRouter,createMemoryHistory,RouterView} from 'vue-router';import {TooltipProvider} from 'reka-ui';
import {createBackLayers,setBackLayers} from '/src/ui/backLayers.ts';
import {rememberWorkspaceFocus} from '/src/features/sessions/workspaceKeyboard.ts';
import {shortcuts} from '/src/core/state/shortcutsSlice.ts';
import ChatPane from '/src/features/sessions/ChatPane.vue';
import {chat} from '/src/core/state/chatSlice.ts';
import {orderedUserContent} from '/src/core/api/userContent.ts';
import {registerBrowserPlatform} from '/src/platform/browser/index.ts';
import '/src/styles/tokens.css';import '/src/styles/base.css';import '/src/styles/layout.css';import '/src/styles/components.css';import '/src/styles/features.css';
registerBrowserPlatform({namespace:'audit-sidebar',version:1});
shortcuts.setNavigation({...shortcuts.value.value.navigation,enabled:true});
setBackLayers(createBackLayers(window));window.__BUILD_ID__='audit-sidebar';
const source=Array.from({length:500},(_,i)=>'const line'+i+' = '+i+';').join('\n');
const file={id:'a'.repeat(64),name:'example.ts',mime_type:'text/plain',byte_count:new TextEncoder().encode(source).byteLength,visible:true,pinned:false,modified_at:0,version:'1'};
const quote={...file,id:'b'.repeat(64),name:'demo.html',mime_type:'image/jpeg',byte_count:${quoteJpeg.byteLength},visible:false};
const realFetch=window.fetch.bind(window);
window.fetch=async(input)=>{
 const url=new URL(String(input),location.href);let value={};
 if(url.pathname.endsWith('/blobs'))value={items:[file],folders:[],total:1,next:null};
 else if(url.pathname.endsWith('/'+quote.id+'/meta'))value=quote;
 else if(url.pathname.endsWith('/'+quote.id+'/playback'))value={path:'/__sidebar_quote.jpg',expires_at:Date.now()/1000+600};
 else if(url.pathname.endsWith('/blobs/'+quote.id))return realFetch('/api/__sidebar_quote.jpg');
 else if(url.pathname.endsWith('/meta'))value=file;
 else if(url.pathname.endsWith('/blobs/'+file.id))return new Response(source);
 else if(url.pathname.endsWith('/directories'))value={path:url.searchParams.get('path'),parent:null,directories:[]};
 else if(url.pathname.endsWith('/terminal'))value={terminal:null};
 else if(url.pathname.endsWith('/tasks'))value={tasks:[]};
 else if(url.pathname.endsWith('/search/providers'))value={available:false,providers:[]};
 else if(url.pathname.endsWith('/providers'))value={items:[]};
 else if(url.pathname.endsWith('/models'))value={models:[]};
 else if(url.pathname.endsWith('/capabilities'))value={};
 else if(url.pathname.endsWith('/usage/series'))value={coverage:{stream_samples:0,attempts_with_usage:0,attempts_success:0,attempts_failed:0},sampling:{truncated:false},groups:[],query:{}};
 else if(url.pathname.endsWith('/usage/daily'))value={days:[],buckets:[],query:{}};
 else if(url.pathname.endsWith('/usage'))value={statistics:{totals:{tokens:{}},model_attempts:0}};
 else if(url.pathname.endsWith('/shells'))value={default:{program:'/bin/sh',args:[]},shells:[]};
 else if(url.pathname.endsWith('/config'))value={config:{shell:{program:'/bin/sh',args:[]}}};
 else if(url.pathname.endsWith('/defaults'))value={session_config:{},defaults:{}};
 return new Response(JSON.stringify(value),{headers:{'content-type':'application/json'}});
};
// Session loading is covered by chat lifecycle tests; this fixture exercises
// real ChatPane, Library, code viewer, information panel and route coordination.
chat.open=async id=>{chat.sessionId.value=id;chat.snapshot.value={id,name:'Sidebar test',phase:'idle',revision:1,descriptor:{cwd:'/tmp',tools:{}},config:{},metadata:{}};chat.loadingInitial.value=false;chat.entries.value=[42,43].map(seq=>({id:seq,seq,created_at:0,kind:seq===42?'user_message':'assistant_message',payload:{content:[{type:'text',text:seq===42?'User message text selection':'Assistant response text selection\n\n~~~\ncode message selection\n~~~'}]}}));};
const router=createRouter({history:createMemoryHistory(),routes:[{path:'/s/:id',name:'chat',component:ChatPane}]});
await router.push('/s/fixture');
const errors=[];
const app=createApp({render:()=>h(TooltipProvider,{},()=>h('main',{
  class:'sessions-split','data-chat-navigation':'',onFocusin:rememberWorkspaceFocus,style:'display:flex;width:100vw;height:100dvh'
},h(RouterView)))});
app.config.errorHandler=error=>errors.push(String(error));
app.use(router).mount('#app');
window.fixture={errors,chat,
  addHtmlQuote(){
    const session=chat.sessionId.value;
    const reference={id:'c'.repeat(64),session,source:'webpage',blob:'d'.repeat(64),imageId:quote.id,label:quote.name,text:''};
    const metadata={input_parts:[{type:'reference',index:0}],references:[reference]};
    chat.entries.value=[...chat.entries.value,{id:44,seq:44,created_at:0,kind:'user_message',payload:{metadata,content:orderedUserContent({metadata},session,[])}}];
  }
};
</script></body></html>`;

await browserFixture(
  html,
  async ({ js, send, until, click, exceptions }) => {
    await send('Emulation.setDeviceMetricsOverride', { width: 1500, height: 900, deviceScaleFactor: 1, mobile: false });
    await until('!!document.querySelector("[data-session-panel=library]")', 'library pin');
    // Redirecting focus from the message host during mousedown suppresses selectstart.
    // Exercise native dragging from a focused editor, not a programmatically built selection.
    for (const selector of ['.markdown p', '.markdown pre code', '.entry.user [data-reply-plain]']) {
      await until(`!!document.querySelector('${selector}')`, selector);
      const { start, end, text } = await js(`(() => {
        document.querySelector('.composer-input').focus();
        const node=document.createTreeWalker(document.querySelector('${selector}'),NodeFilter.SHOW_TEXT).nextNode();
        const point=i=>{const r=document.createRange();r.setStart(node,i);r.setEnd(node,i+1);
          const box=r.getBoundingClientRect();return {x:box.left+1,y:box.top+box.height/2}};
        return {start:point(0),end:point(10),text:node.data.slice(0,10)};
      })()`);
      await send('Input.dispatchMouseEvent', {
        type: 'mousePressed',
        button: 'left',
        buttons: 1,
        clickCount: 1,
        ...start,
      });
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', button: 'left', buttons: 1, ...end });
      await send('Input.dispatchMouseEvent', {
        type: 'mouseReleased',
        button: 'left',
        buttons: 0,
        clickCount: 1,
        ...end,
      });
      await until('!!document.querySelector("[role=menuitem]")', 'native selection menu for ' + selector);
      assert.equal(await js('getSelection().toString()'), text, selector);
      await click('.menu-backdrop');
      await until('!document.querySelector(".menu-pop")', 'dismiss selection');
    }
    // A wide desktop can still have a narrow conversation between the two sidebars.
    const header = async (width, child = false, long = false) => {
      await js(`(() => {
        document.querySelector('.sessions-split').style.width='${width}px';
        const snapshot=fixture.chat.snapshot;
        snapshot.value={...snapshot.value,reasoning_effort:'low',parent_id:${child ? "'parent'" : 'null'},
          name:${long ? "'Very long title '.repeat(20)" : "'Wish'"},model:${long ? "'long-model-'.repeat(20)" : "'gpt-6.3-astra'"}};
      })()`);
      await js(
        'new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true)))))',
      );
      const result = await js(`(() => {
        const bar = document.querySelector('.chatbar');
        const boxes = [...bar.querySelectorAll(':scope > button:not([data-session-panel]),.name,.model-chip,.reasoning-chip,[data-session-panel]'),
          document.querySelector('[data-sidebar-toggle]')].map(e=>e.getBoundingClientRect());
        return {pins:[...bar.querySelectorAll('[data-session-panel]')].map(el=>el.dataset.sessionPanel),
          model:bar.querySelector('.model-chip')?.offsetWidth,
          fits:boxes.every((r,i)=>r.width>0 && (!i||boxes[i-1].right<=r.left))};
      })()`);
      assert.ok(result.model > 0 && result.fits, JSON.stringify({ width, child, long, result }));
      return result.pins;
    };
    const both = ['library', 'overview'];
    assert.deepEqual(await header(440), both);
    if (process.env.ARTIFACTS_DIR) {
      await js("document.documentElement.dataset.theme='dark'");
      const { data } = await send('Page.captureScreenshot', { clip: { x: 0, y: 0, width: 440, height: 70, scale: 2 } });
      await writeArtifact('header-fit.png', Buffer.from(data, 'base64'));
      await js('delete document.documentElement.dataset.theme');
    }
    assert.deepEqual(await header(440, true, true), both);
    assert.deepEqual(await header(350, false, true), ['library']);
    assert.deepEqual(await header(300, true, true), []);
    assert.deepEqual(await header(440), both);
    await js("document.querySelector('.sessions-split').style.width='100vw'");
    await click('[data-session-panel=library]');
    await until('!!document.querySelector("[data-blob-id]")', 'file catalog opens');
    await js('fixture.addHtmlQuote()');
    await until(
      'document.querySelector(".reply-message-chip")?.textContent.trim()==="demo.html"',
      'persisted HTML quote is shown in the conversation',
    );
    await click('.reply-message-chip');
    await until(
      'document.querySelector("#session-sidebar .blob-preview-image img")?.naturalWidth===24',
      'HTML quote opens its stored JPEG despite the .html label',
    );
    assert.equal(
      await js('!!document.querySelector("#session-sidebar .source-preview")'),
      false,
      'JPEG bytes never enter the source preview',
    );
    await click('[data-session-panel=library]');
    await until('!!document.querySelector("[data-blob-id]")', 'library catalog restored after viewing quote');
    await js('document.querySelector("[data-blob-id]").click()');
    await until('!!document.querySelector(".source-scroll")', 'code preview loads');
    await js('window.originalPreview=document.querySelector(".source-scroll");originalPreview.scrollTop=300');
    await until('originalPreview.scrollTop>100', 'source viewer scrolls');
    const fileId = await js('document.querySelector(".sp-tab.active").dataset.tabId');
    await click('[data-session-panel=overview]');
    await until('!!document.querySelector(".info-hero")', 'overview tab');
    await js(
      `[...document.querySelectorAll('.sp-tab')].find(el=>el.dataset.tabId===${JSON.stringify(fileId)}).click()`,
    );
    await until(
      'originalPreview.checkVisibility() && originalPreview.scrollTop>100',
      'returning to a file retains its viewer and scroll',
    );
    await click('[data-sidebar-toggle]');
    await until('!document.querySelector("#session-sidebar")', 'pane closes');
    await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    await click('[data-sidebar-toggle]');
    await until(
      '!!document.querySelector("#session-sidebar.island-sheet .source-scroll")',
      'mobile reopens the active file',
    );
    assert.deepEqual(await js('fixture.errors'), []);
    assert.deepEqual(exceptions, []);
    console.log('Chat quote and file tab survive navigation and desktop/mobile layout changes.');
  },
  {
    middleware(request, response, next) {
      if (request.url !== '/api/__sidebar_quote.jpg') return next();
      response.setHeader('content-type', 'image/jpeg');
      response.end(quoteJpeg);
    },
  },
);
