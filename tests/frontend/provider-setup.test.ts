import assert from 'node:assert/strict';
import { test } from 'node:test';
import { effectScope } from 'vue';
import { setBaseUrl } from '@wish-web/src/core/api/client.ts';
import { createCustomProvider } from '@wish-web/src/core/provider-presets.ts';
import { useProviderSetup } from '@wish-web/src/features/onboarding/useProviderSetup.ts';

test('onboarding saves a custom local provider without authentication or an account', async (t) => {
  const scope = effectScope();
  t.after(() => scope.stop());
  setBaseUrl('http://127.0.0.1:12345/api');
  const snapshot = {
    revision: 'original',
    config: { defaults: {}, providers: {}, accounts: {} },
  };
  const local = {
    ...createCustomProvider(),
    base_url: 'http://127.0.0.1:11434/v1',
    auth: 'none',
    proxy_enabled: false,
  };
  const draftCalls: unknown[] = [];
  const saves: unknown[] = [];
  t.mock.method(globalThis, 'fetch', async (url: URL, options: RequestInit) => {
    if (url.pathname === '/api/config') {
      if (options.method === 'GET') return Response.json(snapshot);
      const body = JSON.parse(String(options.body));
      saves.push(body);
      return Response.json({ ...body, revision: 'saved' });
    }
    if (url.pathname === '/api/provider-draft/models') {
      draftCalls.push(JSON.parse(String(options.body)));
      return Response.json({
        items: [{ id: 'local-model', name: 'Local model' }],
      });
    }
    return Response.json({ presets: [] });
  });
  const setup = scope.run(() => useProviderSetup())!;
  await setup.load();
  assert.equal(setup.error.value, '');
  setup.choose('custom');
  setup.provider.value.base_url = local.base_url;
  assert.notEqual(setup.authMissing.value, ''); // Bearer still requires a key.
  setup.provider.value.auth = 'none';
  setup.provider.value.proxy_enabled = false;
  assert.equal(setup.authMissing.value, '');
  await setup.verify();
  assert.deepEqual(draftCalls, [{ id: 'custom', provider: local }]);
  assert.equal(setup.step.value, 'model');
  assert.equal(setup.models.value[0]?.id, 'local-model');
  setup.model.value = 'local-model';
  assert.equal(await setup.save(), true);
  assert.deepEqual(saves, [
    {
      revision: 'original',
      config: {
        accounts: {},
        defaults: {
          provider: 'custom',
          model: 'local-model',
          reasoning: { effort: null },
        },
        providers: { custom: { ...local, models: { 'local-model': {} } } },
      },
    },
  ]);
});

test('onboarding reuses a configured provider with a retired preset and ordered accounts', async (t) => {
  const scope = effectScope();
  t.after(() => scope.stop());
  setBaseUrl('http://127.0.0.1:12345/api');
  const legacy = {
    ...createCustomProvider(),
    base_url: 'https://gateway.invalid/v1',
    preset: 'opencode_zen',
    credential_ids: ['first', 'backup'],
    headers: { 'x-routed': '<redacted>' },
  };
  const accounts = {
    first: { preset: legacy.preset, api_key: '<redacted>' },
    backup: { preset: legacy.preset, api_key_env: 'KEY' },
  };
  const snapshot = {
    revision: 'original',
    config: { defaults: {}, providers: { team: legacy }, accounts },
  };
  const saves: unknown[] = [];
  t.mock.method(globalThis, 'fetch', async (url: URL, options: RequestInit) => {
    if (url.pathname === '/api/config') {
      if (options.method === 'GET') return Response.json(snapshot);
      const body = JSON.parse(String(options.body));
      saves.push(body);
      return Response.json({ ...body, revision: 'saved' });
    }
    return Response.json({ presets: [] });
  });
  const setup = scope.run(() => useProviderSetup())!;
  await setup.load();
  assert.equal(setup.error.value, '');
  setup.choose('existing:team');
  assert.equal(setup.preset.value, undefined);
  assert.equal(setup.usesSavedAccount.value, true);
  assert.equal(setup.authMissing.value, '');
  setup.skipVerify();
  setup.model.value = 'configured-model';
  assert.equal(await setup.save(), true);
  assert.deepEqual(saves, [
    {
      revision: 'original',
      config: {
        accounts,
        defaults: {
          provider: 'team',
          model: 'configured-model',
          reasoning: { effort: null },
        },
        providers: { team: { ...legacy, models: { 'configured-model': {} } } },
      },
    },
  ]);
});
