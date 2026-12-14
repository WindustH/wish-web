// Sample the composited frame. Unlike reading a 2D canvas this includes WebGPU and WebGL surfaces.
import assert from "node:assert/strict";
const pause = (ms) => new Promise((done) => setTimeout(done, ms));

export async function checkTerminalFrames({ js, until, send }, config, engine) {
  await until(
    "!!document.querySelector('.terminal-host')?.dataset.engine",
    "renderer initialized",
  );
  const actual = await js(
    "document.querySelector('.terminal-host').dataset.engine",
  );
  const insecure = !(await js("window.isSecureContext"));
  if (insecure && engine === "wraith") {
    assert.equal(actual, "xterm");
    assert.match(
      await js("document.querySelector('[role=status]').textContent"),
      /HTTPS/,
    );
    await until("window.ptySeen", "fallback terminal connects");
    console.log("Wraith on HTTP correctly falls back to xterm");
    return;
  }
  assert.equal(actual, engine);
  console.log(
    engine,
    await js(
      "document.querySelector('.terminal-host').dataset.backend || 'DOM'",
    ),
  );
  console.log(
    "Adapter",
    await js(
      `(async()=>{const adapter=await navigator.gpu?.requestAdapter(); if(!adapter)return null;const {vendor,architecture,description,isFallbackAdapter}=adapter.info;return {vendor,architecture,description,isFallbackAdapter}})()`,
    ),
  );
  await until("window.ptySeen", "PTY connected");
  // Give keyboard focus to the actual emulator and exercise Wish's WebSocket input.
  await send("Input.dispatchMouseEvent", {
    type: "mousePressed",
    x: 60,
    y: 40,
    button: "left",
    clickCount: 1,
  });
  await send("Input.dispatchMouseEvent", {
    type: "mouseReleased",
    x: 60,
    y: 40,
    button: "left",
    clickCount: 1,
  });
  async function key(text) {
    const code = "Key" + text.toUpperCase(),
      vk = text.toUpperCase().charCodeAt(0);
    for (const type of ["keyDown", "keyUp"])
      await send("Input.dispatchKeyEvent", {
        type,
        code,
        key: text,
        windowsVirtualKeyCode: vk,
        ...(type === "keyDown" ? { text } : {}),
      });
  }
  const command = (text) => js(`fixture.command(${JSON.stringify(text)})`);

  async function frame(expected, since = performance.now()) {
    do {
      const shot = await send("Page.captureScreenshot", {
        clip: { x: 705, y: 25, width: 30, height: 440, scale: 1 },
      });
      const elapsed = Math.round(performance.now() - since);
      const matched = await js(`(async () => {
        const image = await createImageBitmap(await (await fetch('data:image/png;base64,${shot.data}')).blob());
        const ctx = new OffscreenCanvas(30,440).getContext('2d');
        ctx.drawImage(image,0,0); image.close();
        const at = (y) => [...ctx.getImageData(12,y,1,1).data].slice(0,3);
        const near=(y,color)=>at(y).every((v,i)=>Math.abs(v-color.split(',')[i])<=2);
        if (${JSON.stringify(expected)} === 'burst') return near(14,'255,40,90') && near(255,'255,40,90');
        if (${JSON.stringify(expected)} === 'small') return near(14,'255,40,90') && near(405,'28,28,28');
        if (${JSON.stringify(expected)} === 'large') {
          // Every row inside the noise image must be painted, including cell boundaries.
          const data = ctx.getImageData(0,0,30,430).data;
          for(let row=0;row<430;row++){
            const colors=new Set();
            for(let x=0;x<30;x++){
              const i=(row*30+x)*4;
              colors.add((data[i]<<16)|(data[i+1]<<8)|data[i+2]);
            }
            if(colors.size<5)return false;
          }
          return true;
        }
        return near(14,${JSON.stringify(expected)}) && near(405,${JSON.stringify(expected)});
      })()`);
      if (matched) return elapsed;
      await pause(20);
    } while (performance.now() - since < 12000);
    throw Error(
      engine +
        " did not paint " +
        expected +
        " " +
        JSON.stringify(
          await js(
            "[document.activeElement.tagName,document.elementFromPoint(60,40)?.tagName,terminalInputs.slice(-8)]",
          ),
        ),
    );
  }

  await frame("burst");
  assert.equal(await js("window.gapCount || 0"), 0, "startup image survives the initial handshake");
  if (process.env.WISH_TEST_GALLERY) {
    await js("window.kittyPlacementSeen=false");
    await command(`gallery-tui '${config.root}/images/preview.png'; echo GALLERY\"\"EXIT\n`);
    await until("kittyPlacementSeen", "gallery-tui uses a Kitty image placement");
    let painted = false;
    for (let attempt = 0; attempt < 40 && !painted; attempt++) {
      const shot = await send("Page.captureScreenshot");
      painted = await js(`(async()=>{
        const image=await createImageBitmap(await (await fetch('data:image/png;base64,${shot.data}')).blob());
        const c=new OffscreenCanvas(275,200).getContext('2d');c.drawImage(image,0,0,275,200);image.close();
        const d=c.getImageData(0,0,275,200).data;
        const hits=[0,0,0,0];
        for(let i=0;i<d.length;i+=4){
          const r=d[i],g=d[i+1],b=d[i+2];if(Math.abs(b-90)>3)continue;
          if(Math.min(Math.abs(r-255), Math.abs(r-30))>3 || Math.min(Math.abs(g-40),Math.abs(g-220))>3)continue;
          hits[(r<100?1:0)+(g>100?2:0)]++;
        }
        return hits.every(n=>n>8);
      })()`);
      if (!painted) await pause(100);
    }
    assert.ok(painted, "gallery-tui draws all four colors of the source PNG");
    await key("q");
    await until("window.galleryExited", "gallery-tui returned to shell");
    console.log("gallery-tui rendered the fixture PNG via Kitty");
  }
  await command(
    `nvim --clean -u '${config.root}/nvim.lua' -c 'nnoremap t :hi Normal guibg=#123456<CR>' -c 'nnoremap u :hi Normal guibg=#2e3440<CR>' ; echo WISHEXIT""DONE\n`,
  );
  await frame("46,52,64");
  const redraw = [],
    large = [],
    small = [];
  for (let i = 0; i < 4; i++) {
    const start = performance.now();
    await key(i % 2 ? "u" : "t");
    redraw.push(await frame(i % 2 ? "46,52,64" : "18,52,86", start));
  }
  await command("\x1b:qa!\r");
  await until("window.editorExited", "shell regained the PTY");
  await command(`yazi '${config.root}/images'\n`);
  await until("kittyPlacementSeen", "Yazi sends a direct Kitty placement");
  await frame("small");
  for (let i = 0; i < 5; i++) {
    let start = performance.now();
    await key("j");
    large.push(await frame("large", start));
    start = performance.now();
    await key("k");
    small.push(await frame("small", start));
  }
  console.log(
    JSON.stringify({
      engine,
      nvimMs: redraw,
      largeKittyMs: large,
      smallKittyMs: small,
    }),
  );
  assert.equal(await js("window.socketCount"), 1, "probe replies keep the PTY connected");
  await command("q");
  await pause(300);
  await js("window.gapCount=0");
  await command(`python3 '${config.root}/burst.py'\n`);
  await frame("burst");
  assert.equal(await js("window.gapCount"), 0, "live image bytes survive a burst larger than scrollback");
  await js("fixture.mounted.value=false");
  await pause(200);
  await command(`python3 '${config.root}/query.py'\n`);
  await pause(900);
  await js(
    "terminalInputs.length=0;window.ptySeen=false;fixture.mounted.value=true",
  );
  await until("window.ptySeen", "reconnected with history");
  await pause(450);
  assert.deepEqual(
    await js("terminalInputs"),
    [],
    "history must not inject protocol replies",
  );
}
