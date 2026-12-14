import test from 'node:test';
import assert from 'node:assert/strict';
import { setBaseUrl } from '@wish-web/src/core/api/client.ts';
import { sessionUpdateModel } from '@wish-web/src/core/api/endpoints.ts';

// A session snapshot with `old-model` selected at effort `high`.
function snapshot(provider: string) {
  return {
    session: { id: 's1', name: '', provider, revision: 7, created_at: 0, updated_at: 0 },
    status: {
      config: { model: 'old-model', reasoning: { effort: 'high' } },
      metadata: {},
      phase: 'Idle',
      running: false,
      queue_count: 0,
    },
  };
}

// Routes one sessionUpdateModel call and captures the PATCHed config. The session belongs to
// provider `go`; `provider` is the provider description `GET /api/providers` returns.
async function patch(provider: object, body: Parameters<typeof sessionUpdateModel>[1]) {
  let captured: any;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    const path = new URL(url as string).pathname;
    let value;
    if (path === '/api/sessions/s1' && options!.method === 'PATCH') {
      captured = JSON.parse(options!.body as string);
      value = {
        ...snapshot('go'),
        status: { ...snapshot('go').status, config: captured.config },
        session: { ...snapshot('go').session, revision: 8 },
      };
    } else if (path === '/api/sessions/s1') {
      value = snapshot('go');
    } else if (path === '/api/providers') {
      value = { items: [provider] };
    } else if (path === '/api/providers/go/models') {
      value = { items: [{ id: 'catalog-model', name: 'Catalog Model' }], next_cursor: null };
    } else throw new Error(`Unexpected request: ${path}`);
    return new Response(JSON.stringify(value), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  try {
    return { captured: () => captured, result: await sessionUpdateModel('s1', body, 7) };
  } finally {
    globalThis.fetch = originalFetch;
  }
}

test('switching to a catalog model without levels defaults the effort to max', async () => {
  setBaseUrl('http://wish-test.invalid/api');
  const provider = { id: 'go', models: {}, reasoning_efforts: null, model_list: 'openai_models' };
  const { captured, result } = await patch(provider, { model: 'catalog-model' });
  assert.equal(captured().config.reasoning.effort, 'max');
  assert.equal(result.reasoning_effort, 'max');
});

test('switching without an explicit effort keeps null for a model with known levels', async () => {
  setBaseUrl('http://wish-test.invalid/api');
  const provider = {
    id: 'go',
    models: { 'known-model': {} },
    reasoning_efforts: { low: 'low', high: 'high', max: 'max' },
  };
  const { captured } = await patch(provider, { model: 'known-model' });
  assert.equal(captured().config.reasoning, null);
});

test('an explicit effort still wins over the fallback', async () => {
  setBaseUrl('http://wish-test.invalid/api');
  const provider = { id: 'go', models: {}, reasoning_efforts: null, model_list: 'openai_models' };
  const { captured } = await patch(provider, { model: 'catalog-model', reasoning_effort: 'low' });
  assert.equal(captured().config.reasoning.effort, 'low');
});

test('catalog reasoning choices replace unsupported saved levels', async () => {
  const { resolvedEffort } = await import('@wish-web/src/features/sessions/reasoningLabels.ts');
  const model = {
    reasoning_required: true,
    default_reasoning_effort: 'medium',
    reasoning_efforts: { low: 'low', medium: 'medium', high: 'high' },
  };
  assert.equal(resolvedEffort('low', model, {}), 'low');
  assert.equal(resolvedEffort('max', model, {}), 'medium');
  assert.equal(resolvedEffort(undefined, model, {}), 'medium');
});

test('Codex picker keeps catalog priority, model defaults and the advertised high efforts', async () => {
  const { readModels, STANDARD_EFFORTS } = await import('@wish-web/src/core/provider-catalog.ts');
  const { resolvedEffort } = await import('@wish-web/src/features/sessions/reasoningLabels.ts');
  const { commandEfforts, validateCommandEffort } = await import('@wish-web/src/features/sessions/sessionCommands.ts');
  const provider = {
    id: 'codex', enabled: true, preset: 'openai_codex', model_list: 'openai_codex_models',
    model_catalog_available: true, reasoning_efforts: {},
    models: { second: { display_name: 'Override' }, hidden: {}, custom: { custom_model_id: true } },
  };
  const levels = ['low', 'medium', 'high', 'xhigh', 'max', 'ultra'];
  const first = {
    id: 'first', default_reasoning_effort: 'low', reasoning_required: true,
    reasoning_efforts: Object.fromEntries(levels.map((level) => [level, level])),
  };
  const originalFetch = globalThis.fetch;
  setBaseUrl('http://wish-test.invalid/api');
  globalThis.fetch = async () => Response.json({ items: [first, { id: 'second' }], next_cursor: null });
  try {
    const models = await readModels(provider);
    assert.deepEqual(models.map((m) => m.id), ['first', 'second', 'custom']);
    assert.equal(models[1].display_name, 'Override');
    const choice = { model: models[0], provider };
    assert.deepEqual(commandEfforts(choice), levels);
    assert.deepEqual(STANDARD_EFFORTS.slice(-3), ['xhigh', 'max', 'ultra']);
    assert.equal(resolvedEffort(undefined, choice.model, {}), 'low');
    for (const effort of ['xhigh', 'max', 'ultra']) {
      assert.equal(validateCommandEffort(effort, choice), true);
      assert.equal(resolvedEffort(effort, choice.model, {}), effort);
    }
    assert.equal(validateCommandEffort('none', choice), false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
