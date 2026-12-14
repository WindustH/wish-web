import assert from 'node:assert/strict';
import { browserFixture } from './browserFixture.mjs';

// Edit the actual onboarding draft, but never submit the configuration or contact a provider.
const html = `<!doctype html><div id="app"></div><script type="module">
import {createApp,h} from 'vue';
import {useProviderSetup} from '/src/features/onboarding/useProviderSetup.ts';
import {registerBrowserPlatform} from '/src/platform/browser/index.ts';
registerBrowserPlatform({namespace:'setup-secret-check',version:1});
const config = {defaults:{},accounts:{},providers:{saved:{api_key:'<redacted>',credentials:{signing:'<redacted>'}}}};
window.fetch = async (url, opts) => {
  if(opts.method !== 'GET') throw Error('unexpected write');
  return Response.json(new URL(url, location.href).pathname === '/api/config' ? {revision:'1',config} : {presets:[]});
};
createApp({setup(){window.fixture=useProviderSetup();return ()=>h('main');}}).mount('#app');
</script>`;
await browserFixture(html, async ({js,until}) => {
  await until('!!window.fixture && !fixture.loading.value','read isolated redacted config');
  for (const [choice, saved] of [['existing:saved', true], ['custom', false]]) {
    await js(`fixture.choose(${JSON.stringify(choice)})`);
    for (const field of [undefined, 'signing']) {
      const key = JSON.stringify(field);
      await js(`fixture.setSecret('replacement',${key});fixture.setSecret('\u0024{ENV_NAME}',${key});fixture.setSecret('',${key});`);
      assert.equal(await js(`fixture.stored(${key})`),saved);
      assert.equal(await js(field ? `fixture.provider.value.credentials.signing ?? null` : `fixture.provider.value.api_key`), saved ? '<redacted>' : null);
      assert.equal(await js(`fixture.secretValue(${key})`),'');
    }
  }
});
