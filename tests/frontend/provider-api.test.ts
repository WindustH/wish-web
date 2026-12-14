import test from 'node:test';
import assert from 'node:assert/strict';
import { setBaseUrl } from '@wish-web/src/core/api/client.ts';
import * as resources from '@wish-web/src/core/api/providers.ts';
import * as facade from '@wish-web/src/core/api/endpoints.ts';
import type { ProviderConfig } from '@wish-web/src/core/provider-presets.ts';

test('provider resource split preserves the facade, routes, options and response projections', async (t) => {
  for (const name of Object.keys(resources) as (keyof typeof resources)[]) assert.equal(facade[name], resources[name]);
  setBaseUrl('http://127.0.0.1:12345/api');
  const calls: unknown[] = [];
  const provider = 'a/b ?';
  const saved = { id: provider, model_list: '/v1/models' };
  const draft = { enabled: true } as ProviderConfig;
  const accounts = { a: { enabled: true } };
  const page = { items: [{ id: 'one', name: 'Model One' }] };
  const device = { verification_uri: 'https://fixture.invalid/', user_code: 'fixture-only' };
  t.mock.method(globalThis, 'fetch', async (url: URL, options: RequestInit) => {
    calls.push([options.method, url.pathname + url.search, options.body ? JSON.parse(String(options.body)) : null]);
    if (url.pathname.endsWith('/providers')) return Response.json({ items: [saved] });
    if (url.pathname.endsWith('/models')) return Response.json(page);
    if (url.pathname.endsWith('/account')) return Response.json({ plan: 'fake' });
    if (url.pathname.endsWith('/copilot-login') && options.method === 'POST') return Response.json(device);
    if (url.pathname.endsWith('/google-login') && options.method === 'POST')
      return Response.json({ authorization_url: 'https://fixture.invalid/auth' });
    return Response.json({ status: 'pending' });
  });
  assert.equal((await resources.providerConfigs()).providers[0]?.id, provider);
  assert.deepEqual((await resources.providerModels(provider, { query: { cursor: 'next token' } })).models, [
    { id: 'one', name: 'Model One', display_name: 'Model One', allowed_for_provider: true },
  ]);
  assert.deepEqual((await resources.providerDraftModels(provider, draft, 'cursor', {}, accounts)).items, page.items);
  assert.deepEqual(await resources.providerAccount(provider), { plan: 'fake' });
  assert.deepEqual(await resources.browserLoginStart(provider, 'google'), {
    authorization_url: 'https://fixture.invalid/auth',
  });
  await resources.browserLoginStatus(provider, 'google');
  await resources.browserLoginComplete(provider, 'google', 'http://127.0.0.1/callback');
  assert.deepEqual(await resources.copilotLoginStart(provider), device);
  await resources.copilotLoginStatus(provider);
  const path = '/api/providers/a%2Fb%20%3F';
  assert.deepEqual(calls, [
    ['GET', '/api/providers', null],
    ['GET', `${path}/models?cursor=next+token`, null],
    ['POST', '/api/provider-draft/models', { id: provider, provider: draft, cursor: 'cursor', accounts }],
    ['GET', `${path}/account`, null],
    ['POST', `${path}/google-login`, {}],
    ['GET', `${path}/google-login`, null],
    ['POST', `${path}/google-login/complete`, { callback_url: 'http://127.0.0.1/callback' }],
    ['POST', `${path}/copilot-login`, {}],
    ['GET', `${path}/copilot-login`, null],
  ]);
});
