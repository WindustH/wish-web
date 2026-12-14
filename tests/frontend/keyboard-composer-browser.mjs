import assert from "node:assert/strict";
import { browserFixture } from "./browserFixture.mjs";
import { writeScreenshot } from "../artifacts.mjs";

// Real start page and conversation, using only local session data. Shrink the
// layout itself as Android WebView does, not just the visual viewport.
const html = `<!doctype html><html data-theme="dark"><meta name="viewport" content="width=device-width,initial-scale=1"><body><div id="app"></div><script type="module">
import {createApp,h,KeepAlive} from 'vue';
import {createRouter,createMemoryHistory,RouterView} from 'vue-router';
import {TooltipProvider} from 'reka-ui';
import {registerBrowserPlatform} from '/src/platform/browser/index.ts';
import {installViewport} from '/src/ui/viewport.ts';
import ChatPane from '/src/features/sessions/ChatPane.vue';
import StartChat from '/src/features/sessions/StartChat.vue';
import {chat} from '/src/core/state/chatSlice.ts';
import {sessionView} from '/src/core/api/projections.ts';
import '/src/styles/tokens.css'; import '/src/styles/base.css'; import '/src/styles/layout.css';
import '/src/styles/components.css'; import '/src/styles/features.css';
registerBrowserPlatform({namespace:'keyboard-composer',version:1});
window.__BUILD_ID__='fixture';installViewport();
const defaults={cwd:'/tmp',provider:'mock',model:'static'};
window.fetch=async input=>{
 const path=new URL(String(input),location.href).pathname;
 if(path==='/api/providers')return Response.json({items:[{id:'mock',preset:'custom',enabled:true,models:{static:{}}}]});
 if(path==='/api/defaults') return Response.json({defaults,session_config:{}});
 if(path==='/api/config')return Response.json({config:{defaults}});
 if(path==='/api/conversations')return Response.json({items:[1,2,3].map(i=>({kind:'session',session:{id:'s'+i,name:'Session '+i,provider:'mock',updated_at:i},status:{phase:'Idle',config:{model:'static'},metadata:{}}})),next:null});
 return Response.json({items:[],tasks:[]});
};
chat.open=async id=>{
 chat.sessionId.value=id;chat.loadingInitial.value=false;
 chat.snapshot.value=sessionView({session:{id,name:'Conversation',revision:1,provider:'mock'},status:{phase:'Idle',running:false,config:{model:'static'},metadata:{},queue_count:0}});
 chat.entries.value=Array.from({length:28},(_,i)=>({id:i+1,seq:i+1,created_at:0,kind:'assistant_message',payload:{content:[{type:'text',text:'Message '+(i+1)+': keep this text still as the keyboard opens.'}]}}));
};
const router=createRouter({history:createMemoryHistory(),routes:[{path:'/sessions',name:'sessions',component:StartChat},{path:'/new',name:'new-chat',component:StartChat},{path:'/s/:id',name:'chat',component:ChatPane}]});
await router.push('/sessions');
createApp({render:()=>h(TooltipProvider,{},()=>h('div',{class:'shell mobile'},h('main',{class:'sessions-split'},h('div',{class:'content-pane'},h(RouterView,{}, {default:({Component})=>h(KeepAlive, {include:'StartChat'},()=>Component)})))))}).use(router).mount('#app');
window.fixture={router,chat};
</script></body></html>`;
await browserFixture(html, async ({ js, send, until }) => {
  await send("Emulation.setFocusEmulationEnabled", { enabled: true });
  const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const resize = async (height) => {
    await send("Emulation.setDeviceMetricsOverride", {
      width: 390,
      height,
      deviceScaleFactor: 1,
      mobile: true,
    });
    await until(
      `document.querySelector('#app').clientHeight===${height}`,
      "viewport settled",
    );
    await pause(120);
  };
  await send("Emulation.setTouchEmulationEnabled", { enabled: true });
  await resize(844);
  const measure = () =>
    js(`(()=>{
 const box=selector=>document.querySelector(selector)?.getBoundingClientRect();
 return {brand:box('.start-brand')?.top,recents:box('.recent-sessions')?.top,left:box('.composer')?.left,right:box('.composer')?.right,top:box('.composer')?.top,bottom:box('.composer')?.bottom, log:box('.chatlog-inner')?.top,header:box('.chatbar')?.top,scroll:document.querySelector('.start-chat')?.scrollTop,focus:document.activeElement?.className,following:document.querySelector('.chatlog')?.dataset.following};
 })()`);
  for (const page of ["sessions", "new"]) {
    await js(`fixture.router.push('/${page}')`);
    await pause(300);
    await until(
      `document.querySelector('.start-chat .composer-input')`,
      "start composer",
    );
    const before = await measure();
    await writeScreenshot(send, page + "-before.png");
    await js(`document.querySelector('.composer-input').focus()`);
    for (const height of [650, 490, 395, 320, 844]) {
      await resize(height);
      const now = await measure();
      const range = await js(`(()=>{
        const root=document.querySelector('.start-chat'), content=document.querySelector('.recent-sessions') ?? document.querySelector('.composer');
        return {overflow:root.scrollHeight-root.clientHeight, bottom:content.getBoundingClientRect().bottom,
          gutter:root.offsetWidth-root.clientWidth,bar:getComputedStyle(root,'::-webkit-scrollbar').display};
      })()`);
      if (page === "new")
        assert.equal(range.overflow, 0, "no blank range under a lifted input");
      assert.equal(range.gutter, 0);
      assert.equal(range.bar, "none");
      if (height >= 650)
        assert.equal(range.overflow, 0, "no scrolling when the content fits");
      if (page === "sessions" && height === 395) {
        assert.ok(
          range.overflow > 0 && range.overflow <= range.bottom - height + 25,
          "only real recent rows can scroll",
        );
      }
      await writeScreenshot(send, page + "-" + height + ".png");
      assert.equal(now.left, before.left);
      assert.equal(now.right, before.right);
      assert.equal(now.focus, "composer-input");
      assert.ok(
        await js(
          `(()=>{const logo=document.querySelector('.start-brand');return getComputedStyle(logo).visibility==='hidden' || logo.getBoundingClientRect().bottom<=document.querySelector('.composer').getBoundingClientRect().top})()`,
        ),
        "no cropped logo",
      );
      assert.equal(now.brand, before.brand, "brand is stationary");
      assert.equal(now.recents, before.recents, "recents are stationary");
      assert.equal(now.scroll, before.scroll, "no page scroll");
      assert.ok(
        Math.abs(now.bottom - Math.min(before.bottom, height - 10)) <= 1,
        "only lift on overlap",
      );
    }
    await js(`document.querySelector('.composer-input').blur()`);
  }
  await js(`fixture.router.push('/s/one')`);
  await until(
    `document.querySelector('.chatlog')?.scrollTop>500`,
    "long conversation at end",
  );
  await pause(400);
  const before = await measure();
  await writeScreenshot(send, "chat-before.png");
  await js(`document.querySelector('.composer-input').focus()`);
  await pause(300);
  for (const height of [690, 440, 360, 540, 844]) {
    await resize(height);
    const now = await measure();
    await writeScreenshot(send, "chat-" + height + ".png");
    assert.equal(now.header, before.header);
    assert.ok(Math.abs(now.log - before.log) < 2, "chat does not auto-scroll");
    assert.ok(
      Math.abs(now.bottom - (height - 10)) <= 1,
      "composer above keyboard",
    );
  }
  await js(`document.querySelector('.composer-input').blur()`);
  await pause(400);
  await until(
    `document.querySelector('.chatlog').dataset.following==='true'`,
    "follow latest resumes",
  );
});
