import assert from 'node:assert/strict';
import { browserFixture } from './browserFixture.mjs';

const blobId = 'b'.repeat(64);
const htmlSource =
  '<!doctype html><html><body><h1>Hosted</h1><script type="module" src="./app.js"></script></body></html>\n';

const fetchMock = `
const blobId = ${JSON.stringify(blobId)};
const rawHtml = ${JSON.stringify(htmlSource).replace(/<\//g, '<\\/')};
const rawBytes = new TextEncoder().encode(rawHtml);
let grantSeq = 0;
window.calls = { open: [], close: [], content: 0, meta: 0 };
window.version = 'v1';
const realFetch = globalThis.fetch.bind(globalThis);
globalThis.fetch = async (input, init) => {
  const url = input instanceof Request ? input.url : String(input);
  const method = (init?.method || 'GET').toUpperCase();
  const parsed = new URL(url, location.href);
  const blobBase = '/api/sessions/s1/blobs/' + blobId;
  if (parsed.pathname === blobBase + '/meta') {
    window.calls.meta++;
    return new Response(JSON.stringify({
      id: blobId,
      mime_type: 'text/html',
      byte_count: rawBytes.byteLength,
      version: window.version,
      linked: true,
      name: 'demo.html',
    }), { status: 200, headers: { 'content-type': 'application/json' } });
  }
  if (parsed.pathname === blobBase + '/website' && method === 'POST') {
    grantSeq++;
    const label = 'ws-' + String(grantSeq).padStart(32, '0');
    const secret = 'a'.repeat(32);
    window.clientScript = JSON.parse(init.body).client_script;
    window.calls.open.push({ label, secret });
    return new Response(JSON.stringify({ label, secret, kind: 'static_dir' }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  }
  if (parsed.pathname.startsWith(blobBase + '/website/') && method === 'DELETE') {
    window.calls.close.push(parsed.pathname.slice((blobBase + '/website/').length));
    return new Response(null, { status: 204 });
  }
  if (parsed.pathname === blobBase) {
    window.calls.content++;
    const range = new Headers(init?.headers).get('range');
    if (range) {
      const m = range.match(/bytes=(\\d+)-(\\d+)/);
      const start = Number(m[1]);
      const end = Math.min(rawBytes.byteLength - 1, Number(m[2]));
      const slice = rawBytes.slice(start, end + 1);
      return new Response(slice, {
        status: 206,
        headers: {
          'content-type': 'text/html',
          'content-range': 'bytes ' + start + '-' + end + '/' + rawBytes.byteLength,
          etag: window.version,
        },
      });
    }
    return new Response(rawBytes, { status: 200, headers: { 'content-type': 'text/html' } });
  }
  return realFetch(input, init);
};
`;

const html = `<!doctype html><html data-theme="dark"><head><title>HostedHtmlPreview</title><meta name="viewport" content="width=device-width,initial-scale=1"><script>${fetchMock}</script></head><body><div id="app"></div><script type="module">
import { createApp, h, ref, provide } from 'vue';
import { TooltipProvider } from 'reka-ui';
import { createRouter, createMemoryHistory } from 'vue-router';
import SessionBlobPreview from '/src/features/sessions/SessionBlobPreview.vue';
import { registerBrowserPlatform } from '/src/platform/browser/index.ts';
import { setBaseUrl } from '/src/core/api/client.ts';
import { pageActivityKey } from '/src/ui/composables/usePageActivity.ts';
import { replyContextKey } from '/src/domain/references/context.ts';
import '/src/styles/tokens.css';
import '/src/styles/base.css';
import '/src/styles/components.css';
import '/src/styles/codeHighlight.css';

registerBrowserPlatform({ namespace: 'hosted-html-preview-test', version: 1 });
Object.defineProperty(navigator, 'clipboard', {
  configurable: true,
  value: { writeText: async (text) => { window.copied = text; } },
});

const active = ref(true);
const shown = ref(true);
const previewRef = ref();
const blob = ref({
  id: ${JSON.stringify(blobId)},
  mime_type: 'text/html',
  byte_count: ${Buffer.byteLength(htmlSource)},
  linked: true,
  name: 'demo.html',
});
const Host = {
  setup() {
    provide(pageActivityKey, active);
    provide(replyContextKey, { session: ref('s1'), revision: ref(0), add: async () => {} });
    return () => h('main', { style: 'height:640px;width:640px;display:flex;flex-direction:column;' }, [
      shown.value ? h(SessionBlobPreview, { ref: previewRef, session: 's1', blob: blob.value, name: 'demo.html' }) : null,
    ]);
  },
};
const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/:pathMatch(.*)*', component: { render: () => null } }] });
createApp({ render: () => h(TooltipProvider, {}, () => h(Host)) }).use(router).mount('#app');
window.fixture = { previewRef, shown, setBaseUrl };
</script></body></html>`;

