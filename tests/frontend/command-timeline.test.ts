import assert from 'node:assert/strict';
import test from 'node:test';
import { entryView } from '@wish-web/src/core/api/projections.ts';
import { groupEntries } from '@wish-web/src/domain/chat/grouping.ts';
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
