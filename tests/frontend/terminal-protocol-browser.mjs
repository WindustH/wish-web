import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
for (const binary of ["nvim", "yazi"])
  assert.equal(
    spawnSync(binary, ["--version"]).status,
    0,
    `${binary} is required for this real-program suite`,
  );
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { browserFixture } from "./browserFixture.mjs";
import { checkTerminalFrames } from "./terminalEngineFrames.mjs";
import { writeScreenshot } from "../artifacts.mjs";
const engine = process.env.WISH_ENGINE || "xterm";
assert.ok(["xterm", "restty", "wraith"].includes(engine));
const child = spawn(
  "python3",
  [fileURLToPath(new URL("./terminal-protocol-fixture.py", import.meta.url))],
  { stdio: ["pipe", "pipe", "inherit"] },
);
try {
  const config = await new Promise((resolve, reject) => {
    const lines = createInterface({ input: child.stdout });
    lines.once("line", (line) => {
      try {
        resolve(JSON.parse(line));
      } catch (e) {
        reject(e);
      }
      lines.close();
    });
    child.once("exit", (code) => reject(Error("fixture exited " + code)));
  });
  const html = `<!doctype html><html data-theme="dark"><meta name="viewport" content="width=device-width,initial-scale=1"><body><div id="app"></div><script type="module">
 import {createApp,h,ref} from 'vue';
 import SessionTerminal from '/src/features/sessions/SessionTerminal.vue';
 import {registerBrowserPlatform} from '/src/platform/browser/index.ts';
 import {setBaseUrl,setAccessToken} from '/src/core/api/client.ts';
 import {prefs} from '/src/core/state/prefsSlice.ts';
 import {terminalState,writeTerminal} from '/src/core/api/terminal.ts';
 import {applyTokens} from '/src/ui/applyTokens.ts';
 import '/src/styles/tokens.css';import '/src/styles/base.css';
 registerBrowserPlatform({namespace:'terminal-protocol',version:1});applyTokens();prefs.setTerminalEngine(${JSON.stringify(engine)});
 setBaseUrl(${JSON.stringify(process.env.WISH_TEST_HTTP_HOST ? '/api' : `http://127.0.0.1:${config.port}/api`)});setAccessToken('test-secret');
 window.terminalInputs=[];window.kittyPlacementSeen=false;
 const NativeSocket=window.WebSocket;window.WebSocket=class extends NativeSocket {
 constructor(...args){super(...args);window.socketCount=(window.socketCount||0)+1;let tail='';this.addEventListener('message',({data})=>{
   const message=JSON.parse(data);if(message.output?.reset)window.gapCount=(window.gapCount||0)+1;if(!message.output?.data)return;window.ptySeen=true;
   const bytes=tail+atob(message.output.data);
   window.editorExited ||= bytes.includes("WISHEXITDONE");
   window.galleryExited ||= bytes.includes("GALLERYEXIT");
   window.kittyPlacementSeen ||= /\\x1b_G[^;\\x1b]{0,256}a=p(?=[,;\\x1b])/.test(bytes);
   tail=bytes.slice(bytes.lastIndexOf('\\x1b')).slice(-256);
 });}
 send(data){if(ArrayBuffer.isView(data))terminalInputs.push(new TextDecoder().decode(data));super.send(data)}};
 const active=ref(true),mounted=ref(true);createApp({render:()=>h('main',{style:'display:flex;height:100dvh'},mounted.value?[h(SessionTerminal,{session:${JSON.stringify(config.session)},active:active.value,mobile:false})]:[])}).mount('#app');
 window.fixture={active,mounted,async command(text){const {terminal}=await terminalState(${JSON.stringify(config.session)});await writeTerminal(${JSON.stringify(config.session)},terminal.id,new TextEncoder().encode(text));}};
 </script></body></html>`;
  await browserFixture(html, async ({ js, until, send, exceptions }) => {
    if (process.env.WISH_ENGINE) {
      if (process.env.WISH_TEST_HTTP_HOST) {
        assert.equal(await js("window.isSecureContext"), false);
      }
      await checkTerminalFrames({ js, until, send }, config, engine);
      return;
    }
    await until('!!document.querySelector(".xterm-rows")', "terminal opens");
    await new Promise((r) => setTimeout(r, 500));
    const command = async (text) =>
      js(`fixture.command(${JSON.stringify(text)})`);
    await command("printf 'WEBTERM=%s,%s,%s\\n' \"$TERM\" \"$TERM_PROGRAM\" \"${KITTY_WINDOW_ID-absent}\"\n");
    await until('document.querySelector(".xterm-rows").textContent.includes("WEBTERM=xterm-256color,wish,absent")', "PTY exposes the web emulator identity");
    await command(
      "printf '\\033[0m\\033[2J\\033[H123456789012|\\r\\n中文中文中文|\\r\\nAB中文CD中文|\\r\\n🦊🦊🦊🦊🦊🦊|\\r\\n'\n",
    );
    await until(
      'document.querySelector(".xterm-rows").textContent.includes("🦊")',
      "mixed-width text",
    );
    await new Promise((r) => setTimeout(r, 200));
    const edges = await js(
      `(()=>{const result=[];for(const row of [...document.querySelectorAll('.xterm-rows > div')].slice(0,4)){const walker=document.createTreeWalker(row,NodeFilter.SHOW_TEXT);let n;while(n=walker.nextNode()){const i=n.textContent.indexOf('|');if(i>=0){const range=document.createRange();range.setStart(n,i);range.setEnd(n,i+1);result.push(range.getBoundingClientRect().left);}}}return result})()`,
    );
    assert.equal(edges.length, 4);
    assert.ok(
      Math.max(...edges) - Math.min(...edges) < 1,
      `mixed CJK/ASCII/emoji columns align: ${edges}`,
    );
    await writeScreenshot(send, "terminal-cell-alignment.png");
    await command(`python3 '${config.root}/query.py'\n`);
    await until(
      'document.querySelector(".xterm-rows").textContent.includes("QUERY_DONE")',
      "live queries completed",
    );
    assert.ok(
      (await js("terminalInputs.length")) > 0,
      "live protocol queries are answered",
    );
    await js("fixture.mounted.value=false");
    await new Promise((r) => setTimeout(r, 100));
    await js("terminalInputs.length=0;fixture.mounted.value=true");
    await until(
      'document.querySelector(".xterm-rows")?.textContent.includes("QUERY_DONE")',
      "history restored after session view remount",
    );
    await new Promise((r) => setTimeout(r, 200));
    assert.deepEqual(
      await js("terminalInputs"),
      [],
      "replayed terminal queries never become shell input",
    );
    await command(`python3 '${config.root}/query.py'\n`);
    await until("terminalInputs.length>0", "live replies resume after replay");
    await new Promise((r) => setTimeout(r, 700));
    await command(
      "printf '\\033[0m\\033[2J\\033[H\\033[38;2;216;222;233m\\033[48;2;46;52;64mTRUECOLOR\\033[0m\\n'\n",
    );
    await until(
      'document.querySelector(".xterm-rows").textContent.includes("TRUECOLOR")',
      "RGB text",
    );
    await new Promise((r) => setTimeout(r, 300));
    const rgb = await js(
      `[...document.querySelectorAll('.xterm-rows span')].filter(e=>e.textContent.includes('TRUECOLOR')).map(e=>({color:getComputedStyle(e).color,bg:getComputedStyle(e).backgroundColor}))`,
    );
    assert.ok(
      rgb.some(
        (c) => c.color === "rgb(216, 222, 233)" && c.bg === "rgb(46, 52, 64)",
      ),
      JSON.stringify(rgb),
    );
    await command(`nvim --clean -u '${config.root}/nvim.lua'\n`);
    await until(
      'document.querySelector(".xterm-rows").textContent.includes("Wish truecolor regression")',
      "nvim renders",
    );
    await new Promise((r) => setTimeout(r, 500));
    await writeScreenshot(send, "nvim-truecolor.png");
    assert.ok(
      await js(
        `[...document.querySelectorAll('.xterm-rows span')].some(e=>e.textContent.includes('truecolor regression')&&getComputedStyle(e).backgroundColor==='rgb(46, 52, 64)')`,
      ),
      "nvim retains configured RGB background",
    );
    await command("\x1b:qa!\r");
    await new Promise((r) => setTimeout(r, 200));
    // img-tui uploads PNG and uses a separate negative-z placement underneath text.
    await command(
      `printf '\\033_Ga=t,q=2,f=100,i=787;'; base64 -w0 '${config.root}/images/preview.png'; printf '\\033\\\\\\033[5;5H\\033_Gq=2,a=p,C=1,z=-1,i=787,p=9,c=15,r=7\\033\\\\\\n'\n`,
    );
    await until(
      `(()=>{const c=document.querySelector('canvas.xterm-image-layer-bottom');if(!c)return false;const d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let n=0;for(let i=0;i<d.length;i+=4)if(d[i]===255&&d[i+1]===40&&d[i+2]===90&&d[i+3]===255)n++;return n>100})()`,
      "Kitty placement behind text paints source pixels",
    );
    await command("printf '\\033c'\n");
    await until('!document.querySelector(".xterm-screen canvas")', "image layer clears on reset");
    await js("kittyPlacementSeen=false");
    await command(`yazi '${config.root}/images'\n`);
    await until(
      '!!document.querySelector(".xterm-screen canvas")',
      "Yazi image canvas",
    );
    await new Promise((r) => setTimeout(r, 1000));
    await until("kittyPlacementSeen", "Yazi sends Kitty image placements");
    await writeScreenshot(send, "yazi-image.png");
    assert.equal(
      await js(
        'document.querySelector(".xterm-rows").textContent.includes("\u{10eeee}")',
      ),
      false,
      "no Kitty placeholder glyphs",
    );
    assert.deepEqual(exceptions, []);
    // Remember the small preview's painted bounds. Switching back from the
    // taller image must clear every placement outside those bounds.
    const visiblePixels = `(() => {
      const c = document.querySelector('.xterm-screen canvas');
      if (!c) return null;
      const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      let left = c.width, right = -1, top = c.height, bottom = -1;
      for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) {
        if (!d[(y * c.width + x) * 4 + 3]) continue;
        left = Math.min(left, x); right = Math.max(right, x);
        top = Math.min(top, y); bottom = y;
      }
      return right >= left ? [left, top, right, bottom] : null;
    })()`;
    const small = await js(visiblePixels);
    assert.ok(small);
    await command("j");
    await until(`(()=>{const c=document.querySelector('.xterm-screen canvas');if(!c)return false;const d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let n=0;for(let i=3;i<d.length;i+=4)if(d[i])n++;return n>100000})()`, "large Kitty preview finishes painting");
    await writeScreenshot(send, "yazi-large-image.png");
    await until(`(${visiblePixels})?.[3] > ${small[3]}`, "large preview extends below the small one");
    await command("k");
    await until(`JSON.stringify(${visiblePixels}) === '${JSON.stringify(small)}'`, "returning to small preview clears old Kitty tiles");
    await command("q");
    await until('!document.querySelector(".xterm-screen canvas")', "Yazi exits and clears its preview");
    await command(
      `printf '\\033c\\033]1337;File=inline=1;size=${config.png_size}:'; base64 -w0 '${config.root}/images/preview.png'; printf '\\007\\n'\n`,
    );
    await until(
      '!!document.querySelector(".xterm-screen canvas")',
      "iTerm inline image",
    );
    await new Promise((r) => setTimeout(r, 200));
    assert.ok(
      (await js(
        `(()=>{const c=document.querySelector('.xterm-screen canvas'),d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let n=0;for(let i=3;i<d.length;i+=4)if(d[i])n++;return n})()`,
      )) > 1000,
      "inline image decoded",
    );
    await writeScreenshot(send, "iterm-inline.png");
    await command(`nvim --clean -u '${config.root}/nvim.lua'\n`);
    await until(
      'document.querySelector(".xterm-rows").textContent.includes("Wish truecolor regression")',
      "Neovim after image protocols",
    );
    await new Promise((r) => setTimeout(r, 200));
    assert.ok(
      await js(
        `[...document.querySelectorAll('.xterm-rows span')].some(e=>e.textContent.includes('truecolor regression')&&getComputedStyle(e).backgroundColor==='rgb(46, 52, 64)')`,
      ),
      "image protocols preserve Neovim colors",
    );
    await command("\x1b:qa!\r");
  }, {
    hostname: process.env.WISH_TEST_HTTP_HOST,
    plugins: [{
      name: "terminal-worker",
      config: () => ({
        optimizeDeps: { exclude: ["wraithterm"], include: ["restty"] },
        server: {
          proxy: { "/api": { target: `http://127.0.0.1:${config.port}`, ws: true } },
          allowedHosts: process.env.WISH_TEST_HTTP_HOST ? [process.env.WISH_TEST_HTTP_HOST] : [],
        },
      }),
    }],
  });
  if (!process.env.WISH_ENGINE) console.log("Real PTY truecolor, Neovim and Yazi image rendering passed");
} finally {
  child.stdin.end();
  await new Promise((resolve) => {
    if (child.exitCode !== null) return resolve();
    child.once("exit", resolve);
    setTimeout(() => child.kill("SIGTERM"), 5000).unref();
  });
}
