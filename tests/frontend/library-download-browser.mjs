import assert from 'node:assert/strict';
import { browserFixture } from './browserFixture.mjs';
const html=`<script type="module">
import {saveApiFile} from '/src/ui/download.ts';import {setBaseUrl,setAccessToken} from '/src/core/api/client.ts';
import {blobUrl} from '/src/core/api/endpoints.ts';import {useToasts} from '/src/ui/toast.ts';
const owner='a'.repeat(8)+'-aaaa-4aaa-8aaa-aaaaaaaaaaaa', blob='b'.repeat(64),base='http://127.0.0.1:9999/'+owner+'/api';
setBaseUrl(base);setAccessToken('fixture-secret');window.__TAURI_INTERNALS__={};const grants=[],native=[];
window.fetch=async (url,opts)=>{grants.push({url:String(url),method:opts.method,auth:new Headers(opts.headers).get('authorization')});return Response.json({path:'/sessions/'+owner+'/blobs/'+blob+'?expires=99&v='+'e'.repeat(32)+'&signature='+'c'.repeat(64)})};
window.wishPackageDownload={postMessage(s){const data=JSON.parse(s);native.push(data);this.onmessage({data:JSON.stringify({id:data.id,location:'Download/'+data.filename})})}};
window.fixture={go:()=>saveApiFile(blobUrl(owner+'/'+blob),'报告 1.pdf'),grants,native,notices:useToasts()};</script>`;
await browserFixture(html,async({js})=>{await js('fixture.go()');const [calls,posts]=await js('[fixture.grants,fixture.native]');assert.equal(calls.length,1);assert.ok(calls[0].url.endsWith('/playback'));assert.equal(calls[0].method,'POST');assert.equal(calls[0].auth,'Bearer fixture-secret');assert.equal(posts.length,1);assert.equal(posts[0].kind,'blob');assert.equal(posts[0].filename,'报告 1.pdf');assert.ok(posts[0].url.includes('&signature='));assert.ok(!JSON.stringify(posts).includes('fixture-secret'));console.log('Android library download uses a signed original-file grant without buffering the body in the WebView');});
