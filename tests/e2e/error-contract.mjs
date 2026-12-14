// Uses only a disposable pinned Core binary and a local Vite fixture. No active Wish session or upstream requests.
// node tests/run.mjs script e2e/error-contract.mjs <binary> <sha256> <core-commit>
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import vue from '@vitejs/plugin-vue';
import { createFixtureServer } from '../frontend/browserFixture.mjs';
import contract from '../fixtures/error_contract/v1.json' with { type: 'json' };

const [binary, expectedSha, commit] = process.argv.slice(2);
if (!binary || !/^[a-f\d]{64}$/.test(expectedSha ?? '') || !/^[a-f\d]{40}$/.test(commit ?? ''))
  throw Error('Supply the offline Core binary, its SHA-256, and source commit');
const hash = createHash('sha256');
for await (const bytes of createReadStream(binary)) hash.update(bytes);
assert.equal(hash.digest('hex'), expectedSha);
const listener = createServer();
await new Promise((ok) => listener.listen(0, '127.0.0.1', ok));
const { port } = listener.address();
await new Promise((ok) => listener.close(ok));
const base = `http://127.0.0.1:${port}`;
const temp = await mkdtemp(join(tmpdir(), 'wish-web-contract-'));
let core, server, browser;
let coreLog = '';
const auth = { authorization: 'Bearer isolated-contract-fixture', 'content-type': 'application/json' };
async function api(method, path, body, status = 200) {
  const response = await fetch(base + path, {
    method,
    headers: auth,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(4000),
  });
  const text = await response.text();
  assert.equal(response.status, status, text);
  return text && JSON.parse(text);
}
const html = `<!doctype html><div id="app"></div><script type="module">
import { createApp, h, ref } from 'vue';
import { TooltipProvider } from 'reka-ui';
import SessionBrowser from '/src/features/sessions/SessionBrowser.vue';
import { i18n } from '/src/core/i18n/index.ts';
import { registerBrowserPlatform } from '/src/platform/browser/index.ts';
import { setAccessToken } from '/src/core/api/client.ts';
import { sessionDelete, sessionDeletePreview, sessionsBatchDelete, batchLibraryItems } from '/src/core/api/endpoints.ts';
import { describeError } from '/src/core/i18n/errorMessages.ts';
import { classifyDeleteFailure } from '/src/features/sessions/busyDeletion.ts';
registerBrowserPlatform({namespace:'contract-e2e',version:1});
setAccessToken('isolated-contract-fixture');
i18n.setLocale('en');
const id = new URL(location.href).searchParams.get('id');
const enabled = ref(false);
window.fixture = { enabled, sessionDelete, sessionDeletePreview, sessionsBatchDelete, batchLibraryItems, describeError, classifyDeleteFailure };
createApp({render:()=>h(TooltipProvider,{},()=>h(SessionBrowser,{session:id,mobile:false,open:true,enabled:enabled.value}))}).mount('#app');
</script>`;
try {
  await mkdir(join(temp, 'scratch'));
  const config = join(temp, 'config.json');
  await writeFile(
    config,
    JSON.stringify({
      listen: `127.0.0.1:${port}`,
      data_dir: join(temp, 'data'),
      bearer_token_env: 'WISH_CONTRACT_TEST_TOKEN',
      providers: {
        fixture: { protocol: 'openai_chat', base_url: 'http://127.0.0.1:1', path: '/unused', auth: 'none' },
      },
    }),
  );
  core = spawn(resolve(binary), ['--config', config], {
    cwd: temp,
    env: { ...process.env, TMPDIR: join(temp, 'scratch'), WISH_CONTRACT_TEST_TOKEN: 'isolated-contract-fixture' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  for (const stream of [core.stdout, core.stderr])
    stream.on('data', (chunk) => {
      coreLog += chunk;
    });
  for (let i = 0; i < 100; i++) {
    try {
      await api('GET', '/health');
      break;
    } catch (cause) {
      if (core.exitCode !== null || i === 99) throw Error(coreLog, { cause });
      await sleep(30);
    }
  }
  const newSession = async () =>
    (
      await api(
        'POST',
        '/api/sessions',
        {
          provider: 'fixture',
          config: { model: 'unused', stream: false, tools: [], run: { tools: 'Serial' } },
          cwd: temp,
        },
        201,
      )
    ).session.id;
  const id = await newSession();
  await api('PUT', `/api/sessions/${id}/tools`, { shell: true, browser: true });
  const path = `/api/sessions/${id}/browser`;
  const ticketPath = `${path}/connect?target=client`;
  server = await createFixtureServer({
    configFile: false,
    server: { host: '127.0.0.1', port: 0, proxy: { '/api': { target: base, ws: true } } },
    plugins: [
      vue(),
      {
        name: 'error-contract-fixture',
        configureServer(vite) {
          vite.middlewares.use('/__contract', async (_req, res) => {
            res.setHeader('content-type', 'text/html');
            res.end(await vite.transformIndexHtml('/__contract', html));
          });
        },
      },
    ],
  });
  await server.listen();
  const url = `http://127.0.0.1:${server.httpServer.address().port}`;
  const require = createRequire(import.meta.url);
  const { chromium } = require(process.env.WISH_PLAYWRIGHT || 'playwright');
  browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome-stable' });
  const contender = await browser.newPage(),
    winner = await browser.newPage();
  for (const page of [contender, winner]) page.setDefaultTimeout(7000);
  for (const page of [contender, winner]) {
    await page.goto(`${url}/__contract?id=${id}`);
    await page.waitForFunction(() => !!window.fixture);
  }
  // Hold the already-issued contender ticket in the real HTTP response until the
  // winner attaches. Neither the contender WebSocket nor the server error is mocked.
  let release, received;
  const granted = new Promise((ok) => {
    received = ok;
  });
  const hold = new Promise((ok) => {
    release = ok;
  });
  await contender.route('**/browser/connect?target=client', async (route) => {
    const response = await route.fetch();
    received(response.status());
    await hold;
    await route.fulfill({ response });
  });
  const frames = [],
    socketCodes = [];
  contender.on('websocket', (ws) => {
    socketCodes.push(ws.url());
    ws.on('framereceived', ({ payload }) => {
      if (String(payload).startsWith('{')) frames.push(JSON.parse(String(payload)));
    });
  });
  await contender.evaluate(() => {
    fixture.enabled.value = true;
  });
  assert.equal(await granted, 200, 'contender was granted a ticket while free');
  await winner.evaluate(() => {
    fixture.enabled.value = true;
  });
  await winner.getByRole('textbox', { name: 'Address' }).waitFor();
  release();
  await contender.getByRole('alert').filter({ hasText: 'Another device is connected to this session' }).waitFor();
  assert.equal(socketCodes.length, 1);
  assert.equal(frames.at(-1)?.error_code, contract.ws.browser_occupied.error_code);
  assert.equal(frames.at(-1)?.error_details, null);
  // A contender starting afterwards sees a real HTTP 409 before it creates any socket.
  const later = await browser.newPage();
  await later.goto(`${url}/__contract?id=${id}`);
  await later.waitForFunction(() => !!window.fixture);
  let laterSockets = 0;
  later.on('websocket', () => laterSockets++);
  const refusal = later.waitForResponse((r) => new URL(r.url()).pathname.endsWith('/browser/connect'));
  await later.evaluate(() => {
    fixture.enabled.value = true;
  });
  const response = await refusal;
  assert.equal(response.status(), 409);
  assert.equal((await response.json()).error.code, contract.http.browser_occupied.body.error.code);
  await later.getByRole('alert').filter({ hasText: 'Another device is connected to this session' }).waitFor();
  assert.equal(laterSockets, 0);
  // The still-attached browser is real busy work; test its HTTP and batch projection.
  const idle = await newSession();
  const observed = await winner.evaluate(
    async ({ id, idle }) => {
      let single;
      try {
        await fixture.sessionDelete(id);
      } catch (e) {
        single = { code: e.code, status: e.status, details: e.details, classified: fixture.classifyDeleteFailure(e) };
      }
      const batch = await fixture.sessionsBatchDelete([id, idle]);
      const library = await fixture.batchLibraryItems(id, ['f'.repeat(64)], 'delete');
      const preview = await fixture.sessionDeletePreview(id);
      return { single, batch, library, preview };
    },
    { id, idle },
  );
  assert.equal(observed.single.code, contract.http.running_work.body.error.code);
  assert.equal(observed.single.status, 409);
  assert.equal(observed.single.classified.kind, 'busy');
  assert.equal(observed.single.details.busy_omitted, 0);
  assert.ok(observed.single.details.busy.some((row) => row.kind === 'browser'));
  assert.deepEqual(observed.batch.succeeded, [idle]);
  assert.equal(observed.batch.failed[0].code, observed.single.code);
  assert.deepEqual(observed.batch.failed[0].details, observed.single.details);
  assert.equal(observed.library.failed[0].code, contract.batch.library.failed[0].code);
  assert.equal(observed.preview.root_id, id);
  assert.equal(observed.preview.busy_omitted, 0);
  assert.ok(observed.preview.busy.some((row) => row.kind === 'browser' && row.session_id === id));
  console.log(
    JSON.stringify(
      {
        core: commit,
        sha256: expectedSha,
        checks: [
          'Real browser WS race: ticket 200, upgrade, structured frame, localized refusal',
          'Real browser preflight: HTTP 409, localized refusal, no WS created',
          'Real single/batch busy refusal, library per-item code, structured delete preview',
        ],
      },
      null,
      2,
    ),
  );
} finally {
  await browser?.close();
  await server?.close();
  if (core && core.exitCode === null) {
    const ended = new Promise((ok) => core.once('exit', ok));
    core.kill('SIGTERM');
    const kill = setTimeout(() => core.kill('SIGKILL'), 5000);
    await ended;
    clearTimeout(kill);
  }
  await rm(temp, { recursive: true, force: true });
}
