import assert from 'node:assert/strict';
import test from 'node:test';
import { setImmediate as nextTurn } from 'node:timers/promises';
import { effectScope, ref } from 'vue';
import contract from '../fixtures/error_contract/v1.json' with { type: 'json' };
import { ApiError, get, setBaseUrl } from '@wish-web/src/core/api/client.ts';
import {
  batchLibraryItems,
  rememberDefaultModel,
  sessionDeletePreview,
  sessionsBatchDelete,
} from '@wish-web/src/core/api/endpoints.ts';
import type { ConfigSnapshot } from '@wish-web/src/core/api/types.ts';
import { saveConfigEdits } from '@wish-web/src/core/configEdits.ts';
import { describeEmbeddedError, describeError } from '@wish-web/src/core/i18n/errorMessages.ts';
import { i18n } from '@wish-web/src/core/i18n/index.ts';
import { chat } from '@wish-web/src/core/state/chatSlice.ts';
import { validDeletePreview } from '@wish-web/src/features/sessions/subtreeDeletion.ts';
import { useSessionSelection } from '@wish-web/src/features/sessions/useSessionSelection.ts';
import { openLocalMention } from '@wish-web/src/features/sessions/libraryTarget.ts';

const conflict = (code?: string, message = 'This can be reworded') =>
  Response.json({ error: { code, message, details: null } }, { status: 409 });

const configuration = (revision: string, other = 0): ConfigSnapshot =>
  ({ revision, config: { defaults: { provider: 'provider', model: 'old' }, other } }) as unknown as ConfigSnapshot;

test('coded HTTP errors retain raw details and localize without interpreting prose; proxy failures stay readable', async (t) => {
  setBaseUrl('https://wish.test/api');
  i18n.setLocale('zh');
  const details = { kind: 'original', ids: ['a'], refused_ids: ['b'], busy: [], busy_omitted: 2 };
  const responses = [
    ...['New diagnostic A', '完全不同的文案'].map((message) =>
      Response.json({ error: { code: 'session.archiving', message, details } }, { status: 409 }),
    ),
    conflict('some.unknown', 'Safe custom diagnostic.'),
    conflict(undefined, 'session is being archived'),
    new Response('<html>internal diagnostic should not leak</html>', { status: 502 }),
  ];
  t.mock.method(globalThis, 'fetch', async () => responses.shift());
  for (const original of ['New diagnostic A', '完全不同的文案']) {
    await assert.rejects(get('/test'), (error: unknown) => {
      assert.ok(error instanceof ApiError);
      assert.equal(error.code, 'session.archiving');
      assert.deepEqual(error.details, details);
      assert.deepEqual(describeError(error), { message: '会话正在归档，暂时无法执行此操作。', original });
      return true;
    });
  }
  await assert.rejects(get('/test'), (error: unknown) => describeError(error).message === 'Safe custom diagnostic.');
  await assert.rejects(
    get('/test'),
    (error: unknown) => error instanceof ApiError && error.code === 'http' && /409/.test(error.message),
  );
  await assert.rejects(get('/test'), (error: unknown) => error instanceof ApiError && error.message === 'HTTP 502');
});

test('both batch wrappers preserve item code and every details field, including null', async (t) => {
  setBaseUrl('https://wish.test/api');
  const failed = [
    {
      id: 'busy',
      status: 409,
      code: 'session.running_work',
      error: 'Diagnostic',
      details: { busy: [], busy_omitted: 3, ids: ['a'] },
    },
    { id: 'unknown', status: 404, code: 'request.not_found', error: 'Missing', details: null },
  ];
  const replies = [
    { succeeded: ['done'], failed },
    { succeeded: [{ id: 'done', entry: null }], failed },
  ];
  t.mock.method(globalThis, 'fetch', async () => Response.json(replies.shift()));
  const sessionBatch = await sessionsBatchDelete(['busy', 'unknown', 'done']);
  const libraryBatch = await batchLibraryItems('s', ['busy', 'unknown', 'done'], 'delete');
  assert.deepEqual(sessionBatch, { succeeded: ['done'], failed });
  assert.deepEqual(libraryBatch, { succeeded: [{ id: 'done', entry: null }], failed });
  assert.notEqual(describeError(sessionBatch.failed[0]!).message, 'Diagnostic');
});

