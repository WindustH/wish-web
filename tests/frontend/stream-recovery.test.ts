import assert from 'node:assert/strict';
import test from 'node:test';
import { reactive } from 'vue';
import { createEmptyStream, createStreamProcessor } from '@wish-web/src/core/state/chatStream.ts';

test('streaming tool arguments are preparation until execution actually starts, including reconnect', () => {
  const processor = createStreamProcessor({ onClose() {}, onHistoryPruned() {}, onScheduleRefresh() {}, onTurnComplete() {}, onNotice() {}, onError(e) { throw e; } });
  let state = createEmptyStream();
  const draft = { ModelStream: { ToolUseDelta: { index: 0, name: 'shell', arguments: '{"command":"sleep ' } } };
  const started = { ToolStarted: { call_id: 'call-1', name: 'shell' } };
  const send = (event: object) => { state = processor.processFrame(JSON.stringify({ type: 'session_event', event }), state); };
  send(draft);
  assert.equal(state.activity, 'preparingTool');
  assert.equal(state.currentTool, 'shell');
  send(started);
  assert.equal(state.activity, 'tool');
  state = processor.processFrame(JSON.stringify({ type: 'snapshot', data: { status: { running: true } }, live_events: [draft] }), state);
  assert.equal(state.activity, 'preparingTool');
  send(started);
  assert.equal(state.activity, 'tool');
  send({ ToolStarted: { call_id: 'call-2', name: 'web_search', arguments: {query:'maps'} } });
  assert.equal(state.runningTools?.length, 2);
  assert.equal(state.runningTools?.at(-1)?.args.query, 'maps');
  send({ ToolFinished: { call: { call_id: 'call-2' } } });
  assert.equal(state.currentTool, 'shell');
  send({ ToolFinished: { call: { call_id: 'call-1' } } });
  assert.equal(state.currentTool, null);
  send({ TurnStarted: { turn: 2 } });
  assert.equal(state.currentTool, null);
  assert.equal(state.activity, 'working');
});

test('checkpoint rewind removes speculative text, reasoning and tool arguments, including after reconnect', () => {
  const processor = createStreamProcessor({ onClose() {}, onHistoryPruned() {}, onScheduleRefresh() {}, onTurnComplete() {}, onNotice() {}, onError(e) { throw e; } });
  let state = createEmptyStream();
  const send = (event: object) => { state = processor.processFrame(JSON.stringify({ type: 'session_event', event: { ModelStream: event } }), reactive(state)); };
  send({ TextDelta: { index: 0, delta: 'kept ' } });
  send({ ReasoningDelta: { index: 1, delta: 'thinking' } });
  send({ Checkpoint: { revision: 1 } });
  send({ TextDelta: { index: 0, delta: 'discarded' } });
  send({ ReasoningDelta: { index: 1, delta: ' discarded' } });
  send({ ToolUseDelta: { index: 2, name: 'shell', arguments: '{"command":"wrong"}' } });
  send({ Rewind: { revision: 1 } });
  assert.equal(state.text, 'kept ');
  assert.equal(state.reasoning, 'thinking');
  assert.deepEqual(state.toolCalls, {});
  send({ Recovering: { attempt: 1, delay_ms: 1000 } });
  assert.equal(state.recovery?.attempt, 1);
  send({ TextDelta: { index: 0, delta: 'done' } });
  assert.equal(state.text, 'kept done');
  assert.equal(state.recovery, undefined);
  const prefix = [{ ModelStream: { TextDelta: { index: 0, delta: 'saved ' } } }];
  state = processor.processFrame(JSON.stringify({ type: 'snapshot', data: { status: { running: true } },
    stream_checkpoint: { revision: 2, events: prefix }, live_events: [{ ModelStream: { TextDelta: { index: 0, delta: 'saved discarded' } } }],
  }), state);
  assert.equal(state.text, 'saved discarded');
  send({ Rewind: { revision: 2 } });
  assert.equal(state.text, 'saved ');
});

test('compaction completion refreshes history without a popup', () => {
  const notices: string[] = [];
  let refreshes = 0;
  const processor = createStreamProcessor({
    onClose() {}, onHistoryPruned() {}, onTurnComplete() {}, onError(e) { throw e; },
    onNotice(message) { notices.push(message); },
    onScheduleRefresh() { refreshes++; },
  });
  const state = processor.processFrame(JSON.stringify({
    type: 'session_event', event: { ContextCompacted: { removed_entries: 3 } },
  }), { ...createEmptyStream(), standbyPreparing: true });
  assert.equal(state.standbyPreparing, false);
  assert.equal(refreshes, 1);
  assert.deepEqual(notices, []);
});


test('snapshot and checkpoint replay restore state without repeating live notifications or history reads', () => {
  const calls: string[] = [];
  const processor = createStreamProcessor({ onClose() {}, onHistoryPruned() {}, onError(e) { throw e; },
    onTurnStarted() { calls.push('start'); }, onNotice() { calls.push('notice'); },
    onScheduleRefresh() { calls.push('refresh'); }, onTurnComplete() { calls.push('finish'); } });
  const events = [{TurnStarted:{}}, {CompactionSummary:{}}, {CompactionTranslationFailed:{}}, {ResponseAccepted:{}},
    {ToolFinished:{call:{call_id:'1'}}}, {Finished:{}}, {ModelStream:{TextDelta:{index:0,delta:'saved'}}}];
  let state = processor.processFrame(JSON.stringify({type:'snapshot', stream_checkpoint:{revision:1,events}, live_events:events}), createEmptyStream());
  assert.equal(state.text, 'saved');
  assert.deepEqual(calls, ['refresh']);
  for (const event of events) state = processor.processFrame(JSON.stringify({type:'session_event',event}), state);
  assert.equal(calls.filter(c => c === 'notice').length, 1);
  assert.equal(calls.filter(c => c === 'finish').length, 3);
});
