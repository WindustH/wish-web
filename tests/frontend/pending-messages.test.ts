import assert from 'node:assert/strict';
import test from 'node:test';
import { ApiError, setBaseUrl } from '@wish-web/src/core/api/client.ts';
import { createPendingMessages, pendingUserContent } from '@wish-web/src/core/state/pendingMessages.ts';

async function flush() {
  for (let index = 0; index < 12; index++) await Promise.resolve();
}

test('an uncertain send keeps its draft and waits for the existing queue or history echo', async () => {
  const requests: unknown[] = [];
  let fail!: (error: Error) => void;
  const pending = createPendingMessages({
    scope: () => 'test-server',
    accepted() {},
    send(_owner, body) {
      requests.push(body);
      return requests.length === 1
        ? new Promise((_, reject) => { fail = reject; })
        : Promise.resolve({ id: '42', entry: 42, request_id: body.request_id });
    },
  });
  const draft = { text: 'first', attachments: [] };
  try {
    const first = pending.enqueue('s', { ...draft, metadata: { reply_sources: { p: true } } }, draft, false);
    pending.enqueue('s', { text: 'second', attachments: [] }, { text: 'second', attachments: [] }, true);
    assert.deepEqual(pending.messages.value.map((item) => item.draft.text), ['first', 'second']);
    await flush();
    assert.equal(requests.length, 1);
    assert.deepEqual(requests[0], {
      content: 'first', blocks: [],
      request_id: first, metadata: { reply_sources: { p: true } },
    });
    fail(new TypeError('timed out'));
    await flush();
    assert.equal(pending.messages.value[0]?.state, 'failed');
    assert.equal(pending.messages.value[0]?.uncertain, true);
    assert.equal(pending.messages.value[0]?.retryable, true);
    assert.equal(requests.length, 1, 'a lost receipt holds later input');
    assert.equal(pending.discard(first)?.text, draft.text);
    await flush();
    assert.equal(requests.length, 2);
    assert.equal(pending.messages.value[0]?.entry, 42);
    pending.reconcile('s', new Set(['42']), new Set());
    assert.deepEqual(pending.messages.value, []);
  } finally {
    pending.forget('s');
  }
});

test('a rejected upload can return its original draft and attachment to the editor', async () => {
  const pending = createPendingMessages({
    scope: () => 'test-server',
    accepted() {},
    upload: async () => { throw new ApiError(413, 'too_large', 'Too large', '', false); },
    send: async () => { throw new Error('an upload failure must not submit input'); },
  });
  const attachment = {
    name: 'original.txt', kind: 'file' as const, mime: 'text/plain',
    bytes: new TextEncoder().encode('original bytes').buffer,
  };
  const draft = { text: 'original draft', attachments: [attachment] };
  const id = pending.enqueue('s', draft, draft, false);
  await flush();
  assert.equal(pending.messages.value[0]?.uncertain, false);
  const recovered = pending.discard(id);
  assert.equal(recovered?.text, draft.text);
  assert.equal(recovered?.attachments[0]?.bytes, attachment.bytes);
  assert.deepEqual(pending.messages.value, []);
});

test('manual retry repeats the original identified request without uploading its attachments again', async () => {
  const requests: unknown[] = [];
  let uploads = 0;
  const pending = createPendingMessages({
    scope: () => 'test-server',
    accepted() {},
    upload: async () => {
      uploads++;
      return { blocks: [{ type: 'file', blob_id: 'file', byte_count: 1 }], uploaded: [] };
    },
    send: async (_owner, body) => {
      requests.push(body);
      if (requests.length === 1) throw new TypeError('response lost');
      return { id: '42', entry: 42, request_id: body.request_id };
    },
  });
  const attachment = { kind: 'file' as const, mime: 'text/plain', bytes: new Uint8Array([1]).buffer };
  const draft = { text: 'retry this', attachments: [attachment] };
  try {
    const id = pending.enqueue('s', draft, draft, false);
    await flush();
    assert.equal(requests.length, 1, 'there is no automatic retry');
    assert.equal(pending.messages.value[0]?.retryable, true);
    assert.equal(pending.retry(id, false), true);
    assert.equal(pending.retry(id, false), false, 'double click sends once');
    await flush();
    assert.equal(requests.length, 2);
    assert.equal(uploads, 1);
    assert.deepEqual(requests[1], requests[0]);
    assert.equal(pending.messages.value[0]?.entry, 42);
    pending.reconcile('s', new Set(), new Set([id]));
    assert.deepEqual(pending.messages.value, []);
  } finally {
    pending.forget('s');
  }
});

