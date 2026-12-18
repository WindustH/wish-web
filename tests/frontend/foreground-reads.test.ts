import test from 'node:test';
import assert from 'node:assert/strict';
import { holdForegroundReads, foregroundReadDelay } from '@wish-web/src/core/api/foregroundReads.ts';
import { createSync } from '@wish-web/src/core/state/syncSlice.ts';
import type { SseOptions } from '@wish-web/src/core/api/sse.ts';
test('native foreground reads resume together without making cancelled reads wait',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});const done=holdForegroundReads(6500);
  const a=new AbortController(),b=new AbortController();let pending=true;
  const read=foregroundReadDelay(a.signal)!.then(()=>pending=false);
  const cancelled=foregroundReadDelay(b.signal);b.abort();await cancelled;assert.ok(pending);
  t.mock.timers.tick(6500);await read;assert.equal(pending,false);done();
  assert.equal(foregroundReadDelay(a.signal),undefined);
});
test('first foreground 502 signals transport repair without declaring a sustained outage',()=>{
 let stream!: SseOptions;
 let failures = 0;
 const sync = createSync({
   connect(options) { stream = options; return {pause(){},close(){},reconnectNow(){}}; },
   url: path => path,
   emit(name, ...[event]) {
     if (name === 'sync.transport-failure' && event && typeof event === 'object' && 'status' in event && event.status === 502) failures++;
   },
 });
 sync.start();
 const fail = () => stream.onState?.({state:'reconnecting', attempt:1, lastEventId:'', err:Object.assign(new Error(),{status:502})});
 fail();assert.equal(failures,1);assert.equal(sync.state.value,'reconnecting');sync.setVisible(false);fail();assert.equal(failures,1);sync.stop();
});

test('home reads retry short gateway failures only; writes and cancelled reads are never replayed',async t=>{
  const {get,post,setBaseUrl,ApiError}=await import('@wish-web/src/core/api/client.ts');
  setBaseUrl('https://wish.test/api');
  let calls=0;
  const fail=()=>new Response('',{status:502});
  const responses=[fail(),fail(),Response.json({ok:true}),fail(),Response.json({error:{code:'service.error',message:'test'}},{status:503}),fail()];
  t.mock.method(globalThis,'fetch',async()=>{calls++;return responses.shift() ?? fail()});
  assert.deepEqual(await get('/defaults',{retryGateway:true}),{ok:true});
  assert.equal(calls,3);
  await assert.rejects(post('/sessions',{},{retryGateway:true}),/502/);
  assert.equal(calls,4);
  await assert.rejects(get('/providers',{retryGateway:true}),(e:unknown)=>e instanceof ApiError && e.code==='service.error');
  assert.equal(calls,5);
  const controller=new AbortController();
  const read=get('/conversations',{signal:controller.signal,retryGateway:true});
  setTimeout(()=>controller.abort(),20);
  await assert.rejects(read,{name:'AbortError'});
  assert.equal(calls,6);
  await assert.rejects(get('/defaults',{retryGateway:true}),/502/);
  assert.equal(calls,9);
});
