import test from 'node:test';
import assert from 'node:assert/strict';
import { createRenderer } from 'vue';
import { setBaseUrl } from '@wish-web/src/core/api/client.ts';
import { useSubscriptionLogin } from '@wish-web/src/features/providers/useSubscriptionLogin.ts';

test('an editor close joins the resume check, retries a disconnect, and completes once', async (t) => {
  const browser = Object.assign(new EventTarget(), { open: () => null });
  t.after(() => {
    Reflect.deleteProperty(globalThis, 'window');
    Reflect.deleteProperty(globalThis, 'document');
  });
  Object.assign(globalThis, { window: browser, document: Object.assign(new EventTarget(), { hidden: false }) });
  setBaseUrl('https://fixture.test/api');
  let checks = 0;
  let completions = 0;
  let rejectFirst!: (reason: unknown) => void;
  const first = new Promise<Response>((_, reject) => (rejectFirst = reject));
  t.mock.method(globalThis, 'fetch', async (_url: unknown, init: RequestInit) => {
    if (init.method === 'POST') return Response.json({ authorization_url: 'https://fixture.test/authorize' });
    checks++;
    return checks === 1 ? first : Response.json({ status: 'complete' });
  });

  const renderer = createRenderer({
    insert() {}, remove() {}, patchProp() {}, setText() {}, setElementText() {},
    createElement: () => ({}), createText: () => ({}), createComment: () => ({}),
    parentNode: () => null, nextSibling: () => null,
  });
  let login!: ReturnType<typeof useSubscriptionLogin>;
  const app = renderer.createApp({
    setup() {
      login = useSubscriptionLogin({ provider: 'account:demo', kind: 'chatgpt', save: async () => true }, () => completions++);
      return () => null;
    },
  });
  app.mount({});
  try {
    await login.start();
    browser.dispatchEvent(new Event('focus'));
    const closing = login.checkBeforeClose();
    browser.dispatchEvent(new Event('pageshow'));
    assert.equal(checks, 1);
    assert.equal(completions, 0);
    rejectFirst(new TypeError('SSH reconnecting'));
    assert.equal(await closing, true);
    assert.equal(checks, 2);
    assert.equal(completions, 1);
    assert.equal(login.completed.value, true);
    assert.equal(await login.checkBeforeClose(), true);
    assert.equal(checks, 2);
  } finally {
    app.unmount();
  }
});

test('a transient configuration failure after sign-in retries and replaces the empty account draft', async (t) => {
  const { effectScope } = await import('vue');
  const { useConfigDraft } = await import('@wish-web/src/features/settings/useConfigDraft.ts');
  setBaseUrl('https://fixture.test/api');
  const scope = effectScope();
  const settings = scope.run(useConfigDraft)!;
  let reads = 0;
  t.mock.method(globalThis, 'fetch', async (input: URL) => {
    if (new URL(input).pathname.endsWith('/config')) {
      if (++reads === 1) return Response.json({}, { status: 503 });
      return Response.json({ revision: 'after-login', config: { providers: {}, accounts: {
        subscription: { preset: 'openai_codex', api_key: '<redacted>', credentials: { account_id: '<redacted>' } },
      } } });
    }
    return Response.json({ presets: [], variables: [] });
  });
  try {
    assert.equal(await settings.load({ retryTransient: true }), true);
    assert.equal(reads, 2);
    assert.equal(settings.draft.value.accounts.subscription.api_key, '<redacted>');
    assert.equal(settings.revision.value, 'after-login');
  } finally {
    scope.stop();
  }
});
