// Isolated Vue browser fixtures; never connect to the user's running backend.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer as createViteServer } from 'vite';
import { fileURLToPath } from 'node:url';
import vue from '@vitejs/plugin-vue';
import { writeArtifact } from '../artifacts.mjs';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// A complete, shared prebundle prevents Vite from reloading a test page halfway
// through its assertions when a lazy dialog first imports another dependency.
export function createFixtureServer(options) {
  return createViteServer({
    ...options,
    server: { ...options.server, watch: null },
    cacheDir: options.cacheDir ?? fileURLToPath(new URL('../.cache/vite', import.meta.url)),
    optimizeDeps: {
      entries: [],
      include: [
        'vue', 'vue-router', 'reka-ui', 'motion-v', '@tanstack/vue-virtual', '@tauri-apps/api/core', '@tauri-apps/api/app',
        'markdown-it', 'dompurify', 'temml', '@mdit/plugin-tex',
        'highlight.js/lib/common', 'highlight.js/lib/languages/dockerfile', 'highlight.js/lib/languages/powershell',
        '@tokenizer/range', 'music-metadata', 'pdfjs-dist',
        'echarts/core', 'echarts/charts', 'echarts/components', 'echarts/renderers',
        '@xterm/xterm', '@xterm/addon-fit', '@xterm/addon-image', '@xterm/addon-unicode11',
      ],
    },
  });
}

export async function browserFixture(html, run, { middleware, plugins = [], hostname = '127.0.0.1' } = {}) {
  const server = await createFixtureServer({
    configFile: false,
    root: process.cwd(),
    plugins: [
      vue(),
      ...plugins,
      {
        name: 'isolated-review-fixture',
        resolveId(id) {
          if (id === 'virtual:pwa-register') return '\0review-pwa';
        },
        load(id) {
          if (id === '\0review-pwa') return 'export const registerSW=()=>async()=>{}';
        },
        configureServer(server) {
          if (middleware) server.middlewares.use(middleware);
          server.middlewares.use('/__review', async (_, response) => {
            response.setHeader('content-type', 'text/html');
            response.end(await server.transformIndexHtml('/__review', html));
          });
        },
      },
    ],
    server: { host: '127.0.0.1', port: 0 },
  });
  return browserSession(server, async (api) => {
    const { send, until, port } = api;
    await send('Emulation.setDeviceMetricsOverride', { width: 1100, height: 800, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url: `http://${hostname}:${port}/__review` });
    await until('!!window.fixture', 'fixture mounts');
    await run(api);
  });
}

// Tests with specialized HTTP routes use the same process, CDP and cleanup lifecycle.
export async function browserSession(server, run) {
  const profile = await mkdtemp(join(tmpdir(), 'wish-browser-'));
  let chrome, socket, captureFailure;
  try {
    await server?.listen();
    const port = server?.httpServer.address().port;
    chrome = spawn(
      process.env.CHROME || '/usr/bin/google-chrome-stable',
      [
        '--headless=new',
        '--no-first-run',
        '--disable-extensions',
        `--user-data-dir=${profile}`,
        '--remote-debugging-port=0',
        'about:blank',
      ],
      { stdio: 'ignore' },
    );
    let debugPort;
    for (let attempt = 0; attempt < 100; attempt++) {
      try {
        debugPort = Number((await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]);
        break;
      } catch {
        await sleep(100);
      }
    }
    assert.ok(debugPort, 'Chrome starts');
    const tabs = await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json();
    socket = new WebSocket(tabs.find((tab) => tab.type === 'page').webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      socket.onopen = resolve;
      socket.onerror = reject;
    });
    captureFailure = async () => {
      const shot = await send('Page.captureScreenshot', { format: 'png' });
      await writeArtifact('failure.png', Buffer.from(shot.data, 'base64'), { failure: true });
      await writeArtifact('exceptions.json', JSON.stringify(exceptions, null, 2), { failure: true });
    };
    const pending = new Map(),
      exceptions = [];
    let serial = 0;
    socket.onmessage = ({ data }) => {
      const message = JSON.parse(data);
      if (process.env.WISH_TEST_DEBUG && message.method === 'Runtime.consoleAPICalled' && ['error','warning'].includes(message.params.type))
        console.error(message.params.args.map(a => a.description || a.value).join(' ').slice(0,500));
      if (message.id) {
        const job = pending.get(message.id);
        pending.delete(message.id);
        if (job) { clearTimeout(job.timer); message.error ? job.reject(message.error) : job.resolve(message.result); }
      } else if (message.method === 'Runtime.exceptionThrown')
        exceptions.push(message.params.exceptionDetails.exception?.description || message.params.exceptionDetails.text);
    };
    const send = (method, params = {}) =>
      new Promise((resolve, reject) => {
        const id = ++serial;
        const timer = setTimeout(() => { pending.delete(id); reject(Error('CDP timeout: ' + method)); }, 15000);
        pending.set(id, { resolve, reject, timer });
        socket.send(JSON.stringify({ id, method, params }));
      });
    const js = async (expression) => {
      const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (result.exceptionDetails)
        throw Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
      return result.result.value;
    };
    const until = async (expression, label) => {
      for (let attempt = 0; attempt < 100; attempt++) {
        if (await js(expression)) return;
        await sleep(100);
      }
      throw Error(`${label}: ${JSON.stringify(exceptions)}`);
    };
    const click = async (selector) => {
      const position = () => js(
        `(()=>{const element=document.querySelector(${JSON.stringify(selector)});if(!element)throw Error('Missing control: '+${JSON.stringify(selector)});const rect=element.getBoundingClientRect();return {x:rect.x+rect.width/2,y:rect.y+rect.height/2};})()`,
      );
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...await position() });
      await js('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
      const point = await position();
      await send('Input.dispatchMouseEvent', { type: 'mousePressed', button: 'left', clickCount: 1, ...point });
      await send('Input.dispatchMouseEvent', { type: 'mouseReleased', button: 'left', clickCount: 1, ...point });
    };
    await send('Runtime.enable');
    await send('Page.enable');
    await run({ send, js, until, click, exceptions, port });
    assert.deepEqual(exceptions, []);
  } catch (error) {
    await captureFailure?.().catch(() => {});
    throw error;
  } finally {
    socket?.close();
    if (chrome) {
      chrome.kill('SIGTERM');
      await Promise.race([new Promise((resolve) => chrome.once('exit', resolve)), sleep(2000)]);
      if (chrome.exitCode === null) chrome.kill('SIGKILL');
    }
    await server?.close();
    await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}

// Page.reload acknowledges navigation before the old document is gone. A bare wait
// for `window.fixture` can otherwise read the old fixture and race a blank document.
export async function reloadFixture({ send, js, until }) {
  await js('window.__oldTestDocument = true');
  await send('Page.reload', { ignoreCache: true });
  await until('!window.__oldTestDocument && !!window.fixture', 'new fixture mounted');
}