test('configuration writes reapply only after config.changed, and a second refusal is returned', async (t) => {
  setBaseUrl('https://wish.test/api');
  let replies: Response[] = [],
    methods: string[] = [],
    writes: ConfigSnapshot[] = [];
  t.mock.method(globalThis, 'fetch', async (_url: URL, options: RequestInit) => {
    methods.push(options.method!);
    if (options.method === 'PUT') writes.push(JSON.parse(String(options.body)));
    return replies.shift();
  });
  const source = configuration('old');
  const updated = { ...source.config, defaults: { ...source.config.defaults, model: 'new' } };
  for (const code of [undefined, 'request.conflict', 'session.changed']) {
    replies = [conflict(code, 'configuration changed; reload before saving')];
    methods = [];
    await assert.rejects(saveConfigEdits(source, updated), ApiError);
    assert.deepEqual(methods, ['PUT']);
  }
  const latest = configuration('new', 42);
  const saved = { ...latest, config: { ...latest.config, defaults: { ...latest.config.defaults, model: 'new' } } };
  methods = [];
  writes = [];
  replies = [conflict('config.changed'), Response.json(latest), Response.json(saved)];
  assert.deepEqual(await saveConfigEdits(source, updated), saved);
  assert.deepEqual(methods, ['PUT', 'GET', 'PUT']);
  assert.deepEqual(writes[1], saved);
  methods = [];
  replies = [conflict('config.changed'), Response.json(latest), conflict('config.changed')];
  await assert.rejects(saveConfigEdits(source, updated), ApiError);
  assert.deepEqual(methods, ['PUT', 'GET', 'PUT']);
  methods = [];
  replies = [Response.json(source), conflict('config.changed'), Response.json(latest), conflict('config.changed')];
  await assert.rejects(rememberDefaultModel({ provider: 'provider', model: 'new' }), ApiError);
  assert.deepEqual(methods, ['GET', 'PUT', 'GET', 'PUT']);
});

test('local directory mentions only fall through to read-only directoriesList for the directory code', async (t) => {
  setBaseUrl('https://wish.test/api');
  const calls: [string, string][] = [];
  let code: string | undefined;
  const directory = { path: '/tmp/work', entries: [] };
  t.mock.method(globalThis, 'fetch', async (url: URL, options: RequestInit) => {
    calls.push([options.method!, url.pathname + url.search]);
    if (url.pathname.endsWith('/directories')) return Response.json(directory);
    const message = code === 'library.link_is_directory' ? 'New diagnostic' : 'linked path must be a regular file';
    return Response.json({ error: { code, message } }, { status: 400 });
  });
  const local = { kind: 'local' as const, path: '/tmp/work', placeholder: '@work' };
  for (code of [undefined, 'request.invalid_input', 'library.path_not_file'])
    await assert.rejects(openLocalMention('s', local), ApiError);
  assert.deepEqual(calls.splice(0), Array(3).fill(['POST', '/api/sessions/s/blobs/link']));
  code = 'library.link_is_directory';
  assert.deepEqual(await openLocalMention('s', local), { owner: 's', directory });
  assert.deepEqual(calls, [
    ['POST', '/api/sessions/s/blobs/link'],
    ['GET', '/api/directories?path=%2Ftmp%2Fwork&include_files=true'],
  ]);
});

test('the same Core v1 fixtures survive the Web client, localization, and preview validation', async (t) => {
  assert.equal(contract.version, 1);
  setBaseUrl('https://wish.test/api');
  const summary = contract.delete_preview.tree_busy;
  const replies = [
    Response.json(contract.batch.sessions),
    Response.json(contract.batch.library),
    Response.json(summary),
  ];
  for (const { status, body } of Object.values(contract.http)) {
    replies.push(
      Response.json(body, { status }),
      Response.json({ error: { ...body.error, message: 'Other prose' } }, { status }),
    );
  }
  t.mock.method(globalThis, 'fetch', async () => replies.shift());
  assert.deepEqual(await sessionsBatchDelete(['a']), contract.batch.sessions);
  assert.deepEqual(await batchLibraryItems('s', ['blob-a'], 'delete'), contract.batch.library);
  assert.deepEqual(await sessionDeletePreview(summary.root_id), summary);
  assert.ok(validDeletePreview(summary, summary.root_id));
  for (const { status, body } of Object.values(contract.http)) {
    const strings: string[] = [];
    for (const alternative of [body.error.message, 'Other prose']) {
      await assert.rejects(get('/fixture'), (error: unknown) => {
        assert.ok(error instanceof ApiError);
        assert.equal(error.code, body.error.code);
        assert.equal(error.status, status);
        assert.deepEqual(error.details, body.error.details);
        assert.equal(error.detail, alternative);
        strings.push(describeError(error).message);
        return true;
      });
    }
    assert.equal(strings[0], strings[1], `The localized copy for ${body.error.code} must not depend on message`);
  }
});

