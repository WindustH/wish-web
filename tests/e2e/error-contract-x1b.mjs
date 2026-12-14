// Chromium against a disposable Core binary; upstream is the local mock below.
// node tests/run.mjs script e2e/error-contract-x1b.mjs <binary> <sha256> <core-commit|candidate>
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import contract from '../fixtures/error_contract/v1.json' with { type: 'json' };
import { createFixtureServer } from '../frontend/browserFixture.mjs';

const [binary, sha, revision] = process.argv.slice(2);
assert.match(sha ?? '', /^[a-f\d]{64}$/);
assert.match(revision ?? '', /^(?:[a-f\d]{40}|candidate)$/);
const digest = createHash('sha256');
for await (const data of createReadStream(binary)) digest.update(data);
assert.equal(digest.digest('hex'), sha);

async function listen(server) {
  await new Promise((ok, fail) => server.listen(0, '127.0.0.1', ok).once('error', fail));
  return server.address().port;
}
const mock = createServer(async (req, res) => {
  let body = '';
  for await (const bytes of req) body += bytes;
  if (req.method !== 'POST' || req.url !== '/chat/completions' || !JSON.parse(body).stream) {
    res.writeHead(404).end();
    return;
  }
  const text = {
    id: 'isolated',
    created: 0,
    model: 'fixture',
    object: 'chat.completion.chunk',
    choices: [{ index: 0, delta: { role: 'assistant', content: 'initial text' }, finish_reason: null }],
  };
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  res.write(`data: ${JSON.stringify(text)}\n\n`);
  res.end(`data: ${JSON.stringify({ error: { message: 'FIXTURE_UPSTREAM_SECRET', code: 'RAW_EXTERNAL_CODE' } })}\n\n`);
});
const temp = await mkdtemp(join(tmpdir(), 'wish-x1b-browser-'));
let core,
  vite,
  chrome,
  log = '';
