import assert from "node:assert/strict";
import { browserFixture } from "./browserFixture.mjs";
import { writeScreenshot } from "../artifacts.mjs";
const html = String.raw`<!doctype html><html data-theme="dark"><body><div id="app"></div><script type="module">
import {createApp,h,ref} from 'vue';
import SessionTerminal from '/src/features/sessions/SessionTerminal.vue';
import {registerBrowserPlatform} from '/src/platform/browser/index.ts';
import {applyTokens} from '/src/ui/applyTokens.ts';
import {prefs} from '/src/core/state/prefsSlice.ts';
import '/src/generated/fonts/maple.css';import '/src/styles/tokens.css';import '/src/styles/base.css';
registerBrowserPlatform({namespace:'terminal-columns',version:1});applyTokens();prefs.setTerminalEngine('xterm');
let socket;
const terminal={id:'columns',running:true,cwd:'/tmp',cols:100,rows:24,persistent:false,busy:false};
window.fetch=async(input,opts={})=>String(input).endsWith('/connect')?Response.json({ticket:'fixture',replay_until:0}):Response.json({terminal,settings:{shell:'',persistence:'none',font_size:14,colors:{}}});
window.WebSocket=class extends EventTarget {
 static OPEN=1;readyState=0;bufferedAmount=0;offset=0;
 constructor(){super();socket=this;setTimeout(()=>{this.readyState=1;this.onopen?.();this.output('Wish terminal')},10)}
 output(text){const bytes=new TextEncoder().encode(text);this.offset+=bytes.length;this.onmessage?.({data:JSON.stringify({type:'output',output:{terminal,data:btoa(String.fromCharCode(...bytes)),next_offset:this.offset,reset:false,eof:false}})})}
 send(){} close(){this.readyState=3}
};
const visible=ref(true);
createApp({render:()=>h('main',{style:{display:visible.value?'flex':'none',height:'100dvh',width:'100vw'}},[h(SessionTerminal,{session:'columns',active:visible.value,mobile:false})])}).mount('#app');
window.fixture={visible,append:text=>socket.output(text)};
</script></body></html>`;
await browserFixture(html, async ({ js, until, send }) => {
  await until(
    'document.querySelector(".xterm-rows")?.textContent.includes("Wish terminal")',
    "terminal opens",
  );
  // Each row occupies 72 cells. The second batch requests new font subsets
  // after the initial document.fonts.ready promise has already resolved.
  for (const samples of [
    [
      "a".repeat(72),
      "中".repeat(36),
      "a中".repeat(24),
      "文件-name".repeat(8),
      "名称_".repeat(14) + "ab",
      "🦊".repeat(36),
    ],
    [
      "a".repeat(72),
      "影".repeat(36),
      "a鹤".repeat(24),
      "银河-name".repeat(8),
      "霜雪_".repeat(14) + "ab",
      "🦊".repeat(36),
    ],
  ]) {
    const lines = samples.map((s) => s + "│");
    await js(
      `fixture.append(${JSON.stringify("\x1b[0m\x1b[2J\x1b[H" + lines.join("\r\n"))})`,
    );
    await until(
      'document.querySelector(".xterm-rows").textContent.includes(' +
        JSON.stringify(samples[1]) +
        ")",
      "new glyphs rendered",
    );
    await js("document.fonts.ready");
    await new Promise((r) => setTimeout(r, 500));
    const positions = await js(
      `(()=>{const out=[];for(const row of [...document.querySelectorAll('.xterm-rows > div')].slice(0,6)){const walker=document.createTreeWalker(row,NodeFilter.SHOW_TEXT);let n;while(n=walker.nextNode()){const i=n.textContent.indexOf('│');if(i>=0){const range=document.createRange();range.setStart(n,i);range.setEnd(n,i+1);out.push(range.getBoundingClientRect().left)}}}return out})()`,
    );
    console.log("separator positions", positions);
    assert.equal(positions.length, 6);
    assert.ok(
      Math.max(...positions) - Math.min(...positions) < 1,
      `long mixed-script columns align: ${positions}`,
    );
  }
  const firstWidth = await js('document.querySelector(".xterm-screen").getBoundingClientRect().width');
  await js('fixture.visible.value=false');
  await until('document.querySelector(".terminal-host").clientWidth===0','terminal hidden');
  await js('document.fonts.dispatchEvent(new Event("loadingdone"))');
  await new Promise(r=>setTimeout(r,100));
  await js('fixture.visible.value=true');
  await until('document.querySelector(".terminal-host").clientWidth>0','terminal restored');
  await new Promise(r=>setTimeout(r,300));
  assert.ok(Math.abs(await js('document.querySelector(".xterm-screen").getBoundingClientRect().width') - firstWidth)<1,'hidden font event preserves cell metrics');
  assert.equal(
    await js(
      'getComputedStyle(document.querySelector(".xterm-rows")).textAutospace',
    ),
    "no-autospace",
  );
  await writeScreenshot(send, "terminal-long-columns.png");
  await js('window.dispatchEvent(new PageTransitionEvent("pagehide"))');
});
