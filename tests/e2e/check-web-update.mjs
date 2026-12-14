// Run against two built dist directories. Both browser profiles start on the account chooser.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { copyFile, mkdtemp, readFile, rename, rm, symlink } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { browserSession } from '../frontend/browserFixture.mjs';
import { webRoot } from '../source.mjs';

const builds = process.argv.slice(2).map((p) => resolve(p));
assert.equal(builds.length, 2, 'Pass two dist directories, starting with the version under test');
const entries = await Promise.all(builds.map(async (p) => {
  const html = await readFile(join(p, 'index.html'), 'utf8');
  return html.match(/<script[^>]*type="module"[^>]*src="([^"]+)"/)[1];
}));
assert.notEqual(entries[0], entries[1], 'The releases must have distinct entry modules');

async function exercise(worker) {
  const directory = await mkdtemp(join(tmpdir(), 'wish-update-'));
  const listener = createServer().listen(0, '127.0.0.1');
  await once(listener, 'listening');
  const port = listener.address().port;
  await new Promise((done) => listener.close(done));
  const origin = 'http://127.0.0.1:' + port;
  let server;
  try {
    await copyFile(join(webRoot, 'serve.ts'), join(directory, 'serve.ts'));
    await symlink(builds[0], join(directory, 'dist'));
    server = spawn(process.execPath, ['serve.ts'], {
      cwd: directory,
      env: { PATH: process.env.PATH, PORT: String(port), WISH_UPSTREAM: 'http://127.0.0.1:1' },
      stdio: 'ignore',
    });
    for (let i = 0; i < 100; i++) {
      if (await fetch(origin + '/healthz').then((r) => r.ok, () => false)) break;
      await sleep(50);
    }
    await browserSession(null, async ({ send, js, until }) => {
      await send('Page.addScriptToEvaluateOnNewDocument', {
        source: `localStorage.setItem('wish-webui.v1.connection.signedOut', '1');
          ${worker ? '' : 'delete Navigator.prototype.serviceWorker;'}`,
      });
      await send('Page.navigate', { url: origin });
      const entry = 'new URL(document.querySelector(\'script[type="module"][src]\').src).pathname';
      await until("document.querySelector('#app button')", 'Account chooser mounted');
      assert.equal(await js(entry), entries[0]);
      if (worker) await until('!!navigator.serviceWorker.controller', 'Initial worker controls the page');
      else assert.equal(await js("'serviceWorker' in navigator"), false);
      assert.equal(await js("!!document.querySelector('.pwa-update')"), false);
      const opened = await js('performance.timeOrigin');
      await symlink(builds[1], join(directory, 'next'));
      await rename(join(directory, 'next'), join(directory, 'dist'));
      // Keep the same page visible with no focus, visibility, navigation or sync events.
      for (let i = 0; i < 78; i++) {
        if (await js("!!document.querySelector('.pwa-update')")) break;
        await sleep(1000);
      }
      assert.ok(await js("!!document.querySelector('.pwa-update')"), 'Visible tab offers the new release');
      assert.equal(await js('performance.timeOrigin'), opened, 'No unsolicited reload');
      await js("document.querySelector('.pwa-update .primary').click()");
      await until(`document.querySelector('script[type="module"][src]') && ${entry} === ${JSON.stringify(entries[1])}`, 'Confirmation loads the new entry module');
      console.log('PASS open signed-out tab detects and applies release, service worker =', worker);
    });
  } finally {
    if (server && server.exitCode === null && server.signalCode === null) {
      const exited = once(server, 'exit');
      server.kill();
      await exited;
    }
    await rm(directory, { recursive: true, force: true });
  }
}

const cases = await Promise.allSettled([exercise(true), exercise(false)]);
for (const result of cases) if (result.status === 'rejected') throw result.reason;
