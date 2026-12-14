import assert from 'node:assert/strict';
import { browserFixture } from './browserFixture.mjs';
import { writeScreenshot } from '../artifacts.mjs';

// Four seconds of silence (mono 8-bit PCM) keep this test independent of ffmpeg.
const wav = Buffer.alloc(44 + 32000, 128);
Buffer.from('524946460000000057415645666d74201000000001000100401f0000401f00000100080064617461', 'hex').copy(
  wav,
);
wav.writeUInt32LE(wav.length - 8, 4);
wav.writeUInt32LE(wav.length - 44, 40);
const html = `<!doctype html><html data-theme="dark"><meta name="viewport" content="width=device-width,initial-scale=1">
<body><div id="app" style="display:flex;height:100dvh"></div><script type="module">
import { createApp, h, ref } from 'vue';
import { TooltipProvider } from 'reka-ui';
import { registerBrowserPlatform } from '/src/platform/browser/index.ts';
import SessionBlobPreview from '/src/features/sessions/SessionBlobPreview.vue';
import '/src/styles/tokens.css';import '/src/styles/base.css';import '/src/styles/components.css';import '/src/styles/features.css';
registerBrowserPlatform({namespace:'side-chat-preview',version:1});
const text=JSON.stringify({format:'wish.side-chat/1',id:'chat',turns:[
  {id:'1',created:'2026-01-01',quote:'更新时保留会话',question:'可以继续吗？',answer:'可以从**检查点**继续。'},
  {id:'2',created:'2026-01-02',question:'还要手动发送吗？',answer:'不用。'}
]});
const chat={id:'a'.repeat(64),name:'record.wishchat',mime_type:'application/vnd.wish.side-chat+json',byte_count:new Blob([text]).size};
const audio={id:'b'.repeat(64),name:'sample.wav',mime_type:'audio/wav',byte_count:${wav.length}};
const file=ref(chat);window.fixture={unexpected:[],audio:()=>file.value=audio};
window.fetch=async(input)=>{
  const path=new URL(String(input),location.href).pathname;
  if(path.endsWith('/'+file.value.id+'/meta'))return Response.json(file.value);
  if(path.endsWith('/blobs/'+chat.id))return new Response(text);
  if(path.endsWith('/'+audio.id+'/playback'))return Response.json({path:'/sample.wav',expires_at:Date.now()/1000+600});
  fixture.unexpected.push(path);return new Response(null,{status:404});
};
createApp({render:()=>h(TooltipProvider,{},()=>h(SessionBlobPreview,{session:'s',blob:file.value,name:file.value.name}))}).mount('#app');
</script></body></html>`;
await browserFixture(
  html,
  async ({ js, send, until, click }) => {
    await send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 580,
      deviceScaleFactor: 1,
      mobile: true,
    });
    await until(
      `document.querySelectorAll('.ask-turn').length===2 && document.querySelector('.ask-turn strong')`,
      'recorded exchanges render',
    );
    assert.equal(await js(`document.querySelector('.ask-quote').textContent`), '更新时保留会话');
    assert.equal(await js(`document.querySelector('.ask-turn strong').textContent`), '检查点');
    assert.equal(await js(`!!document.querySelector('.ask-composer')`), false, 'library replay is read-only');
    await writeScreenshot(send, 'recorded-chat.png');
    await js('fixture.audio()');
    await until(`document.querySelector('.wish-audio audio')?.duration===4`, 'audio metadata');
    assert.equal(await js(`!!document.querySelector('audio[controls],video,.video-quote,.ask-turn')`), false);
    await click('.video-play');
    await until(`document.querySelector('audio').currentTime>0`, 'custom play');
    await click('.video-play');
    await until(`document.querySelector('audio').paused`, 'custom pause');
    await click('.video-volume button');
    assert.equal(await js(`document.querySelector('audio').muted`), true);
    await js(
      `{const s=document.querySelector('.video-seek');s.value='2';for(const name of ['input','change'])s.dispatchEvent(new Event(name));}`,
    );
    await until(`Math.abs(document.querySelector('audio').currentTime-2)<.05`, 'custom seek');
    await click('.video-speed');
    await until(`document.querySelector('[role=menuitem]')`, 'speed menu');
    await js(
      `[...document.querySelectorAll('[role=menuitem]')].find(e=>e.textContent.trim()==='1.5×').click()`,
    );
    await until(`document.querySelector('audio').playbackRate===1.5`, 'custom playback rate');
    for (const theme of ['dark', 'light']) {
      await js(`document.documentElement.dataset.theme='${theme}'`);
      assert.ok(
        await js(
          `(()=>{const b=document.querySelector('.video-buttons');return b.clientWidth>0 && b.scrollWidth<=b.clientWidth})()`,
        ),
      );
      await writeScreenshot(send, `audio-${theme}.png`);
    }
    assert.deepEqual(await js('fixture.unexpected'), []);
  },
  {
    middleware(req, res, next) {
      if (!req.url.startsWith('/api/sample.wav')) return next();
      const range = req.headers.range?.match(/^bytes=(\d+)-(\d*)$/);
      const start = Number(range?.[1] || 0),
        end = Number(range?.[2] || wav.length - 1);
      if (range) res.setHeader('Content-Range', `bytes ${start}-${end}/${wav.length}`);
      res.writeHead(range ? 206 : 200, {
        'Content-Type': 'audio/wav',
        'Accept-Ranges': 'bytes',
        'Content-Length': end - start + 1,
      });
      res.end(wav.subarray(start, end + 1));
    },
  },
);