test('a changed session revision reads the new snapshot but never replays the model write', async (t) => {
  setBaseUrl('https://wish.test/api');
  const previous = chat.sessionId.value;
  const id = ref('revision-test');
  chat.sessionId.value = id.value;
  let methods: string[] = [],
    response: Response;
  t.mock.method(globalThis, 'fetch', async (_url: URL, { method }: RequestInit) => {
    methods.push(method!);
    if (method !== 'GET') return response;
    if (_url.pathname.endsWith('/providers')) return Response.json({ items: [{ id: 'p', models: { new: {} } }] });
    return Response.json({ session: { id: id.value, revision: 2, provider: 'p' }, status: { config: { model: 'x' } } });
  });
  const effect = effectScope();
  t.after(() => {
    effect.stop();
    chat.sessionId.value = previous;
  });
  const selection = effect.run(() => useSessionSelection(id))!;
  await nextTurn();
  for (const code of [undefined, 'request.conflict', 'config.changed', 'session.changed']) {
    methods = [];
    response = conflict(code, 'session changed; reload before saving');
    assert.equal(await selection.save({ model: 'new' }), true);
    await nextTurn();
    // The selector already owns revision 2. Only the provider lookup precedes PATCH.
    assert.deepEqual(methods, code === 'session.changed' ? ['GET', 'PATCH', 'GET'] : ['GET', 'PATCH']);
  }
});

test('settings and login use only code and allowlisted details; unknown prose cannot select a translation', () => {
  const first = 'manual proxy requires a URL',
    second = 'A different diagnostic';
  for (const locale of ['zh', 'en']) {
    i18n.setLocale(locale);
    for (const [code, details] of [
      ['proxy.url_scheme', null],
      ['config.invalid_field', { field: 'terminal.font_size', reason: 'out_of_range' }],
      ['config.secret_missing', { field: 'shell.env.*' }],
      ['login.duplicate_parameter', { parameter: 'state' }],
      ['login.token_exchange_failed', { status: 502 }],
      ['mcp.outcome_unknown', { kind: 'unknown' }],
      ['search.account_signed_out', null],
      ['terminal.input_busy', null],
    ] as const) {
      assert.equal(
        describeEmbeddedError(code, first, details, 'Fallback'),
        describeEmbeddedError(code, second, details, 'Fallback'),
      );
      assert.notEqual(describeEmbeddedError(code, first, details, 'Fallback'), first);
    }
    assert.equal(describeError(new Error(first)).message, first);
    assert.equal(describeError({ code: 'unrecognized.failure', message: first }).message, first);
    assert.equal(describeEmbeddedError(undefined, first, null, 'Fallback'), 'Fallback');
    const unsafe = 'PASSWORD_SHOULD_NOT_APPEAR';
    assert.doesNotMatch(
      describeEmbeddedError('login.duplicate_parameter', first, { parameter: unsafe }, 'Fallback'),
      new RegExp(unsafe),
    );
    assert.doesNotMatch(
      describeEmbeddedError('config.invalid_field', first, { field: unsafe, reason: unsafe }, 'Fallback'),
      new RegExp(unsafe),
    );
  }
});

