// Run via: node tests/run.mjs script e2e/compat-ipad.mjs. Optional Playwright
// installation may be selected with WISH_PLAYWRIGHT (absolute package path).
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import vue from '@vitejs/plugin-vue';
import { writeArtifact } from '../artifacts.mjs';
import { createFixtureServer } from '../frontend/browserFixture.mjs';
import { checkDrawerTouch } from './rail-drawer-touch.mjs';
import * as pages from '../frontend/compatFixtures.mjs';

let pw;
try {
  pw = createRequire(import.meta.url)(process.env.WISH_PLAYWRIGHT || 'playwright');
} catch (err) {
  if (process.env.WISH_PLAYWRIGHT || err.code !== 'MODULE_NOT_FOUND') throw err;
  console.log('SKIP: Playwright not installed');
  process.exit(0);
}
const dir = await mkdtemp(join(tmpdir(), 'wish-ipad-'));
const server = await createFixtureServer({
  root: process.cwd(),
  configFile: false,
  cacheDir: dir,
  server: { host: '127.0.0.1', port: 0 },
  plugins: [
    vue(),
    {
      name: 'compat-ipad',
      enforce: 'pre',
      transform(source, id) {
        if (id.endsWith('/styles/layout.css'))
          return source.replace('env(safe-area-inset-bottom, 0px)', 'var(--emulated-safe-area, 0px)');
      },
      resolveId(id) {
        if (id === 'virtual:pwa-register') return '\0compat-sw';
      },
      load(id) {
        if (id === '\0compat-sw') return 'export const registerSW=()=>async()=>{}';
      },
      configureServer(s) {
        for (const [name, html] of Object.entries(pages))
          s.middlewares.use('/probe/' + name, async (_, res) => {
            res.setHeader('content-type', 'text/html');
            res.end(await s.transformIndexHtml('/probe/' + name, html));
          });
      },
    },
  ],
});
try {
  await server.listen();
  const url = `http://127.0.0.1:${server.httpServer.address().port}/probe/`;
  for (const engine of ['webkit', 'chromium']) {
    const b = await pw[engine].launch(
      engine === 'chromium' && process.env.CHROME ? { executablePath: process.env.CHROME } : {},
    );
    try {
      const context = await b.newContext({
        hasTouch: true,
        isMobile: true,
        viewport: { width: 1180, height: 820 },
        deviceScaleFactor: 2,
        reducedMotion: 'reduce',
      });
      // iPad with a paired trackpad. No real mouse moves during initial rendering.
      await context.addInitScript(() => {
        const mm = matchMedia.bind(window);
        window.matchMedia = (q) => {
          const r = mm(q);
          if (q === '(hover: hover) and (pointer: fine)') Object.defineProperty(r, 'matches', { value: true });
          return r;
        };
      });
      const p = await context.newPage();
      const metrics = { engine, version: b.version() };
      const errors = [];
      p.on('pageerror', (err) => errors.push(String(err)));
      const load = async (name) => {
        await p.goto(url + name, { waitUntil: 'domcontentloaded' });
        await p.waitForFunction(() => window.fixture);
      };
      await p.emulateMedia({ reducedMotion: 'no-preference' });
      await load('rail');
      await p.locator('.history-rail-node').first().waitFor({ state: 'attached' });
      const opacity = () => p.locator('.rail-clip').evaluate((el) => Number(getComputedStyle(el).opacity));
      metrics.wideRail = await opacity();
      assert.equal(metrics.wideRail, 1);
      const pointer = (type, pointerType, x, y = 200) =>
        p.locator('.chatlog').dispatchEvent(type, {
          bubbles: true,
          cancelable: true,
          isPrimary: true,
          pointerType,
          pointerId: 51,
          clientX: x,
          clientY: y,
          button: 0,
        });
      const visibleNodes = () =>
        [...document.querySelectorAll('.history-rail-node')].filter((el) => {
          const box = el.getBoundingClientRect(),
            scroll = document.querySelector('.chatlog').getBoundingClientRect();
          return (
            box.top >= scroll.top &&
            box.bottom <= scroll.bottom &&
            box.left >= scroll.left &&
            box.right <= scroll.right &&
            getComputedStyle(el).visibility === 'visible'
          );
        }).length;
      const lane = async (label) => {
        await p.waitForFunction(() => document.querySelector('.chatlog-wrap').classList.contains('rail-touch-lane'));
        await p.waitForFunction(visibleNodes);
        assert.equal(await p.locator('.rail-drawer-toggle').count(), 0);
        await pointer('pointermove', 'mouse', 1050); // A paired trackpad must not opt a tablet out.
        await p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
        assert.equal(await opacity(), 1);
        const size = await p.evaluate(() => {
          const scroll = document.querySelector('.chatlog'),
            inner = document.querySelector('.chatlog-inner').getBoundingClientRect(),
            x = scroll.getBoundingClientRect().left;
          return {
            width: scroll.clientWidth,
            column: inner.width,
            margin: inner.left - x,
            right: scroll.clientWidth - (inner.right - x),
          };
        });
        assert.ok(size.margin >= 63.5 && Math.abs(size.margin - size.right) < 1, JSON.stringify(size));
        metrics[label] = size;
      };
      const capture = async (label) => {
        if (engine === 'webkit' && process.env.ARTIFACTS_DIR)
          await writeArtifact(label + '.png', await p.screenshot({ scale: 'css' }));
      };
      await lane('landscape');
      await capture('landscape-1180x820');
      await p.setViewportSize({ width: 820, height: 1180 });
      await lane('portrait');
      assert.equal(metrics.portrait.column, 640);
      await capture('portrait-820x1180');
      await p.setViewportSize({ width: 834, height: 1180 });
      await lane('portrait834');
      assert.equal(metrics.portrait834.column, 640);
      const setPane = async (w) => {
        const chrome = await p.locator('.chatlog').evaluate((scroll) => scroll.offsetWidth - scroll.clientWidth);
        await p.evaluate((width) => (fixture.width.value = width), w + chrome);
      };
      await setPane(600);
      await p.waitForFunction(() => document.querySelector('.chatlog-inner').offsetWidth === 472);
      await lane('split600');
      await setPane(599);
      await p.waitForSelector('.rail-drawer .rail-clip[aria-hidden=true]', { state: 'attached' });
      metrics.nativeDrags = await checkDrawerTouch(p, engine, capture);
      await p.emulateMedia({ reducedMotion: 'reduce' });
      assert.equal(await p.locator('.rail-drawer-toggle').count(), 0);

      await p.locator('.rail-clip').evaluate((el) =>
        el.addEventListener(
          'animationstart',
          (event) => {
            const animation = el.getAnimations().find((a) => a.animationName === event.animationName);
            if (animation)
              window.railFade = {
                ms: animation.effect.getTiming().duration,
                opacityOnly: animation.effect
                  .getKeyframes()
                  .every((k) => k.opacity !== undefined && !('transform' in k || 'translate' in k || 'scale' in k)),
              };
          },
          { once: true },
        ),
      );
      for (const end of ['pointercancel', 'pointerup']) {
        await pointer('pointerdown', 'touch', 100);
        await pointer('pointermove', 'touch', 140);
        await pointer('pointermove', 'touch', 165);
        assert.equal(
          await p
            .locator('.chatlog-content')
            .evaluate((el) => new DOMMatrixReadOnly(getComputedStyle(el).transform).m41),
          0,
          'no drag animation with reduced motion',
        );
        await pointer(end, 'touch', 165);
        await p.waitForFunction(
          (open) => document.querySelector('.rail-clip').hasAttribute('aria-hidden') !== open,
          end === 'pointerup',
        );
      }
      await p.waitForFunction(() => window.railFade);
      metrics.railFade = await p.evaluate(() => window.railFade);
      assert.ok(metrics.railFade.opacityOnly && metrics.railFade.ms > 0 && metrics.railFade.ms <= 160);
      await p.waitForFunction(visibleNodes);
      assert.ok(
        await p.evaluate(() =>
          Array.from(document.querySelectorAll('.history-rail-node')).some((el) => {
            const b = el.getBoundingClientRect();
            return b.top > 60 && b.bottom < innerHeight && el.contains(document.elementFromPoint(b.x + 12, b.y + 12));
          }),
        ),
        'reduced-motion drawer nodes receive hits',
      );
      await p.setViewportSize({ width: 820, height: 1180 });
      await lane('restored');
      assert.equal(await p.locator('.chatlog-content').evaluate((el) => el.style.transform), '');
      await p.evaluate(() => {
        fixture.history('sparse');
      });
      await p.waitForFunction(() => document.querySelectorAll('.history-rail-node').length === 1);
      await p.locator('.chatlog').evaluate((el) => (el.scrollTop = el.scrollHeight));
      assert.equal(await p.evaluate(visibleNodes), 0, 'sparse viewport with earlier activity is not a missing rail');
      await p.locator('.chatlog').evaluate((el) => (el.scrollTop = 0));
      await p.waitForFunction(visibleNodes);
      await p.evaluate(() => fixture.history('plain'));
      await p.waitForFunction(() => !document.querySelector('.history-rail-node,.rail-line'));
      await load('keyboard');
      const gap = () => p.locator('#app').evaluate((el) => 1180 - el.getBoundingClientRect().bottom);
      await p.evaluate(() => {
        document.querySelector('#editor').focus();
        fixture.viewport(650, 50);
      });
      await p.waitForFunction(() => document.documentElement.classList.contains('keyboard-open'));
      metrics.beforeDismiss = await gap();
      assert.equal(metrics.beforeDismiss, 480);
      // No final focus/resize/scroll event, only a silent new geometry 900ms after blur.
      await p.evaluate(() => {
        document.activeElement.blur();
        setTimeout(() => {
          window.geometryRestored = performance.now();
          fixture.viewport(1180, 50, false);
        }, 900);
      });
      await p.waitForFunction(
        () => window.geometryRestored && document.querySelector('#app').getBoundingClientRect().bottom === 1180,
        null,
        { timeout: 3000 },
      );
      metrics.silentDismissMs = await p.evaluate(() => Math.round(performance.now() - window.geometryRestored));
      assert.ok(metrics.silentDismissMs <= 1000);
      assert.equal(await gap(), 0);
      // Long focused keyboard outlives the fast watchdog, and dismisses without blur.
      await p.evaluate(() => {
        document.querySelector('#editor').focus();
        fixture.viewport(650, 50);
      });
      await p.waitForTimeout(4300);
      await p.evaluate(() => fixture.viewport(1180, 50, false));
      await p.waitForFunction(() => document.querySelector('#app').getBoundingClientRect().bottom === 1180, null, {
        timeout: 1000,
      });
      assert.equal(await p.locator('#editor').evaluate((el) => el === document.activeElement), true);
      const reads = await p.evaluate(() => fixture.reads());
      await p.waitForTimeout(1000);
      assert.equal(await p.evaluate(() => fixture.reads()), reads, 'idle: no more viewport samples');
      await p.evaluate(() => {
        window.dispatchEvent(new Event('pagehide'));
        fixture.viewport(600);
      });
      await p.waitForTimeout(180);
      assert.equal(await p.evaluate(() => document.documentElement.style.getPropertyValue('--viewport-height')), '');
      await p.evaluate(() => window.dispatchEvent(new Event('pageshow')));
      await p.waitForFunction(() => document.documentElement.style.getPropertyValue('--viewport-height') === '600px');
      const hiddenReads = await p.evaluate(() => {
        Object.defineProperty(document, 'hidden', { value: true, configurable: true });
        document.dispatchEvent(new Event('visibilitychange'));
        fixture.viewport(650, 50);
        return fixture.reads();
      });
      await p.waitForTimeout(300);
      assert.equal(await p.evaluate(() => fixture.reads()), hiddenReads, 'inactive tabs do not poll geometry');
      await p.evaluate(() => {
        delete document.hidden;
        document.dispatchEvent(new Event('visibilitychange'));
      });
      await p.waitForFunction(() => document.documentElement.style.getPropertyValue('--viewport-height') === '650px');
      await p.setViewportSize({ width: 1180, height: 820 });
      await load('statistics');
      const token = p.locator('.usage-metrics button').last();
      await token.tap();
      await p.waitForFunction(
        () => document.querySelector('.usage-metrics button:last-child')?.getAttribute('data-state') === 'on',
      );
      await p.setViewportSize({ width: 820, height: 1180 });
      await p.waitForFunction(
        () =>
          !document.querySelector('.overlay-window-scrim') &&
          document.querySelector('.usage-metrics button:last-child')?.getAttribute('data-state') === 'on',
      );
      metrics.rotation = await token.innerText();
      await load('settings');
      await p.evaluate(() => fixture.router.push('/settings'));
      await p.locator('.settings-sidebar-body').waitFor();
      await p.evaluate(() => {
        // Mobile SettingsView is in the shell, whereas desktop uses a portal.
        const shell = document.querySelector('#app');
        shell.classList.add('shell', 'mobile');
        document.documentElement.style.setProperty('--emulated-safe-area', '20px');
      });
      const insets = () =>
        p.evaluate(() =>
          ['.shell.mobile', '.settings-sidebar-body'].map((sel) =>
            parseFloat(getComputedStyle(document.querySelector(sel)).paddingBottom),
          ),
        );
      await p.waitForFunction(() => getComputedStyle(document.querySelector('.shell.mobile')).paddingBottom === '20px');
      metrics.settingsBottom = await insets();
      assert.deepEqual(metrics.settingsBottom, [20, 0]);
      await p.evaluate(() => document.documentElement.classList.add('keyboard-open'));
      await p.waitForFunction(
        () => getComputedStyle(document.querySelector('.settings-sidebar-body')).paddingBottom === '20px',
      );
      assert.deepEqual(await insets(), [0, 20]);
      // Before connection, device-only Settings is rendered without .shell.
      await p.evaluate(() => {
        document.querySelector('#app').classList.remove('shell', 'mobile');
        document.documentElement.classList.remove('keyboard-open');
        document.documentElement.style.setProperty('--emulated-safe-area', '34px');
      });
      await p.waitForFunction(
        () => getComputedStyle(document.querySelector('.settings-sidebar-body')).paddingBottom === '34px',
      );
      metrics.sidebar = {};
      for (const mode of ['reduce', 'no-preference']) {
        await p.emulateMedia({ reducedMotion: mode });
        await load('sheet');
        const record = (metrics.sidebar[mode] = {});
        for (const open of [true, false]) {
          const effects = await p.evaluate((open) => fixture.set(open), open);
          record[open ? 'open' : 'close'] = effects;
          assert.ok(effects.length > 0);
          if (mode === 'reduce')
            for (const e of effects) {
              assert.deepEqual(e.properties, ['opacity']);
              assert.ok(e.duration > 0 && e.duration <= 160);
            }
          else assert.ok(effects.some((e) => e.properties.includes('transform')));
          await p.waitForTimeout(450);
        }
      }
      const uuidProfile = () =>
        p.evaluate(async () => {
          const { randomUuid } = await import('/src/platform/uuid.ts');
          const ids = Array.from({ length: 32 }, () => randomUuid());
          return {
            secure: isSecureContext,
            native: typeof crypto.randomUUID === 'function',
            valid: ids.every((id) => /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id)),
            unique: new Set(ids).size,
          };
        });
      metrics.uuidSecure = await uuidProfile();
      assert.deepEqual(metrics.uuidSecure, { secure: true, native: true, valid: true, unique: 32 });
      // A distinct HTTP origin, not localhost (which is potentially trustworthy).
      // Intercept every request: neither DNS nor an upstream server is involved.
      const uuidModule = await (await fetch(new URL('/src/platform/uuid.ts', url))).text();
      await p.route('http://lan-compat.invalid/**', (route) =>
        route.fulfill(
          route.request().url().endsWith('/src/platform/uuid.ts')
            ? { contentType: 'text/javascript', body: uuidModule }
            : { contentType: 'text/html', body: '<!doctype html><title>Insecure LAN fixture</title>' },
        ),
      );
      await p.goto('http://lan-compat.invalid/');
      metrics.uuidHttp = await uuidProfile();
      assert.deepEqual(metrics.uuidHttp, { secure: false, native: false, valid: true, unique: 32 });
      assert.deepEqual(errors, []);
      console.log(JSON.stringify(metrics));
    } finally {
      await b.close();
    }
  }
} finally {
  await server.close();
  await rm(dir, { recursive: true, force: true });
}
