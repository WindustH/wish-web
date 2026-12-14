import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { copyFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer, request } from 'node:http';
import type { IncomingHttpHeaders, OutgoingHttpHeaders } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { webRoot } from '../source.mjs';

const label = `ws-${'a'.repeat(32)}`;
const open = `/api/sessions/fixture/blobs/${'b'.repeat(64)}/website`;
const mainCookies = ['host_session=fixture', 'other=fixture'];
const previewCookies = ['wish_view=fixture; Path=/; HttpOnly', 'wish_up_fixture=ok; Path=/'];
const wsKey = Buffer.alloc(16).toString('base64');

function http(port: number, path: string, method: string, headers: OutgoingHttpHeaders) {
  return new Promise<{
    status: number | undefined;
    headers: IncomingHttpHeaders;
    body: string;
  }>((resolve, reject) => {
    const req = request({ hostname: '127.0.0.1', port, path, method, headers }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => {
        body += chunk;
      });
      res.once('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
      res.once('error', reject);
    });
    req.once('error', reject);
    req.setTimeout(3000, () => req.destroy(new Error('Local proxy request timed out')));
    req.end();
  });
}

function upgrade(port: number, host: string, path: string, cookie: string) {
  return new Promise<IncomingHttpHeaders>((resolve, reject) => {
    const req = request({
      hostname: '127.0.0.1',
      port,
      path,
      headers: {
        host,
        cookie,
        cookie2: '$Version=1',
        connection: 'Upgrade',
        upgrade: 'websocket',
        'sec-websocket-version': '13',
        'sec-websocket-key': wsKey,
      },
    });
    req.once('upgrade', (res, socket) => {
      socket.destroy();
      resolve(res.headers);
    });
    req.once('response', (res) => {
      res.resume();
      reject(Error(`Expected an upgrade, got ${res.statusCode}`));
    });
    req.once('error', reject);
    req.setTimeout(3000, () => req.destroy(new Error('Local proxy request timed out')));
    req.end();
  });
}

test(
  'Node proxies HTTP and WebSocket without main API cookies, but preserves preview cookies',
  { timeout: 15_000 },
  async () => {
    const root = await mkdtemp(join(tmpdir(), 'wish-proxy-cookies-'));
    const calls: IncomingHttpHeaders[] = [];
    const upstream = createServer((req, res) => {
      calls.push(req.headers);
      const preview = req.headers.host?.startsWith(`${label}.`);
      res.setHeader('Set-Cookie', preview ? previewCookies : mainCookies);
      if (!preview) res.setHeader('Set-Cookie2', 'obsolete=fixture');
      if (req.url === `/base${open}` && req.method === 'POST') res.setHeader('X-Wish-Site', label);
      res.end('fixture');
    });
    upstream.on('upgrade', (req, socket) => {
      calls.push(req.headers);
      const preview = req.headers.host?.startsWith(`${label}.`);
      const accept = createHash('sha1')
        .update(wsKey + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11')
        .digest('base64');
      socket.on('error', () => socket.destroy());
      socket.end(
        [
          'HTTP/1.1 101 Switching Protocols',
          'Connection: Upgrade',
          'Upgrade: websocket',
          `Sec-WebSocket-Accept: ${accept}`,
          ...(preview ? previewCookies : mainCookies).map((value) => `Set-Cookie: ${value}`),
          ...(preview ? [] : ['Set-Cookie2: obsolete=fixture']),
          '',
          '',
        ].join('\r\n'),
      );
    });
    upstream.listen(0, '127.0.0.1');
    await once(upstream, 'listening');
    const apiPort = (upstream.address() as AddressInfo).port;
    let proxy: ReturnType<typeof spawn> | undefined;
    try {
      await copyFile(join(webRoot, 'serve.ts'), join(root, 'serve.ts'));
      await mkdir(join(root, 'dist'));
      await writeFile(join(root, 'dist', 'index.html'), 'fixture');
      // Use a simulated LAN-facing authority; connect only to our local fixture.
      const host = 'wish.test';
      const previewHost = `${label}.${host}`;
      const reservation = createServer().listen(0, '127.0.0.1');
      await once(reservation, 'listening');
      const port = (reservation.address() as AddressInfo).port;
      await new Promise<void>((done) => reservation.close(() => done()));
      const origin = `http://127.0.0.1:${port}`;
      proxy = spawn(process.execPath, ['serve.ts'], {
        cwd: root,
        env: {
          PATH: process.env.PATH,
          LISTEN_HOST: '127.0.0.1',
          PORT: String(port),
          ALLOWED_HOSTS: host,
          WISH_UPSTREAM: `http://127.0.0.1:${apiPort}/base`,
          WISH_HTTP_TOKEN: 'fixture-token',
        },
        stdio: 'ignore',
      });
      for (let i = 0; i < 80; i++) {
        if (
          await fetch(`${origin}/healthz`).then(
            (res) => res.ok,
            () => false,
          )
        )
          break;
        if (proxy.exitCode !== null) throw Error(`Local proxy exited (${proxy.exitCode})`);
        if (i === 79) throw Error('Local proxy did not start');
        await sleep(50);
      }
      const main = await http(port, open, 'POST', {
        host,
        cookie: 'host_session=browser',
        cookie2: '$Version=1',
      });
      assert.equal(main.body, 'fixture');
      assert.equal(main.status, 200, 'a CLI request without browser Origin or Fetch Metadata remains supported');
      assert.equal(main.headers['set-cookie'], undefined);
      assert.equal(main.headers['set-cookie2'], undefined);
      assert.equal(main.headers['x-wish-site'], label);
      assert.equal(calls[0]?.cookie, undefined);
      assert.equal(calls[0]?.cookie2, undefined);
      assert.equal(calls[0]?.authorization, 'Bearer fixture-token');

      const preview = await http(port, '/preview', 'GET', {
        host: previewHost,
        cookie: 'wish_view=fixture; wish_up_fixture=ok',
        authorization: 'Bearer fixture-browser',
      });
      assert.equal(preview.body, 'fixture');
      assert.deepEqual(preview.headers['set-cookie'], previewCookies);
      assert.equal(calls[1]?.cookie, 'wish_view=fixture; wish_up_fixture=ok');
      assert.equal(calls[1]?.authorization, undefined);

      for (const kind of ['terminal', 'browser']) {
        const ws = await upgrade(
          port,
          host,
          `/api/sessions/fixture/${kind}/socket?ticket=fixture`,
          'host_session=browser',
        );
        assert.equal(ws['set-cookie'], undefined);
        assert.equal(ws['set-cookie2'], undefined);
        assert.equal(calls.at(-1)?.cookie, undefined);
        assert.equal(calls.at(-1)?.cookie2, undefined);
      }
      const previewWs = await upgrade(port, previewHost, '/live', 'wish_view=fixture; wish_up_fixture=ok');
      assert.deepEqual(previewWs['set-cookie'], previewCookies);
      assert.equal(calls.at(-1)?.cookie, 'wish_view=fixture; wish_up_fixture=ok');
    } finally {
      if (proxy && proxy.exitCode === null && proxy.signalCode === null) {
        const exited = once(proxy, 'exit');
        proxy.kill();
        await exited;
      }
      upstream.closeAllConnections();
      await new Promise<void>((done) => upstream.close(() => done()));
      await rm(root, { force: true, recursive: true });
    }
  },
);