test('Google enrollment and future login codes never expose upstream diagnostics', () => {
  const marker = 'PRIVATE_VENDOR_REASON';
  const reasons = [
    ['login.account_ineligible', /Antigravity/, /Antigravity/],
    ['login.project_required', /项目 ID/, /project ID/],
    ['login.enrollment_failed', /设置未完成/, /setup did not finish/],
    ['login.enrollment_timeout', /设置超时/, /setup timed out/],
    ['login.attempt_replaced', /取消/, /cancelled/],
    ['login.future_failure', /登录未完成/, /Sign-in did not complete/],
    ['login.token_exchange_failed', /HTTP 502/, /HTTP 502/],
  ] as const;
  for (const locale of ['zh', 'en']) {
    i18n.setLocale(locale);
    for (const [code, zh, en] of reasons) {
      const details = { reasonMessage: marker, status: 502 };
      const presentation = describeError({ code, message: marker, details });
      assert.match(presentation.message, locale === 'zh' ? zh : en);
      assert.equal(presentation.original, undefined);
      assert.ok(!presentation.message.includes(marker));
      assert.equal(describeEmbeddedError(code, marker, details, 'Fallback'), presentation.message);
    }
    assert.equal(describeEmbeddedError(undefined, marker, null, 'Fallback'), 'Fallback');
  }
});

test('Core embedded DTOs and WS errors localize without parsing their diagnostic', () => {
  const { search_disabled, ...withError } = contract.status;
  const rows = [
    ...Object.values(withError).map((row) => [row.error_code, row.error_details, row.error] as const),
    [search_disabled.problem_code, search_disabled.problem_details, search_disabled.problem] as const,
    [
      contract.ws.terminal_invalid_size.error_code,
      contract.ws.terminal_invalid_size.error_details,
      contract.ws.terminal_invalid_size.message,
    ] as const,
  ];
  for (const locale of ['zh', 'en']) {
    i18n.setLocale(locale);
    for (const [code, details, message] of rows) {
      const localized = describeEmbeddedError(code, message, details, 'Generic');
      assert.notEqual(localized, 'Generic');
      assert.equal(describeEmbeddedError(code, 'Reworded diagnostic', details, 'Generic'), localized);
    }
  }
});

test('outcome unknown is not retryable merely because the HTTP status is 5xx', async (t) => {
  setBaseUrl('https://wish.test/api');
  const results = [
    ['operation.outcome_unknown', 500],
    ['mcp.outcome_unknown', 504],
    ['terminal.input_writer_closed', 500],
    ['upstream.failed', 502],
  ] as const;
  let next = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    const [code, status] = results[next++]!;
    return Response.json(
      { error: { code, message: 'Changes may have taken effect', details: { kind: 'unknown' } } },
      { status },
    );
  });
  for (const [code] of results)
    await assert.rejects(get('/test'), (error: unknown) => {
      assert.ok(error instanceof ApiError);
      assert.equal(error.code, code);
      assert.equal(error.retryable, code === 'upstream.failed');
      return true;
    });
});

test('pairing discovers contract 5 and refuses a server that still advertises contract 4', async (t) => {
  const { PairingError, probePairing } = await import('@wish-web/src/core/api/pairing.ts');
  const base = 'https://wish.test/api';
  let serverContract = 4;
  const fetch = t.mock.method(globalThis, 'fetch', async (url: URL, options: RequestInit) => {
    assert.equal(url.href, `${base}/version`);
    assert.equal(new Headers(options.headers).get('X-Wish-Api-Contract'), '5');
    return Response.json({ name: 'wish', api_contract: serverContract });
  });
  await assert.rejects(
    probePairing(base, 'token'),
    (error) => error instanceof PairingError && error.kind === 'mismatch' && error.serverContract === 4,
  );
  serverContract = 5;
  assert.deepEqual(await probePairing(base, 'token'), { name: 'wish', api_contract: 5 });
  assert.equal(fetch.mock.callCount(), 2);
});

test('JSON requests and streamed resources retain the declared contract on runtime rejection', async t => {
  const { apiFetch } = await import('@wish-web/src/core/api/client.ts');
  const { approvePairing, beginPairing, pairing, PairingError } = await import('@wish-web/src/core/api/pairing.ts');
  setBaseUrl('https://wish.test/api');
  t.mock.method(globalThis, 'fetch', async () => Response.json({error: {
    code: 'client.api_contract_mismatch', details: {expected: 7}, message: 'Incompatible',
  }}, {status:409}));
  for (const call of [() => get('/status'), () => apiFetch('https://wish.test/api/events')]) {
    approvePairing(beginPairing());
    await assert.rejects(call, e => e instanceof PairingError && e.serverContract === 7);
    assert.equal(pairing.value.status, 'blocked');
  }
  approvePairing(beginPairing());
});
