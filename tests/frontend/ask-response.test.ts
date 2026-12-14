import { test } from 'node:test';
import assert from 'node:assert/strict';
import contract from '../fixtures/error_contract/v1.json' with { type: 'json' };
import { ApiError } from '@wish-web/src/core/api/client.ts';
import { describeError } from '@wish-web/src/core/i18n/errorMessages.ts';
import { i18n } from '@wish-web/src/core/i18n/index.ts';
import { readAskResponse } from '@wish-web/src/domain/chat/readAskResponse.ts';

function sse(chunks: string[]) {
  return new Response(
    new ReadableStream({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(new TextEncoder().encode(chunk));
        controller.close();
      },
    }),
    { headers: { 'content-type': 'text/event-stream' } },
  );
}

test('BTW displays text as each SSE delta arrives across split CRLF frames', async () => {
  const seen: string[] = [];
  const response = sse([
    'event: model_event\r\ndata: {"TextDelta":{"index":0,"delta":"你"}}\r\n',
    '\r\nevent: model_event\r\ndata: {"TextDelta":{"index":0,"delta":"好"}}\r\n\r\n',
    'event: done\r\ndata: {}\r\n\r\n',
  ]);
  await readAskResponse(response, (text) => seen.push(text));
  assert.deepEqual(seen, ['你', '好']);
});

test('BTW displays complete JSON replies from non-streaming model protocols', async () => {
  const seen: string[] = [];
  const response = Response.json({
    messages: [{ Reasoning: { display: 'hidden' } }, { Assistant: { content: [{ Text: { text: '可见回答' } }] } }],
  });
  await readAskResponse(response, (text) => seen.push(text));
  assert.deepEqual(seen, ['可见回答']);
});

test('BTW keeps partial text and reports stream errors', async () => {
  const seen: string[] = [];
  const response = sse([
    'event: model_event\ndata: {"TextDelta":{"index":0,"delta":"部分"}}\n\n',
    `event: ${contract.sse.model_stream_failed.event}\ndata: ${JSON.stringify({ ...contract.sse.model_stream_failed.data, message: '上游断开' })}\n\n`,
  ]);
  i18n.setLocale('zh');
  await assert.rejects(
    readAskResponse(response, (text) => seen.push(text)),
    (error: Error & { code?: string; details?: unknown }) => {
      assert.equal(error.code, 'upstream.failed');
      assert.deepEqual(error.details, contract.sse.model_stream_failed.data.error_details);
      assert.deepEqual(describeError(error), { message: '上游服务未能完成请求。', original: '上游断开' });
      return true;
    },
  );
  assert.deepEqual(seen, ['部分']);
});

test('BTW rejects malformed JSON with event context', async () => {
  await assert.rejects(
    readAskResponse(sse(['event: model_event\ndata: {broken}\n\n']), () => {}),
    /Invalid JSON.*model_event/,
  );
});

test('BTW bounds an unterminated frame and cancels its reader', async () => {
  let cancelled = false;
  const chunk = new TextEncoder().encode('x'.repeat(1024 * 1024));
  const response = new Response(
    new ReadableStream({
      pull(controller) {
        controller.enqueue(chunk);
      },
      cancel() {
        cancelled = true;
      },
    }),
    { headers: { 'content-type': 'text/event-stream' } },
  );
  await assert.rejects(
    readAskResponse(response, () => {}),
    /size limit/,
  );
  assert.equal(cancelled, true);
});

test('BTW shares the HTTP error contract; uncoded HTTP and stream errors do not expose arbitrary bodies', async () => {
  const ignore = () => {};
  const response = Response.json(
    { error: { code: 'server.shutting_down', message: 'A new diagnostic', details: null } },
    { status: 409 },
  );
  await assert.rejects(readAskResponse(response, ignore), (error) => {
    assert.ok(error instanceof ApiError);
    assert.equal(error.code, 'server.shutting_down');
    assert.equal(error.details, null);
    return true;
  });
  await assert.rejects(
    readAskResponse(Response.json({ error: { message: 'internal path' } }, { status: 502 }), ignore),
    /^ApiError: HTTP 502$/,
  );
  await assert.rejects(
    readAskResponse(sse(['event: error\ndata: {"message":"internal path"}\n\n']), ignore),
    /The model request failed/,
  );
});
