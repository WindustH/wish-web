import assert from 'node:assert/strict';
import { browserFixture } from './browserFixture.mjs';

// A real encoded image from the same slow GET on an old server (no size headers).
const bytes = Buffer.from('UklGRiIAAABXRUJQVlA4TBYAAAAvKQAaAAfQ0v5H/wNAQvg/X4rof0oH', 'base64');
const ids = ['a'.repeat(64), 'b'.repeat(64)];
const pending = new Map(), requests = [];
const html = `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><div id="app"></div><script type="module">
import { createApp,h,ref } from 'vue';import BlobImage from '/src/domain/media/BlobImage.vue';
import { setBaseUrl } from '/src/core/api/client.ts';import { blobUrl } from '/src/core/api/endpoints.ts';
import '/src/styles/tokens.css';import '/src/styles/components.css';
setBaseUrl(location.origin+'/api','fixture');const id=ref('${ids[0]}');
createApp({render:()=>h(BlobImage,{id:'photo',zoom:false,src:blobUrl('test/'+id.value),alt:'portrait'})}).mount('#app');window.fixture={id};</script>`;
await browserFixture(html,async({js,until})=>{
  const known='document.querySelector("#photo").classList.contains("image-size-known")';
  const pendingImage='document.querySelector("#photo").getAttribute("aria-busy")==="true"';
  const motion='getComputedStyle(document.querySelector("#photo"),"::before").animationName';
  async function response(id) {
    for(let i=0;i<100&&!pending.has(id);i++) await new Promise(r=>setTimeout(r,20));
    assert.ok(pending.has(id),'existing preview GET reached loopback');return pending.get(id);
  }
  const first=await response(ids[0]);
  await until(pendingImage+' && !'+known,'old server initially has no dimensions');
  assert.equal(await js(motion),'spin');
  first.write(bytes.subarray(0,12));first.write(bytes.subarray(12,25));
  await until(pendingImage+' && '+known,'geometry after a split WebP header, before the rest of the response');
  const ratio=()=>js(`(()=>{const s=getComputedStyle(document.querySelector('#photo'),'::before');return parseFloat(s.width)/parseFloat(s.height)})()`);
  assert.ok(Math.abs((await ratio())-.4)<.001);assert.equal(await js(motion),'image-frame-breathe');
  first.end(bytes.subarray(25)); await until('!!document.querySelector("#photo.image-ready")','completed legacy image displays');
  await js(`fixture.id.value='${ids[1]}'`);const second=await response(ids[1]);
  await until(pendingImage+' && '+known,'original dimensions from response headers before the first body byte');
  assert.ok(Math.abs((await ratio())-.4)<.001);
  second.end(bytes);await until('!!document.querySelector("#photo.image-ready")','completed image displays');
  assert.deepEqual(requests,ids,'one request per image, no size probe, HEAD, or range fetch');
},{middleware(req,res,next){const id=ids.find(id=>req.url?.includes(id));if(!id)return next();
  assert.ok(req.url.includes('/image?width='));requests.push(id);pending.set(id,res);
  res.writeHead(200,{'Content-Type':'image/webp','Cache-Control':'no-store',...(id===ids[1]?{'X-Wish-Image-Width':'420','X-Wish-Image-Height':'1050'}:{})});res.flushHeaders();}});