test('the pending user bubble preserves pasted text and the position of files', () => {
  const file = `<file-${'a'.repeat(64)}>`;
  const paste = `<paste-${'b'.repeat(64)}>`;
  const bytes = new TextEncoder().encode('pasted text\nnext line').buffer;
  const content = pendingUserContent('s', { text: `before ${file} ${paste}`, attachments: [
    { kind: 'file', mime: 'text/plain', bytes, name: 'example.txt', placeholder: file },
    { kind: 'file', mime: 'text/plain', bytes, pastedText: true, placeholder: paste },
  ] });
  assert.deepEqual(content.map((part) => part.type), ['text', 'file', 'text']);
  assert.equal(content[2]?.type === 'text' && content[2].text, ' pasted text\nnext line');
});

test('an acknowledged preview is removed if the persisted entry takes too long to appear', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const pending = createPendingMessages({
    scope: () => 'test-server',
    accepted() {},
    send: async (_owner, body) => ({ id: '42', entry: 42, request_id: body.request_id }),
  });
  const draft = { text: 'received', attachments: [] };
  pending.enqueue('s', draft, draft, false);
  await flush();
  assert.equal(pending.messages.value[0]?.state, 'acked');
  t.mock.timers.tick(15_000);
  assert.deepEqual(pending.messages.value, []);
});

test('an explicitly unknown operation outcome never offers to resubmit the input', async () => {
  let calls = 0;
  const pending = createPendingMessages({
    scope: () => 'test-server',
    accepted() {},
    send: async () => {
      calls++;
      throw new ApiError(500, 'operation.outcome_unknown', 'Inspect the queue', '', false, { kind: 'unknown' });
    },
  });
  const draft = { text: 'do not resend', attachments: [] };
  const id = pending.enqueue('s', draft, draft, false);
  await flush();
  assert.equal(pending.messages.value[0]?.uncertain, true);
  assert.equal(pending.messages.value[0]?.retryable, false);
  assert.equal(pending.retry(id, false), false);
  assert.equal(calls, 1);
  pending.forget('s');
});

test("queued input reuses its exact wire body and id, without a probe or a fallback to steering", async () => {
  const requests: unknown[] = [];
  let uploads = 0;
  const pending = createPendingMessages({
    scope: () => "test-server",
    accepted() {},
    upload: async () => {
      uploads++;
      return {
        blocks: [{ type: "file", blob_id: "file", byte_count: 1 }],
        uploaded: [],
      };
    },
    send: async (_owner, body) => {
      requests.push(body);
      if (requests.length === 1)
        throw new TypeError("receipt lost after submit");
      return {
        id: "42",
        entry: 42,
        request_id: body.request_id,
        status: "queued",
      };
    },
  });
  const draft = {
    text: "after this run",
    mode: "queue" as const,
    attachments: [
      {
        kind: "file" as const,
        mime: "text/plain",
        bytes: new Uint8Array([1]).buffer,
      },
    ],
  };
  try {
    const id = pending.enqueue("s", draft, draft, true);
    await flush();
    assert.deepEqual(requests, [
      {
        content: draft.text,
        blocks: [{ type: "file", blob_id: "file", byte_count: 1 }],
        request_id: id,
        metadata: undefined,
        mode: "queue",
      },
    ]);
    assert.equal(pending.messages.value[0]?.uncertain, true);
    assert.equal(pending.messages.value[0]?.draft.mode, "queue");
    assert.equal(pending.retry(id, false), true);
    await flush();
    assert.equal(requests.length, 2);
    assert.equal(uploads, 1);
    assert.deepEqual(requests[1], requests[0]);
    pending.reconcile("s", new Set(), new Set([id]));
    assert.deepEqual(pending.messages.value, []);
  } finally {
    pending.forget("s");
  }
});