try {
  const reserved = createServer();
  const port = await listen(reserved);
  await new Promise((ok) => reserved.close(ok));
  const base = `http://127.0.0.1:${port}`;
  const upstream = `http://127.0.0.1:${await listen(mock)}`;
  const token = 'isolated-contract-x1b';
  await mkdir(join(temp, 'scratch'));
  const config = join(temp, 'config.json');
  await writeFile(
    config,
    JSON.stringify({
      listen: `127.0.0.1:${port}`,
      data_dir: join(temp, 'data'),
      bearer_token_env: 'WISH_CONTRACT_TEST_TOKEN',
      terminal: { shell: '/bin/sh' },
      proxy: { mode: 'direct' },
      providers: { fixture: { protocol: 'openai_chat', base_url: upstream, path: '/chat/completions', auth: 'none' } },
      mcp: { servers: { local_exit: { transport: 'stdio', command: '/bin/false', timeout: 1 } } },
      search: {
        order: ['off'],
        providers: { off: { preset: 'tavily', enabled: false, api_key: 'fixture-synthetic-unused' } },
      },
    }),
  );
  core = spawn(resolve(binary), ['--config', config], {
    cwd: temp,
    env: { ...process.env, TMPDIR: join(temp, 'scratch'), WISH_CONTRACT_TEST_TOKEN: token },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  for (const stream of [core.stdout, core.stderr]) stream.on('data', (chunk) => (log += chunk));
  for (let i = 0; i < 100; i++) {
    try {
      const health = await fetch(`${base}/health`, { signal: AbortSignal.timeout(1000) });
      if (health.ok) break;
      throw Error(`health: ${health.status}`);
    } catch (error) {
      if (core.exitCode !== null || i === 99) throw Error(log, { cause: error });
      await sleep(50);
    }
  }
  const headers = { authorization: `Bearer ${token}`, 'content-type': 'application/json' };
  async function api(method, path, body) {
    const res = await fetch(`${base}/api${path}`, {
      method,
      headers,
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(5000),
    });
    const text = await res.text();
    assert.ok(res.ok, `${method} ${path} (${res.status}): ${text}`);
    return text && JSON.parse(text);
  }
  const {
    session: { id },
  } = await api('POST', '/sessions', {
    provider: 'fixture',
    config: { model: 'fixture', stream: true, tools: [], run: { tools: 'Serial' } },
    cwd: temp,
  });
  await api('PUT', `/sessions/${id}/tools`, { shell: true });

  const html = `<!doctype html><meta charset="utf-8"><script type="module">
  import { setAccessToken, absUrl, apiFetch } from '/src/core/api/client.ts';
  import { configSnapshot, configSave, mcpCheck, searchProviders } from '/src/core/api/endpoints.ts';
  import { browserLoginComplete } from '/src/core/api/providers.ts';
  import { startTerminal, terminalSocket } from '/src/core/api/terminal.ts';
  import { describeError, describeEmbeddedError } from '/src/core/i18n/errorMessages.ts';
  import { i18n } from '/src/core/i18n/index.ts';
  import { readAskResponse } from '/src/domain/chat/readAskResponse.ts';
  setAccessToken(${JSON.stringify(token)});
  i18n.setLocale('zh');
  window.fixture = { absUrl, apiFetch, browserLoginComplete, configSnapshot, configSave, mcpCheck, searchProviders, startTerminal, terminalSocket, describeError, describeEmbeddedError, readAskResponse };
  </script>`;
  vite = await createFixtureServer({
    configFile: false,
    server: { host: '127.0.0.1', port: 0, proxy: { '/api': { target: base, ws: true } } },
    plugins: [
      {
        name: 'diagnostic-fixture',
        configureServer(server) {
          server.middlewares.use('/__contract_x1b', async (_req, res) => {
            res.setHeader('content-type', 'text/html');
            res.end(await server.transformIndexHtml('/__contract_x1b', html));
          });
        },
      },
    ],
  });
  await vite.listen();
  const require = createRequire(import.meta.url);
  const { chromium } = require(process.env.WISH_PLAYWRIGHT || 'playwright');
  chrome = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome-stable' });
  const page = await chrome.newPage();
  await page.goto(`http://127.0.0.1:${vite.httpServer.address().port}/__contract_x1b`);
  await page.waitForFunction(() => !!window.fixture);
  const actual = await page.evaluate(async (id) => {
    const f = window.fixture;
    const summarize = (e) => ({ status: e.status, code: e.code, details: e.details, ...f.describeError(e) });
    const failed = (promise) =>
      promise.then(() => {
        throw Error('Expected refusal');
      }, summarize);
    const settings = await f.configSnapshot();
    const proxy = await failed(
      f.configSave({
        ...settings,
        config: {
          ...settings.config,
          proxy: { mode: 'manual', url: 'http://fixture-user:FIXTURE_PROXY_SECRET@127.0.0.1:1' },
        },
      }),
    );
    const terminalSetting = await failed(
      f.configSave({ ...settings, config: { ...settings.config, terminal: { font_size: 7 } } }),
    );
    const login = await failed(f.browserLoginComplete('fixture', 'google', 'http://127.0.0.1/unused'));
    const mcp = await failed(f.mcpCheck('local_exit'));
    const search = (await f.searchProviders()).providers.find((p) => p.id === 'off');
    const searchMessage = f.describeEmbeddedError(
      search.problem_code,
      search.problem,
      search.problem_details,
      'Fallback',
    );
    const { terminal } = await f.startTerminal(id, 80, 24);
    const { socket } = await f.terminalSocket(id, terminal.id, 0, new AbortController().signal);
    const terminalFrame = await new Promise((ok, fail) => {
      const timer = setTimeout(() => fail(Error('No terminal failure frame')), 5000);
      let failure;
      socket.onerror = fail;
      socket.onopen = () => socket.send(JSON.stringify({ type: 'resize', cols: 1, rows: 24 }));
      socket.onmessage = ({ data }) => {
        const row = JSON.parse(data);
        if (row.type === 'error') failure = row;
      };
      socket.onclose = () => {
        clearTimeout(timer);
        failure ? ok(failure) : fail(Error('Socket closed without a failure'));
      };
    });
    const terminalMessage = f.describeEmbeddedError(
      terminalFrame.error_code,
      terminalFrame.message,
      terminalFrame.error_details,
      'Fallback',
    );
    const response = await f.apiFetch(f.absUrl('/providers/fixture/call'), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        model: 'fixture',
        stream: true,
        tools: [],
        conversation: [{ User: { content: [{ Text: { text: 'Mock failure' } }] } }],
      }),
    });
    const raw = await response.clone().text();
    const partial = [];
    const stream = await failed(f.readAskResponse(response, (delta) => partial.push(delta)));
    return {
      settingsUnchanged: JSON.stringify(await f.configSnapshot()) === JSON.stringify(settings),
      proxy,
      terminalSetting,
      login,
      mcp,
      search,
      searchMessage,
      terminalFrame,
      terminalMessage,
      stream,
      partial,
      raw,
    };
  }, id);
  for (const [fixture, got, message] of [
    [contract.http.proxy_credentials, actual.proxy, '请把代理账号填写在用户名和密码中，不要写在代理地址里。'],
    [contract.http.invalid_terminal_setting, actual.terminalSetting, '终端字号需要在 8 到 32 之间。'],
    [contract.http.mcp_connect_failed, actual.mcp, '无法连接 MCP 服务器，请检查设置。'],
  ]) {
    assert.equal(got.status, fixture.status);
    assert.equal(got.code, fixture.body.error.code);
    assert.deepEqual(got.details, fixture.body.error.details);
    assert.equal(got.message, message);
  }
  assert.equal(actual.settingsUnchanged, true);
  assert.equal(actual.login.code, 'login.not_started');
  assert.equal(actual.login.status, 409);
  assert.equal(actual.login.message, '请先开始登录，再提交授权链接。');
  assert.equal(actual.search.available, false);
  assert.equal(actual.search.problem_code, contract.status.search_disabled.problem_code);
  assert.deepEqual(actual.search.problem_details, contract.status.search_disabled.problem_details);
  assert.equal(actual.searchMessage, '此搜索提供商已停用。');
  assert.equal(actual.terminalFrame.error_code, contract.ws.terminal_invalid_size.error_code);
  assert.deepEqual(actual.terminalFrame.error_details, contract.ws.terminal_invalid_size.error_details);
  assert.equal(actual.terminalMessage, '终端窗口需要为 2–500 列、2–300 行。');
  assert.equal(actual.stream.code, contract.sse.model_stream_failed.data.error_code);
  assert.deepEqual(actual.stream.details, contract.sse.model_stream_failed.data.error_details);
  assert.equal(actual.stream.message, '上游服务未能完成请求。');
  assert.deepEqual(actual.partial, ['initial text']);
  assert.doesNotMatch(actual.raw, /event: done/);
  assert.doesNotMatch(
    JSON.stringify(actual),
    /fixture-user|FIXTURE_PROXY_SECRET|FIXTURE_UPSTREAM_SECRET|RAW_EXTERNAL_CODE/,
  );
  console.log(
    JSON.stringify(
      {
        core: revision,
        sha256: sha,
        checks: [
          'config validation and unchanged revision',
          'Login and MCP HTTP refusals; search status',
          'terminal WebSocket typed close',
          'SSE partial reply and typed failure with safe copy',
        ],
      },
      null,
      2,
    ),
  );
} finally {
  await chrome?.close();
  await vite?.close();
  if (core && core.exitCode === null) {
    const done = new Promise((ok) => core.once('exit', ok));
    core.kill('SIGTERM');
    const kill = setTimeout(() => core.kill('SIGKILL'), 5000);
    await done;
    clearTimeout(kill);
  }
  mock.closeAllConnections();
  await new Promise((ok) => mock.close(ok));
  await rm(temp, { recursive: true, force: true });
}
