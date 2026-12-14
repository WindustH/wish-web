import assert from 'node:assert/strict';
import test from 'node:test';
import {groupEntries,inlineChips} from '@wish-web/src/domain/chat/grouping.ts';
import {withoutQuietPolls} from '@wish-web/src/features/sessions/entries/quietPolls.ts';
const args={action:'execute',operation:{operation:'poll',execution_id:'job',wait_ms:1000,max_bytes:0}};
const call={kind:'assistant_message',seq:1,payload:{content:[{type:'tool_call',id:'call',name:'task',arguments:args}]}};
const text={kind:'assistant_message',seq:2,payload:{content:[{type:'text',text:'Keep me'}]}};
const out={execution_id:'job',process:{status:'running'},text:'',start_offset:0,next_offset:0};
const result=(status:string,output:object)=>({kind:'tool_result',seq:3,payload:{tool_call_id:'call',tool_name:'task',result:{status,output}}});
test('pending and empty running polls produce no activity, even when the result is in a later row',()=>{
  assert.deepEqual(withoutQuietPolls(groupEntries([call])),[]);
  const history=[call,text,result('success',out)];
  assert.deepEqual(inlineChips(withoutQuietPolls(groupEntries(history))),inlineChips(groupEntries([text])));
  assert.equal(history.length,3);
});
test('output, exit, failure, cancellation and non-poll task actions remain visible',()=>{
  for(const r of [result('success',{...out,text:'hello'}),result('success',{...out,process:{status:'exited'}}),result('failed',out),result('cancelled',out)]) {
    const groups=groupEntries([call,r]);assert.equal(withoutQuietPolls(groups),groups);
  }
  const start={...call,payload:{content:[{...call.payload.content[0],arguments:{...args,operation:{...args.operation,operation:'start'}}}]}};
  const groups=groupEntries([start,result('success',out)]);assert.equal(withoutQuietPolls(groups),groups);
});
