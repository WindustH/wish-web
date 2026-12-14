import { test } from 'node:test';
import assert from 'node:assert/strict';
import { operationFailure, displayFailure } from '@wish-web/src/core/api/failures.ts';
import { sessionView } from '@wish-web/src/core/api/projections.ts';
const failed = (error: unknown) => ({type:'operation_finished',outcome:{Failed:error}});
test('snapshot exposes upstream permission error with HTTP status and code', () => {
  const view=sessionView({session:{id:'test'},status:{config:{},last_operation:failed({Upstream:{status:429,code:'1311',message:'模型无权限'}})}});
  assert.equal(view.last_error!.message,'模型无权限');
  assert.equal(view.last_error!.family,'Upstream · HTTP 429 · 1311');
});
test('backend build, transport, protocol and operation errors remain visible', () => {
  for(const family of ['Build','Malformed','Transport']) assert.equal(operationFailure(failed({[family]:'failure'}))!.message,'failure');
  assert.equal(operationFailure(failed({Unsupported:{feature:'image',subject:'model',reason:'not supported'}}))!.message,'not supported');
  assert.equal(operationFailure({type:'operation_failed',error:'storage failed'})!.message,'storage failed');
  assert.equal(operationFailure({outcome:{StreamFailed:{reason:{Failed:{Transport:{message:'connection lost'}}}}}})!.message,'connection lost');
  assert.ok(operationFailure({outcome:{ModelStopped:{stop_reason:'MaxTokens'}}}));
  assert.ok(operationFailure({outcome:'ToolOutcomeUnknown'}));
});
test('success, voluntary interruption and request cancellation are not failures', () => {
  for(const outcome of ['Completed','Interrupted']) assert.equal(operationFailure({outcome}),null);
  assert.equal(displayFailure({name:'AbortError',message:'aborted'}),null);
  assert.equal(operationFailure(null),null);
});
test('HTTP and network request errors retain useful detail', () => {
  assert.deepEqual(displayFailure({status:401,detail:'unauthorized',code:'401'}),{message:'unauthorized',family:'HTTP 401 · 401'});
  assert.equal(displayFailure(new Error('network unavailable'))!.message,'network unavailable');
});

test('credential expiry retains its error family instead of displaying a bare Unix timestamp', () => {
  const failure = operationFailure(failed({Renewal:{expires_at:1793352045}}));
  assert.equal(failure?.family, 'Renewal');
  assert.match(failure!.message, /credentials expired/);
  assert.doesNotMatch(failure!.message, /1793352045/);
});

test('coded operation refusals and terminal outcomes preserve the envelope and never use vendor codes as UI keys', () => {
  const payload = {message:'Reworded',code:'upstream.failed',details:{status:429,retry_after_ms:3000}};
  const expected = {...payload,family:'HTTP 429'};
  assert.deepEqual(operationFailure(failed(payload)),expected);
  assert.deepEqual(operationFailure({outcome:{StreamFailed:{reason:payload}}}),{...expected,family:'StreamFailed · HTTP 429'});
  assert.deepEqual(operationFailure({type:'operation_failed',error:'Safe message',error_code:'session.running',error_details:null}),{
    message:'Safe message',code:'session.running',details:null,family:'',
  });
  assert.equal(operationFailure({outcome:'ToolOutcomeUnknown'})?.code,'run.tool_outcome_unknown');
  assert.equal(operationFailure(failed({Upstream:{status:429,code:'session.running',message:'Vendor error'}}))?.code,undefined);
});
