// Exercise the published runtime, not Wish's fit() guard. A forced update can also
// come from the runtime itself when the terminal tab is hidden or detached.
import assert from 'node:assert/strict';
import { browserFixture } from './browserFixture.mjs';
import { writeArtifact } from '../artifacts.mjs';

const renderer = process.env.WISH_RENDERER || 'webgl2';
const html = `<!doctype html><style>body{margin:0}#term{width:640px;height:320px}</style>
<div id="term"></div><script type="module">
import {Restty,parseGhosttyTheme} from 'restty';
import url from '/src/generated/fonts/MapleMono-NF-CN-Regular.ttf.deflate?url';
const stream = (await fetch(url)).body.pipeThrough(new DecompressionStream('deflate'));
const data = new Uint8Array(await new Response(stream).arrayBuffer());
const root = document.querySelector('#term');
let output;
const term = new Restty({root,
  surface:{autoInit:false,createInitialPane:{focus:false}},
  terminal:{renderer:${JSON.stringify(renderer)},autoResize:false,showResizeOverlay:false,
    fontSize:32,fonts:[{data,name:'Maple Mono NF CN'}],
    theme:parseGhosttyTheme('background = #181818\\nforeground = #ffffff\\ncursor-color = #ff00ff')},
  services:{ptyTransport:{
    connect({callbacks}) {output=callbacks.onData;callbacks.onConnect?.()},
    disconnect(){},isConnected:()=>!!output,sendInput:()=>true,resize:()=>true
  }}
});
const rt = term.getActivePane().runtime;
await rt.lifecycle.init();
rt.io.connectPty();
rt.interaction.updateSize(true);
rt.interaction.focus();
const canvas = root.querySelector('canvas');
window.fixture = {backend:rt.render.getBackend(),
  draw(text){output('\\x1b[2J\\x1b[H\\x1b[2 q'+text+'\\r')},
  size(hidden){root.style.display=hidden?'none':'';rt.interaction.updateSize(true);return [canvas.width,canvas.height]},
  destroy(){term.destroy()}};
</script>`;

await browserFixture(
  html,
  async ({ js, send }) => {
    assert.equal(await js('fixture.backend'), renderer);
    async function cursorWidth(text) {
      await js(`fixture.draw(${JSON.stringify(text)})`);
      await new Promise((resolve) => setTimeout(resolve, 400));
      const { data } = await send('Page.captureScreenshot', { clip: { x: 0, y: 0, width: 160, height: 64, scale: 1 } });
      await writeArtifact(`${renderer}-${text}.png`, Buffer.from(data, 'base64'));
      return js(`(async()=>{
      const image = await createImageBitmap(await (await fetch('data:image/png;base64,${data}')).blob());
      const ctx = new OffscreenCanvas(160,64).getContext('2d');
      ctx.drawImage(image,0,0);image.close();
      const pixels = ctx.getImageData(0,0,160,64).data;
      let width=0;
      for(let i=0;i<pixels.length;i+=4){
        if(pixels[i]>200 && pixels[i+1]<50 && pixels[i+2]>200) width=Math.max(width,(i/4)%160+1);
      }
      return width;
    })()`);
    }
    const narrow = await cursorWidth('ABC'),
      wide = await cursorWidth('中文');
    const before = await js('fixture.size(false)'),
      hidden = await js('fixture.size(true)'),
      restored = await js('fixture.size(false)');
    console.log({ renderer, narrow, wide, before, hidden, restored });
    await js('fixture.destroy()');
    assert.ok(narrow > 0);
    assert.equal(wide, 2 * narrow);
    assert.deepEqual(hidden, before);
    assert.deepEqual(restored, before);
  },
  { plugins: [{ name: 'restty-test', config: () => ({ optimizeDeps: { include: ['restty'] } }) }] },
);
