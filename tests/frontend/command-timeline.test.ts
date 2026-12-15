import assert from 'node:assert/strict';
import test from 'node:test';
import { entryView } from '@wish-web/src/core/api/projections.ts';
import { groupEntries } from '@wish-web/src/domain/chat/grouping.ts';
import { formState } from '@wish-web/src/features/sessions/askUser.ts';
import { fileEdits, stepFailed } from '@wish-web/src/features/sessions/entries/processDetails.ts';
const event = (seq:number, value:any) => entryView({record:{sequence:seq,recorded_at:'2026-10-26T00:00:00Z'}, content:{kind:'event',value:{Application:value}}},'session');
test('command invocations project as tool calls, not generic history events', () => {
  for (const [index, name] of ['web_fetch', 'web_search', 'task', 'ask_user', 'session'].entries()) {
    const call=event(index + 1,{type:'command_tool_use',name,arguments:{questions:[{type:'text',question:'Name?'}]}});
    assert.equal(call.payload.content[0].type,'tool_call');
    if (call.payload.content[0].type==='tool_call') assert.equal(call.payload.content[0].id, `cmd-${index + 1}`);
    const grouped=groupEntries([call]);
    assert.equal(grouped.length, 1, name);
    assert.ok(!grouped.some((item:any)=>item.entry?.kind==='history_event'));
  }
});
test('shell edits keep full metadata diffs, and failed commands retain structured diagnostics',()=>{
  const step={kind:'entry',entry:{payload:{tool_name:'shell',result:{status:'failed',message:JSON.stringify({process:{exit_code:7},edits:[{path:'/a',changed:true}]})},metadata:{edits:[{path:'/a',diff:'+change'}]}}}};
  assert.equal(fileEdits(step)[0].diff,'+change');
  assert.equal(stepFailed(step),true);
});
test('slim Reasoning falls back to plaintext',()=>{
  const reasoning=entryView({record:{sequence:43,recorded_at:'2026-10-26T00:00:00Z'},content:{kind:'message',value:{id:1,origin:'Model',message:{Reasoning:{plaintext:'thought only',signature:'',ciphertext:''}}}}},'session');
  assert.deepEqual(reasoning.payload.content,[{type:'reasoning',display_summary:false,text:'thought only'}]);
});

test('identical command questions retain distinct form ids, decisions and late answers', () => {
  const ask = (seq:number, question_id:string) => event(seq,{type:'command_tool_use',name:'ask_user',question_id,arguments:{questions:[{type:'text',question:'Name?'}]}});
  const pending = [{call_id:'second',asked_at:0,timeout_seconds:1,timed_out:true,questions:[]}];
  const entries = [ask(10,'first'), ask(11,'second'),
    event(12,{type:'command_question_finished',question_id:'first',status:'answered',answers:[{text:'Alice'}]}),
    event(13,{type:'command_question_finished',question_id:'second',status:'timed_out'})];
  const [first, second] = groupEntries(entries);
  assert.ok(first?.type==='question' && second?.type==='question');
  assert.equal(first.callId,'first');
  assert.equal(second.callId,'second');
  assert.deepEqual(formState(first,pending),{kind:'answered',answers:[{text:'Alice'}]});
  assert.deepEqual(formState(second,pending),{kind:'timed_out',open:true});
  assert.deepEqual(formState(second,[]),{kind:'timed_out',open:false});
  const stale=groupEntries([ask(14,'gone')])[0];
  assert.ok(stale?.type==='question');
  assert.equal(formState(stale,pending).kind,'cancelled');
  const late=entryView({record:{sequence:15},content:{kind:'message',value:{id:15,message:{Developer:{metadata:{source:'ask_user_answer',call_id:'second',answers:[{text:'Bob'}]},content:[]}}}}},'session');
  const card=groupEntries([...entries,late])[1];
  assert.ok(card?.type==='question');
  assert.deepEqual(formState(card,[]),{kind:'late',answers:[{text:'Bob'}]});
});