await browserFixture(html, async ({ js, until }) => {
  await until('!!document.querySelector(".website-stage iframe")', 'hosted HTML iframe mounts on localhost');
  assert.ok(await js(`window.clientScript?.includes("wish-pick-start") && new TextEncoder().encode(window.clientScript).length <= 32768`));
  const firstSrc = await js('document.querySelector(".website-stage iframe").getAttribute("src")');
  assert.match(firstSrc, /^http:\/\/ws-0{31}1\.localhost:\d+\/\.wish-open\/a{32}\?secure=0$/);
  assert.equal(
    await js('document.querySelector(".website-stage iframe").getAttribute("sandbox")'),
    'allow-same-origin allow-scripts allow-forms allow-pointer-lock',
  );
  assert.equal(
    await js('document.querySelector(".website-stage iframe").getAttribute("referrerpolicy")'),
    'no-referrer',
  );
  assert.equal(
    await js('!!document.querySelector("iframe.source-html")'),
    false,
    'srcdoc iframe is not used when hosted preview is available',
  );
  assert.equal(await js('window.calls.content'), 0, 'HTML source bytes are not fetched while in hosted preview mode');

  // Copying full source from hosted preview fetches on demand
  assert.equal(await js('fixture.previewRef.value.copy()'), true);
  assert.equal(await js('window.copied'), htmlSource);
  assert.equal(await js('window.calls.content'), 1, 'copyAll lazily reads source bytes once');

  // Switching to Source revokes preview grant and renders highlighted HTML source
  await js('document.querySelector(".source-toolbar input[value=source]").click()');
  await until('document.querySelector(".source-code code")?.textContent.includes("<h1>Hosted</h1>")', 'HTML source renders lazily');
  assert.deepEqual(
    await js('window.calls.close'),
    ['ws-' + '1'.padStart(32, '0')],
    'switching to source revokes the hosted grant',
  );
  assert.equal(await js('!!document.querySelector(".website-stage iframe")'), false);

  // Switching back to Preview opens a fresh grant; refresh reloads with a new grant
  await js('document.querySelector(".source-toolbar input[value=preview]").click()');
  await until(
    'document.querySelector(".website-stage iframe")?.getAttribute("src")?.includes("ws-" + "2".padStart(32, "0"))',
    'returning to preview issues a fresh grant',
  );
  await js('window.version = "v2"; fixture.previewRef.value.refresh()');
  await until(
    'document.querySelector(".website-stage iframe")?.getAttribute("src")?.includes("ws-" + "3".padStart(32, "0"))',
    'refresh revokes old grant and reloads preview',
  );
  assert.equal(await js('window.calls.close.includes("ws-" + "2".padStart(32, "0"))'), true);

  // Bare LAN IP origin falls back cleanly to srcdoc preview
  await js('fixture.shown.value = false');
  await until('!document.querySelector(".website-stage")', 'preview unmounted');
  await js('fixture.setBaseUrl("http://192.168.1.25:8790/api"); fixture.shown.value = true');
  await until('!!document.querySelector("iframe.source-html")', 'bare IP falls back to srcdoc iframe');
  assert.equal(
    await js('document.querySelector("iframe.source-html").getAttribute("sandbox")'),
    'allow-scripts allow-pointer-lock',
  );
  assert.equal(await js('!!document.querySelector(".website-stage iframe")'), false);
  assert.equal(await js('window.calls.open.length'), 3, 'no hosted grant requested on bare IP origin');
  console.log('Hosted HTML preview: mini-server default, lazy source load, grant cleanup, refresh and bare-IP srcdoc fallback passed');
});