test('a receipt for a different request cannot acknowledge a pending message', async () => {
 setBaseUrl('http://wish-test.invalid/api');
 const original = globalThis.fetch;
 let wireId: string | undefined;
 globalThis.fetch = async (_, options) => {
   wireId = JSON.parse(String(options?.body)).request_id;
   return Response.json({entry: 1, request_id: 'different'});
 };
 const pending = createPendingMessages({scope: () => 's', accepted() {assert.fail('wrong receipt');}});
 const draft={text:'hello', attachments:[]};
 try {
   const id = pending.enqueue('s',draft,draft,false);
   await new Promise(resolve => setTimeout(resolve, 0));
   assert.equal(wireId, id);
   assert.equal(pending.messages.value[0]?.state,'failed'); assert.equal(pending.messages.value[0]?.uncertain,true);
 } finally {globalThis.fetch = original; pending.forget('s');}
});


test('a failed head blocks only its own session until retry or durable echo', async () => {
  for (const action of ['retry','echo']) {
    const sent: string[] = [];
    const pending = createPendingMessages({scope: () => 'server', accepted() {}, send: async (owner,body) => {
      sent.push(owner + ':' + body.content);
      if (sent.length === 1) throw Error('receipt unavailable');
      return {id: '1', entry:1, request_id: body.request_id};
    }});
    const add = (owner:string,text:string) => pending.enqueue(owner,{text,attachments:[]},{text,attachments:[]},false);
    try {
      const head = add('a','1'); await flush(); add('a','2'); add('b','1'); await flush();
      assert.deepEqual(sent,['a:1','b:1']);
      if (action === 'retry') assert.ok(pending.retry(head,false));
      else pending.reconcile('a',new Set(),new Set([head]));
      await flush();
      assert.deepEqual(sent,action === 'retry' ? ['a:1','b:1','a:1','a:2'] : ['a:1','b:1','a:2']);
    } finally {pending.forget('a');pending.forget('b');}
  }
});

test('forgetting an owner during upload cannot submit input after the upload finishes', async () => {
  let finish!: () => void;
  let sends = 0;
  const pending = createPendingMessages({
    scope: () => 'test-server', accepted() {},
    upload: () => new Promise(resolve => { finish = () => resolve({ blocks: [], uploaded: [] }); }),
    send: async () => { sends++; throw new Error('unexpected input'); },
  });
  const draft = { text: 'old session', attachments: [{ kind: 'file' as const, mime: 'text/plain', bytes: new ArrayBuffer(1) }] };
  pending.enqueue('old', draft, draft, false);
  await flush();
  pending.forget('old');
  finish();
  await flush();
  assert.equal(sends, 0);
  assert.deepEqual(pending.messages.value, []);
});

test('the editor receives exactly one handoff even if a durable echo beats the HTTP response', async () => {
  const results: string[] = [];
  let fail!: () => void;
  const p = createPendingMessages({ accepted() {}, send: () => new Promise((_, reject) => { fail = () => reject(new Error('late response')); }) });
  const draft = { text: 'kept until echo', attachments: [] };
  const id = p.enqueue('s', draft, draft, false, result => results.push(result.status));
  assert.deepEqual(results, []);
  p.reconcile('s', new Set(), new Set([id]));
  fail(); await flush();
  assert.deepEqual(results, ['accepted']);
  assert.deepEqual(p.messages.value, []);
});

test('a confirmed refusal belongs to the original editor; an ambiguous response still belongs to the outbox', async () => {
  const results: string[] = [];
  for (const [code, expected] of [['session.provider_unavailable', 'refused'], ['operation.outcome_unknown', 'uncertain']]) {
    const p = createPendingMessages({ accepted() {}, send: async () => { throw new ApiError(409, code!, 'error', '', false); } });
    const draft = { text: 'first', attachments: [] };
    const id = p.enqueue('s', draft, draft, false, result => results.push(result.status));
    await flush();
    assert.equal(results.at(-1), expected);
    if (expected === 'refused') assert.deepEqual(p.messages.value, []);
    else { assert.equal(p.messages.value[0]?.uncertain, true); assert.equal(p.retry(id, false), false); }
    p.forget('s');
  }
});
