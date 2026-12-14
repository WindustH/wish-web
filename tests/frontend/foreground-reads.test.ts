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
