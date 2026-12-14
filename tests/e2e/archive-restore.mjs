// Real Chromium, App.vue and a disposable Core with a loopback model provider.
// --capacity requires a restore-test-faults Core and also injects one browser transport disconnect.
// node tests/run.mjs script e2e/archive-restore.mjs <core-binary> <sha256> <core-commit> [--capacity]
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createReadStream } from 'node:fs';
import { access, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { networkInterfaces, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import vue from '@vitejs/plugin-vue';
import { writeScreenshot } from '../artifacts.mjs';
import { browserSession, createFixtureServer } from '../frontend/browserFixture.mjs';

const [binary, sha256, core, mode] = process.argv.slice(2);
assert.ok(mode === undefined || mode === '--capacity');
const capacity = mode === '--capacity';
assert.match(sha256 ?? '', /^[a-f\d]{64}$/);
assert.match(core ?? '', /^[a-f\d]{40}$/);
assert.deepEqual(
  Object.keys(networkInterfaces()),
  ['lo'],
  'run in an isolated loopback-only network namespace',
);
const hash = createHash('sha256');
for await (const data of createReadStream(binary)) hash.update(data);
assert.equal(hash.digest('hex'), sha256);
const temp = await mkdtemp(join(tmpdir(), 'wish-real-restore-'));
const dataDir = join(temp, 'data');
const gate = join(temp, 'capacity-release');
const token = 'disposable-restore-fixture';
const requests = [];
const provider = createServer(async (request, response) => {
  let body = '';
  for await (const chunk of request) body += chunk;
  requests.push({ path: request.url, body });
  if (request.url !== '/chat/completions') return response.writeHead(404).end();
  const text = JSON.stringify({
    id: 'fixture-response',
    object: 'chat.completion',
    created: 0,
    model: 'test',
    choices: [
      {
        index: 0,
        finish_reason: 'stop',
        message: { role: 'assistant', content: 'New reply after restore' },
      },
    ],
    usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
  });
  response.writeHead(200, { 'content-type': 'application/json' }).end(text);
});
async function listen(server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return server.address().port;
}
let processHandle,
  base,
  log = '';
const config = join(temp, 'config.json');
async function start() {
  processHandle = spawn(resolve(binary), ['--config', config], {
    cwd: temp,
    env: {
      ...process.env,
      WISH_RESTORE_TEST_TOKEN: token,
      WISH_RESTORE_TEST_FAULT: capacity ? 'hold_plan' : '',
      WISH_RESTORE_TEST_GATE: gate,
      HOME: temp,
      TMPDIR: join(temp, 'scratch'),
      XDG_CONFIG_HOME: join(temp, 'config'),
      XDG_DATA_HOME: join(temp, 'xdg-data'),
      XDG_STATE_HOME: join(temp, 'state'),
      XDG_CACHE_HOME: join(temp, 'cache'),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  for (const stream of [processHandle.stdout, processHandle.stderr])
    stream.on('data', (chunk) => (log += chunk));
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(`${base}/health`, { signal: AbortSignal.timeout(500) })).ok) return;
    } catch {}
    if (processHandle.exitCode !== null) break;
    await sleep(50);
  }
  assert.fail('disposable Core did not start');
}
async function stop() {
  if (!processHandle || processHandle.exitCode !== null || processHandle.signalCode !== null) return;
  const ended = once(processHandle, 'exit');
  processHandle.kill('SIGTERM');
  const timer = setTimeout(() => processHandle.kill('SIGKILL'), 5000);
  try {
    assert.deepEqual(await ended, [0, null]);
  } finally {
    clearTimeout(timer);
  }
}
async function api(method, path, body, status = 200) {
  const raw = Buffer.isBuffer(body);
  const response = await fetch(`${base}/api${path}`, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': raw ? 'application/octet-stream' : 'application/json',
    },
    body: raw ? body : body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(10000),
  });
  const data = Buffer.from(await response.arrayBuffer());
  assert.ok(
    [status].flat().includes(response.status),
    `${method} ${path}: ${response.status} ${data.toString().slice(0, 512)}`,
  );
  return response.headers.get('content-type')?.includes('application/json') ? JSON.parse(data) : data;
}
const folder = (name, parent) => api('POST', '/folders', { name, parent }, 201);
const archive = (id) => api('POST', `/sessions/${id}/archive`);
const entryText = (id) => api('GET', `/sessions/${id}/entries`).then(JSON.stringify);
const archivePath = (id) => `/archives/${id}`;
async function waitForFile(path) {
  for (let i = 0; i < 250; i++) {
    try {
      await access(path);
      return;
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    await sleep(20);
  }
  assert.fail(`Core did not reach barrier ${path}`);
}
async function untilSettled(id) {
  for (let i = 0; i < 150; i++) {
    const result = await api('GET', `/archive-restores/${id}`, undefined, [200, 404]);
    if (result.state === 'restored') return;
    assert.notEqual(result.state, 'failed', JSON.stringify(result.error));
    await sleep(20);
  }
  assert.fail(`request did not settle: ${id}`);
}
const expectedChecks = [];
try {
  await mkdir(join(temp, 'scratch'));
  if (capacity) await writeFile(gate, '');
  const upstream = await listen(provider);
  const reservation = createServer();
  const port = await listen(reservation);
  await new Promise((ok) => reservation.close(ok));
  base = `http://127.0.0.1:${port}`;
  await writeFile(
    config,
    JSON.stringify({
      listen: `127.0.0.1:${port}`,
      data_dir: dataDir,
      bearer_token_env: 'WISH_RESTORE_TEST_TOKEN',
      defaults: { provider: 'fixture', model: 'test' },
      proxy: { mode: 'direct' },
      providers: {
        fixture: {
          protocol: 'openai_chat',
          auth: 'none',
          base_url: `http://127.0.0.1:${upstream}`,
          path: '/chat/completions',
        },
      },
    }),
  );
  await start();
  const create = async (name, text) =>
    (
      await api(
        'POST',
        '/sessions',
        {
          name,
          provider: 'fixture',
          cwd: temp,
          tools: { shell: false },
          config: {
            model: 'test',
            stream: false,
            tools: [],
            run: { tools: 'Serial' },
          },
          ...(text
            ? {
                initial_messages: [{ User: { content: [{ Text: { text } }] } }],
              }
            : {}),
        },
        201,
      )
    ).session.id;
  const solo = await create('Restore solo', 'Original solo history');
  const attachment = Buffer.from('original owned attachment\n');
  const blob = await api('POST', `/sessions/${solo}/blobs`, attachment);
  await api(
    'POST',
    `/sessions/${solo}/messages`,
    {
      User: {
        content: [{ Text: { text: 'Old pending input must stay inert' } }],
      },
    },
    201,
  );
  const soloPackage = await archive(solo);
  const group = await create('Restore group', 'Original parent history');
  const child = await create('Group child', 'Original child history');
  await api('POST', `/sessions/${child}/parent`, { parent: group });
  const groupPackage = await archive(group);
  const folderFixture = async (name, parentName, missingParent) => {
    const outside = await folder(parentName, null);
    const root = await folder(name, outside.id);
    const sub = await folder('Inside restored folder', root.id);
    const member = await create('Inside subtree', 'Original folder history');
    await api('POST', '/conversations/move', { ids: [member], folder: sub.id }, 204);
    const { archive } = await api('POST', `/folders/${root.id}/archive`);
    if (missingParent) await api('DELETE', `/folders/${outside.id}`);
    return { root, sub, member, archive, parent: missingParent ? null : outside.id };
  };
  const desktop = await folderFixture('Restore folder', 'Removed external parent', true);
  const mobile = await folderFixture('Restore mobile folder', 'Existing external parent', false);
  const conflictRoot = await create('Blocked restore');
  const conflictChild = await create('Conflict member');
  await api('POST', `/sessions/${conflictChild}/parent`, {
    parent: conflictRoot,
  });
  const conflictPackage = await archive(conflictRoot);
  // Create a residual destination only in our disposable data directory. A group must not
  // restore its other members or overwrite the existing owner's filesystem data.
  const residual = join(dataDir, 'blobs', conflictChild);
  await mkdir(residual, { recursive: true });
  await writeFile(join(residual, 'owned-by-another'), 'preserve');
  const conflictZip = await api('GET', archivePath(conflictPackage.archive_id) + '/download');
  assert.equal(requests.length, 0, 'fixture preparation did not invoke the provider');

  let matrix, disconnectResponse;
  if (capacity) {
    const prepare = async (name) => {
      const target = await create(name);
      const { archive_id: id } = await archive(target);
      return { id, target, path: archivePath(id) };
    };
    const lost = await prepare('Capacity disconnect');
    const blocker = await prepare('Capacity blocker');
    const busy = await prepare('Capacity retry');
    blocker.token = (await api('GET', blocker.path + '/restore-preview')).preview_token;
    busy.zip = await api('GET', busy.path + '/download');
    matrix = { lost, blocker, busy };
  }

  const html = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><div id="app"></div><script type="module">
    import { createApp } from 'vue';
    import App from '/src/App.vue';
    import { router } from '/src/router.ts';
    import { registerBrowserPlatform } from '/src/platform/browser/index.ts';
    import { setAccessToken } from '/src/core/api/client.ts';
    import { sessions } from '/src/core/state/sessionsSlice.ts';
    import { prefs } from '/src/core/state/prefsSlice.ts';
    import { sync } from '/src/core/state/syncSlice.ts';
    import { i18n } from '/src/core/i18n/index.ts';
    import '/src/styles/tokens.css'; import '/src/styles/base.css'; import '/src/styles/components.css';
    import '/src/styles/layout.css'; import '/src/styles/features.css';
    registerBrowserPlatform({ namespace:'archive-restore-real',version:1 });
    setAccessToken(${JSON.stringify(token)});
    i18n.setLocale('zh'); sessions.hydrate(); prefs.load();
    await router.push('/data');
    createApp(App).use(router).mount('#app');
    sync.start(); window.fixture={router,folder:()=>sessions.folder.value,collapsed:()=>prefs.sessionListCollapsed.value};
  </script>`;
  const calls = [];
  const restorePosts = (path) =>
    calls.filter(
      (call) =>
        call.method === 'POST' &&
        (path ? call.url === '/api' + path + '/restore' : call.url.endsWith('/restore')),
    );
  const server = await createFixtureServer({
    configFile: false,
    root: process.cwd(),
    server: { host: '127.0.0.1', port: 0, proxy: { '/api': { target: base } } },
    plugins: [
      vue(),
      {
        name: 'archive-restore-loopback',
        resolveId(id) {
          if (id === 'virtual:pwa-register') return '\0restore-no-service-worker';
        },
        load(id) {
          if (id === '\0restore-no-service-worker') return 'export const registerSW=()=>async()=>{}';
        },
        configureServer(vite) {
          vite.middlewares.use((req, res, next) => {
            if (req.url.startsWith('/api/')) {
              const call = { method: req.method, url: req.url, body: '' };
              calls.push(call);
              if (req.method === 'POST' && req.url.endsWith('/restore')) {
                req.on('data', (chunk) => (call.body += chunk));
                if (matrix && req.url === `/api${matrix.lost.path}/restore`) disconnectResponse = res;
              }
            }
            if (req.url !== '/__restore') return next();
            res.setHeader('content-type', 'text/html');
            void vite.transformIndexHtml('/__restore', html).then((result) => res.end(result));
          });
        },
      },
    ],
  });
  await browserSession(server, async ({ js, send, port, until, click: browserClick }) => {
    await send('Emulation.setDeviceMetricsOverride', {
      width: 1100,
      height: 800,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await send('Page.navigate', { url: `http://127.0.0.1:${port}/__restore` });
    const el = (selector) => `document.querySelector(${JSON.stringify(selector)})`;
    const click = (selector) => js(`${el(selector)}.click()`);
    const pointer = async (selector) => {
      await until(
        `(() => {
        const node=${el(selector)};
        if(!node) return false;
        const rect=node.getBoundingClientRect();
        return node.contains(document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2));
      })()`,
        `pointer can reach ${selector}`,
      );
      await browserClick(selector);
    };
    const archiveTab = '.storage-parts > li:last-child > button';
    const open = (name) => `.archives button[aria-label="还原归档 ${name}"]`;
    const dialog = '.archive-restore-dialog';
    const submit = dialog + ' .modal-actions .primary';
    const currentRoute = () => js('fixture.router.currentRoute.value.name');
    const returnToStorage = async () => {
      await js('fixture.router.push("/data")');
      await until(`!!${el(archiveTab)}`, 'Storage rendered');
      await js(
        `{const button=${el(archiveTab)};if(button.getAttribute('aria-pressed')!=='true')button.click()}`,
      );
    };
    const preview = async (name) => {
      await until(`!!${el(open(name))}`, `restore eligibility of ${name}`);
      await click(open(name));
      await until(`!!${el(dialog)}`, `preview visible for ${name}`);
    };
    const finish = async (name) => {
      await click(submit);
      await until(
        `!${el(dialog)} && ${el('.restore-status')}?.textContent.includes(${JSON.stringify(name)})`,
        `confirmed result: ${name}`,
      );
      assert.equal(await currentRoute(), 'data');
      assert.equal(await js(`!!${el(open(name))}`), false);
    };
    await until('!!window.fixture', 'fixture mounted');
    await returnToStorage();
    await preview('Blocked restore');
    await until(`${el(dialog)}.textContent.includes('还原目标已被占用')`, 'real ownership conflict refusal');
    assert.equal(await js(`!!${el(submit)}`), false);
    await writeScreenshot(send, 'real-conflict-refused.png');
    await click(dialog + ' .modal-actions .ghost');
    await until(`!${el(dialog)}`, 'conflict dismissed');
    assert.deepEqual(await api('GET', archivePath(conflictPackage.archive_id) + '/download'), conflictZip);
    for (const id of [conflictRoot, conflictChild]) await api('GET', `/sessions/${id}`, undefined, 404);
    assert.equal(await readFile(join(residual, 'owned-by-another'), 'utf8'), 'preserve');
    expectedChecks.push(
      'real grouped destination conflict leaves ZIP byte-identical, member destinations unpublished and residual bytes untouched',
    );

    await preview('Restore solo');
    await until(`${el(submit)} && !${el(submit)}.disabled`, 'real solo preview complete');
    await finish('Restore solo');
    await click('.restore-status button');
    await until(
      `fixture.router.currentRoute.value.params.id===${JSON.stringify(solo)}`,
      'View locates original solo ID',
    );
    assert.match(await entryText(solo), /Original solo history/);
    assert.deepEqual(await api('GET', `/sessions/${solo}/blobs/${blob.id}`), attachment);
    assert.equal((await api('GET', `/sessions/${solo}`)).status.queue_count, 0);
    assert.equal(requests.length, 0);
    await api('GET', archivePath(soloPackage.archive_id), undefined, 404);
    await api('GET', archivePath(soloPackage.archive_id) + '/download', undefined, 404);
    await until(
      `document.body.textContent.includes('Original solo history') && !!${el('.composer-input')}`,
      'old history visible in ChatPane',
    );
    await js(`${el('.composer-input')}.focus()`);
    await send('Input.insertText', { text: 'New deliberate input after restore' });
    await until(`!!${el('.composer-editor .send-btn:not([disabled])')}`, 'composer allows a new message');
    await pointer('.composer-editor .send-btn:not([disabled])');
    await until(
      `!${el('.composer-input')}.textContent.includes('New deliberate input')`,
      'composer clears the sent draft',
    );
    for (let i = 0; i < 100; i++) {
      if ((await entryText(solo)).includes('New reply after restore')) break;
      await sleep(50);
    }
    assert.ok((await entryText(solo)).includes('New reply after restore'), 'new reply stored by Core');
    await until(
      `document.body.textContent.includes('New reply after restore')`,
      'new reply visible in ChatPane',
    );
    assert.equal(requests.length, 1, 'only the explicit post-restore input invokes the provider');
    assert.match(requests[0].body, /New deliberate input/);
    assert.doesNotMatch(requests[0].body, /Old pending input must stay inert/);
    expectedChecks.push(
      'solo history and attachment bytes, ZIP consumed, View original ID; one new Web input reaches loopback provider without old pending input',
    );

    await returnToStorage();
    await preview('Restore group');
    await until(`${el(submit)} && !${el(submit)}.disabled`, 'group preview complete');
    await finish('Restore group');
    assert.equal((await api('GET', `/sessions/${child}`)).session.parent_id, group);
    assert.match(await entryText(child), /Original child history/);
    await api('GET', archivePath(groupPackage.archive_id), undefined, 404);
    expectedChecks.push('group original IDs, parent-child relationship and child history');

    await js('fixture.router.push("/sessions")');
    await pointer('.session-list-toggle[aria-expanded="true"]');
    await until('fixture.collapsed()', 'desktop starts with session list collapsed');
    await returnToStorage();
    await preview('Restore folder');
    const checkbox = dialog + ' input[type=checkbox]';
    await until(`!!${el(checkbox)}`, 'real parent folder is missing');
    assert.equal(await js(`${el(submit)}.disabled`), true);
    await writeScreenshot(send, 'real-top-level-confirmation.png');
    await click(dialog + ' .modal-actions .ghost');
    await until(`!${el(dialog)}`, 'top-level offer declined before POST');
    assert.ok((await api('GET', archivePath(desktop.archive.archive_id) + '/download')).length > 0);
    await preview('Restore folder');
    await until(`!!${el(checkbox)}`, 'top-level offer reloaded');
    await click(checkbox);
    await finish('Restore folder');
    const visible = (selector, text) => `(() => {
      const node=${el(selector)};
      return !!node?.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) &&
        node.getBoundingClientRect().width>0 && node.textContent.includes(${JSON.stringify(text)});
    })()`;
    const viewFolder = async ({ root, sub, member }, route, viewport) => {
      const folderRow = `#session-list [data-folder-id="${sub.id}"] .sl-row`;
      const sessionRow = `#session-list [data-session-id="${member}"]`;
      const currentFolder = (id) => `#session-list [aria-current="location"][data-drop-place="${id}"]`;
      await pointer('.restore-status button');
      await until(
        `fixture.router.currentRoute.value.name===${JSON.stringify(route)} && fixture.folder()===${JSON.stringify(root.id)}
          && ${visible(currentFolder(root.id), root.name)} && ${visible(folderRow, sub.name)}`,
        `${viewport}: View opens the folder with its visible child folder`,
      );
      await pointer(folderRow);
      await until(
        `fixture.folder()===${JSON.stringify(sub.id)} && ${visible(currentFolder(sub.id), sub.name)}
          && ${visible(sessionRow, 'Inside subtree')}`,
        `${viewport}: restored nested session is visible`,
      );
      await writeScreenshot(send, `real-${viewport}-restored-folder.png`);
    };
    await viewFolder(desktop, 'sessions', 'desktop');
    assert.equal(await js('fixture.collapsed()'), false, 'desktop View expands the collapsed list');
    await pointer('#session-list .sl-path-root');
    await until('fixture.folder()===null', 'reset current folder before mobile View');
    await pointer('.session-list-toggle[aria-expanded="true"]');
    await until('fixture.collapsed()', 'keep desktop list preference collapsed for mobile');
    await send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 1,
      mobile: true,
    });
    await returnToStorage();
    await preview('Restore mobile folder');
    await until(`${el(submit)} && !${el(submit)}.disabled`, 'mobile preview with existing parent');
    assert.equal(await js(`!!${el(checkbox)}`), false);
    await finish('Restore mobile folder');
    assert.equal(
      await js(`{const list=${el('.archives')};list.scrollWidth<=list.clientWidth &&
        ${el('.restore-status button')}.getBoundingClientRect().right<=innerWidth}`),
      true,
      '390px receipt View fits without horizontal scrolling',
    );
    await writeScreenshot(send, 'real-mobile-view-action.png');
    await viewFolder(mobile, 'all-sessions', 'mobile');
    assert.equal(
      await js('fixture.collapsed()'),
      true,
      'mobile View does not change the desktop list preference',
    );
    const folders = await api('GET', '/folders');
    for (const { root, sub, member, parent, archive } of [desktop, mobile]) {
      assert.equal(folders.find((folder) => folder.id === root.id).parent, parent);
      assert.equal(folders.find((folder) => folder.id === sub.id).parent, root.id);
      assert.ok(
        (await api('GET', `/conversations?folder=${sub.id}`)).items.some(
          (item) => item.session?.id === member,
        ),
      );
      assert.match(await entryText(member), /Original folder history/);
      await api('GET', archivePath(archive.archive_id), undefined, 404);
    }
    expectedChecks.push(
      'desktop top-level restore requires opt-in; cancellation preserves ZIP; View expands the collapsed session list',
      '390px View fits without horizontal scrolling, opens visible descendants in all-sessions, preserves existing parent and desktop preference',
    );
    if (matrix) {
      await send('Emulation.setDeviceMetricsOverride', {
        width: 1100,
        height: 800,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await until(
        `fixture.router.currentRoute.value.name==='sessions'`,
        'widening normalizes the mobile route',
      );
      await returnToStorage();
      const { lost, blocker, busy } = matrix;
      const bodyOf = (path) => JSON.parse(restorePosts(path).at(-1).body);
      const receiptPath = (id) => `/archive-restores/${id}`;
      const hasReference = (id) =>
        `Object.keys(localStorage).some(key=>key.endsWith(${JSON.stringify(':' + id)}))`;
      const marker = (id, point) => waitForFile(`${gate}.${id}.${point}`);
      const done = [];
      try {
        await rm(gate);
        await preview('Capacity disconnect');
        await until(`${el(submit)} && !${el(submit)}.disabled`, 'disconnect preview');
        await click(submit);
        await marker(lost.id, 'hold_plan');
        const submitted = bodyOf(lost.path).request_id;
        assert.ok(disconnectResponse, 'a real proxied browser request reached the capacity gate');
        disconnectResponse.destroy(); // Deliberate network loss, not an API response substitute.
        await until(`${el(dialog)}?.textContent.includes('尚未确认还原结果')`, 'lost browser response');
        await click(submit);
        await until(
          `${el(dialog)}?.textContent.includes('目前无法确认')`,
          'true pre-receipt 404 remains unresolved',
        );
        await api('GET', receiptPath(submitted), undefined, 404);
        assert.ok(await js(hasReference(submitted)));
        assert.equal(restorePosts(lost.path).length, 1);
        await click(dialog + ' .modal-actions .ghost');
        await until(`!${el(dialog)}`, 'close unknown result without forgetting it');

        // Previews also require a permit. Establish the preview before filling the second slot.
        await preview('Capacity retry');
        await until(`${el(submit)} && !${el(submit)}.disabled`, 'busy preview while one slot is free');
        const blockerBody = {
          request_id: randomUUID(),
          preview_token: blocker.token,
          confirm_top_level: false,
        };
        const queue = (path, body) => {
          const pending = api('POST', path + '/restore', body, [200, 202]);
          pending.catch(() => {}); // The finally block always joins barrier requests.
          done.push(pending);
        };
        queue(blocker.path, blockerBody);
        await marker(blocker.id, 'hold_plan');
        queue(blocker.path, blockerBody);
        await marker(blockerBody.request_id, 'key_waiting');
        await api('GET', receiptPath(blockerBody.request_id), undefined, 404);
        const completedPath = archivePath(soloPackage.archive_id);
        const completedBody = bodyOf(completedPath);
        assert.equal((await api('POST', completedPath + '/restore', completedBody)).state, 'restored');
        const mismatch = await api(
          'POST',
          completedPath + '/restore',
          { ...completedBody, confirm_top_level: true },
          409,
        );
        assert.equal(mismatch.error.code, 'archive.restore_request_conflict');

        await click(submit);
        await until(
          `${el(dialog)}?.textContent.includes('未受理本次还原')`,
          'real 409 busy enables manual retry',
        );
        const denied = bodyOf(busy.path).request_id;
        await api('GET', receiptPath(denied), undefined, 404);
        assert.deepEqual(await api('GET', busy.path + '/download'), busy.zip);
        assert.equal(await js(hasReference(denied)), false);
        assert.ok(
          await js(hasReference(submitted)),
          'definite busy does not clear another still-unknown request',
        );
        assert.equal(restorePosts(busy.path).length, 1);
        await writeScreenshot(send, 'real-capacity-busy.png');
      } finally {
        await writeFile(gate, '');
        const replies = await Promise.all(done);
        if (replies.length === 2) assert.equal(replies[0].request_id, replies[1].request_id);
      }
      const submitted = bodyOf(lost.path).request_id;
      await untilSettled(submitted);
      await js(
        `Array.from(${el(dialog)}.querySelectorAll('button')).find(b=>b.textContent.trim()==='重新预览').click()`,
      );
      await until(`${el(submit)} && !${el(submit)}.disabled`, 'fresh preview after capacity is released');
      assert.equal(
        restorePosts(busy.path).length,
        1,
        'fresh preview alone does not replay the rejected POST',
      );
      const rejected = bodyOf(busy.path).request_id;
      await finish('Capacity retry');
      assert.notEqual(bodyOf(busy.path).request_id, rejected);
      await until(`!(${hasReference(submitted)})`, 'matching receipt reconciles the disconnected request');
      assert.equal(restorePosts(lost.path).length, 1, 'browser never reposts the disconnected request');
      assert.deepEqual(
        restorePosts(busy.path).map(({ body }) => JSON.parse(body).confirm_top_level),
        [false, false],
      );
      for (const { path } of [lost, blocker, busy]) await api('GET', path + '/download', undefined, 404);
      expectedChecks.push(
        'real capacity barriers: durable replay and payload conflict work while full; duplicate pre-receipt key waits',
        'real browser disconnect and pre-receipt GET 404 keep the reference without replay; later matching receipt resolves',
        'real browser 409 busy releases only its own unaccepted key, keeps byte-identical ZIP, never auto-retries; manual fresh preview and new POST consume it',
      );
    }
  });
  const restores = restorePosts();
  assert.equal(restores.length, matrix ? 7 : 4);
  assert.equal(calls.filter((request) => request.method === 'DELETE').length, 0);
  const packages = [soloPackage, groupPackage, desktop.archive, mobile.archive];
  const targets = [solo, group, desktop.root.id, mobile.root.id];
  if (matrix) {
    packages.push({ archive_id: matrix.lost.id }, { archive_id: matrix.busy.id });
    targets.push(matrix.lost.target, matrix.busy.target);
    restores.splice(5, 1); // One rejected attempt was neither accepted nor recorded.
  }
  const verifyReceipts = async () => {
    for (const [i, call] of restores.entries()) {
      const item = packages[i];
      const payload = JSON.parse(call.body);
      assert.equal(call.url, '/api' + archivePath(item.archive_id) + '/restore');
      assert.equal(payload.confirm_top_level, i === 2);
      const receipt = await api('GET', `/archive-restores/${payload.request_id}`);
      assert.equal(receipt.archive_id, item.archive_id);
      assert.equal(receipt.state, 'restored');
      assert.equal(receipt.cleanup, 'complete');
      assert.deepEqual(receipt.result.root, {
        kind: i === 2 || i === 3 ? 'folder' : 'session',
        id: targets[i],
      });
    }
  };
  await verifyReceipts();
  await stop();
  await start();
  await verifyReceipts();
  assert.match(await entryText(solo), /New reply after restore/);
  assert.equal((await api('GET', `/sessions/${solo}`)).status.queue_count, 0);
  const index = await api('GET', '/archives');
  assert.deepEqual(
    index.items.map((item) => item.archive_id),
    [conflictPackage.archive_id],
  );
  assert.deepEqual(await api('GET', archivePath(conflictPackage.archive_id) + '/download'), conflictZip);
  assert.equal(requests.length, 1);
  expectedChecks.push(
    'each accepted browser POST has a durable receipt after archive consumption; restart preserves receipts, content and remaining ZIP with no provider call',
  );
  console.log(JSON.stringify({ core, sha256, checks: expectedChecks }, null, 2));
} catch (error) {
  console.error(log.slice(-8000));
  throw error;
} finally {
  try {
    await stop();
  } finally {
    provider.close();
    await rm(temp, { recursive: true, force: true });
  }
}
