import assert from "node:assert/strict";
import test from "node:test";
import { createSync } from "@wish-web/src/core/state/syncSlice.ts";
import type { SseOptions } from "@wish-web/src/core/api/sse.ts";
import { bus } from "@wish-web/src/core/bus.ts";
import {
  sessionView,
  type SessionPhase,
} from "@wish-web/src/core/api/projections.ts";
import { runAttention } from '@wish-web/src/core/state/runAttention.ts';
import { prefs } from "@wish-web/src/core/state/prefsSlice.ts";
import { installBackgroundNotify } from "@wish-web/src/domain/chat/notify.ts";
import { use } from "@wish-web/src/platform/index.ts";
import { useToasts, dismissToast } from "@wish-web/src/ui/toast.ts";

function streamHarness() {
  let source!: SseOptions;
  const sync = createSync({
    url: (path) => path,
    connect: (options) => { source = options; return { close() {}, pause() {}, reconnectNow() {} }; },
  });
  sync.start();
  const send = (data: object) => source.onFrame!({ data: JSON.stringify(data), id: '', event: 'wish', retry: 0 });
  send({ type: 'snapshot' });
  return { send, stop: sync.stop };
}

test('notices require one authoritative new successful settlement, independently of unread', () => {
  let hidden = false;
  const system: string[] = [];
  use('app', { isHidden: () => hidden, promptInstall: async () => false, keepAwake: async () => false });
  use('notify', {
    isSupported: true, permission: () => 'granted', request: async () => 'granted',
    show: ({ tag }) => { system.push(tag!); return true; },
  });
  let viewing: string | undefined;
  const stop = installBackgroundNotify((id) => id === viewing);
  const { send, stop: close } = streamHarness();
  const items = useToasts(), previous = prefs.notifyOnFailure.value;
  const update = (id: string, phase: SessionPhase, history = false) => {
    const body = sessionView({ session: { id, name: id }, status: { config: {}, ...(history ? { last_run: { sequence: 8, outcome: 'completed' } } : {}) } });
    bus.emit('upsert.session', { id, body: { ...body, phase, running: phase === 'running' } });
  };
  const settle = (id: string, sequence: number, outcome = 'completed') => send({
    type: 'session_run_settled', id, name: id, last_run: { sequence, outcome },
    unseen_completion: outcome === 'completed' ? { sequence, token: id + sequence } : null,
  });
  try {
    update('a', 'idle', true);
    for (const phase of ['running', 'compacting', 'queued', 'idle'] as const) update('a', phase);
    settle('a', 9, 'interrupted');
    settle('a', 10, 'failed');
    assert.equal(items.value.length, 0);
    settle('a', 11);
    settle('a', 11);
    assert.deepEqual(items.value.map((item) => item.sessionId), ['a']);
    assert.equal(items.value[0]?.tone, 'success');
    viewing = 'a';
    settle('a', 12);
    viewing = undefined;
    settle('a', 12);
    assert.equal(items.value.length, 1, 'navigation does not replay a suppressed completion');
    send({ type: 'gap' });
    update('a', 'idle', true);
    assert.equal(items.value.length, 1, 'a reconnect projection does not trigger a notice');
    settle('archived', 100);
    send({ type: 'archive_restored', session_ids: ['archived'] });
    settle('archived', 15);
    assert.equal(items.value.filter((item) => item.sessionId === 'archived').length, 2);
    hidden = true;
    prefs.notifyOnFailure.value = false;
    settle('a', 20);
    assert.equal(runAttention.unread('a'), true, 'unread does not depend on permission or delivery');
    prefs.notifyOnFailure.value = true;
    settle('b', 8);
    assert.deepEqual(system, ['wish-session-idle-b']);
  } finally {
    close(); stop(); prefs.notifyOnFailure.value = previous;
    for (const item of items.value) dismissToast(item.id);
  }
});

test("global stream reports every scheduled retry and a fast session failure without a projection race", () => {
  let source!: SseOptions;
  const sync = createSync({
    url: path => path,
    connect: options => { source = options; return { close() {}, pause() {}, reconnectNow() {} }; },
  });
  use("app", {isHidden: () => false, promptInstall: async () => false, keepAwake: async () => false});
  let viewing = "background";
  const stop = installBackgroundNotify(id => id === viewing), items = useToasts();
  sync.start();
  const frame = (event: object) => source.onFrame!({data: JSON.stringify(event), id:"", event:"wish", retry:0});
  const identity = { id:"background", name:"Gallery" };
  const retry = { request_id:"search-7", operation:"web_search", max_retries:5, error:"HTTP 503" };
  try {
    frame({type:"snapshot"});
    frame({...identity,type:"session_retry",retry:{...retry,phase:"waiting",retry:1}});
    frame({...identity,type:"session_recovery",attempt:1});
    frame({...identity,type:"session_failed",ending:{type:"operation_failed",error:"Service unavailable"}});
    assert.equal(items.value.length,0,"current conversation handles its own run events");
    viewing = "another-session";
    const body = sessionView({session:identity, status:{config:{}}});
    bus.emit('upsert.session',{id:identity.id, body:{...body,running:true}});
    bus.emit('upsert.session',{id:identity.id, body:{...body,running:false,last_error:{message:'recorded failure',family:''}}});
    assert.equal(items.value.length,0,'a projection cannot announce the same failure a second time');
    for (const attempt of [1, 2, 3]) {
      for(const phase of ["waiting", "attempting", "finished"]) {
        frame({...identity,type:"session_retry",retry:{...retry,phase,retry:attempt}});
      }
    }
    frame({...identity,type:"session_recovery",attempt:1});
    frame({...identity,type:"session_failed",ending:{type:"operation_failed",error:"Service unavailable"}});
    frame({type:"gap"});
    assert.deepEqual(items.value.map(x=>x.icon), ["refresh-cw","refresh-cw","refresh-cw","refresh-cw","circle-x"]);
    assert.deepEqual(items.value.map(item=>item.tone), ["warning","warning","warning","warning","error"]);
    for (const [index, item] of items.value.slice(0,3).entries()) {
      assert.ok(item.text.includes((index+1) + "/5"));
      assert.equal(item.sessionId, identity.id);
      assert.equal(item.detail, "HTTP 503");
    }
    assert.equal(items.value.at(-1)?.detail, "Service unavailable");
  } finally {
    sync.stop(); stop(); for (const item of items.value) dismissToast(item.id);
  }
});

test('foreground completions coalesce by parent; no child completion uses a system notification', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let hidden = false;
  const system: string[] = [];
  const opened: string[] = [];
  use('app', { isHidden: () => hidden, promptInstall: async () => false, keepAwake: async () => false });
  use('notify', {
    isSupported: true,
    permission: () => 'granted',
    request: async () => 'granted',
    show: (n) => {
      system.push(n.title);
      return true;
    },
  });
  const stop = installBackgroundNotify(
    () => false,
    (p) => opened.push(p),
  );
  const { send, stop: close } = streamHarness();
  const settle = (id: string, p: string) => send({
    type: 'session_run_settled', id, name: id, parent_id: p,
    last_run: { sequence: 1, outcome: 'completed' }, unseen_completion: { sequence: 1, token: id },
  });
  try {
    for (const [id, p] of [
      ['a', 'p'],
      ['b', 'p'],
      ['c', 'q'],
    ] as const) {
      settle(id, p);
    }
    t.mock.timers.tick(2999);
    assert.equal(useToasts().value.length, 0);
    t.mock.timers.tick(1);
    const group = useToasts().value.find((t) => t.sessionId === 'p');
    const one = useToasts().value.find((t) => t.sessionId === 'c');
    assert.equal(group?.sessionId, 'p');
    assert.match(group!.text, /2/);
    group!.action!.run();
    assert.deepEqual(opened, ['p']);
    assert.equal(one?.sessionId, 'c');
    hidden = true;
    settle('d', 'p');
    t.mock.timers.tick(3000);
    assert.equal(useToasts().value.length, 2);
    assert.deepEqual(system, []);
  } finally {
    close(); stop();
    for (const t of useToasts().value) dismissToast(t.id);
  }
});
