import assert from 'node:assert/strict';
import { browserFixture } from './browserFixture.mjs';

const html = `<!doctype html><html><head><meta charset=utf-8>
<meta name=viewport content="width=device-width,initial-scale=1">
</head><body><div id=app></div><script type=module>
import { createApp, h, provide, ref } from 'vue';
import { createRouter, createMemoryHistory } from 'vue-router';
import { TooltipProvider } from 'reka-ui';
import { registerBrowserPlatform } from '/src/platform/browser/index.ts';
import { bus } from '/src/core/bus.ts';
import { gestures } from '/src/core/state/gesturesSlice.ts';
import { gestureReveal } from '/src/ui/gestureReveal.ts';
import { installTouchGestures } from '/src/features/shell/touchGestures.ts';
import { pageActivityKey } from '/src/ui/composables/usePageActivity.ts';
import SessionCommands from '/src/features/sessions/SessionCommands.vue';
import ShortcutSettings from '/src/features/settings/ShortcutSettings.vue';
import '/src/styles/tokens.css';
import '/src/styles/base.css';
import '/src/styles/components.css';
import '/src/domain/settings/settings.css';

registerBrowserPlatform({ namespace: 'wish-gesture-test', version: 1 });
gestures.load();
window.fetch=async(url)=>Response.json(String(url).includes('/folders') ? [] : {items:[],folders:[],next:null});

const events = [];
const launcherFocus = [];
document.addEventListener('focusin', (event) => {
  const state = gestureReveal.value;
  if (event.target.matches('.launcher input')) launcherFocus.push(state ? (state.settling ?? 'dragging') : 'settled');
});
const stopGestures = installTouchGestures({
  preview: (target) => {
    events.push('preview:' + target);
    if (target === 'commandPalette') bus.emit('session.command-palette', { open: true });
    else if (target === 'quickSwitchSessions') bus.emit('session.command-palette', {scope:'sessions',open:true});
    else if (target === 'quickSwitchFiles') bus.emit('library.quick-switch', {session:'s1',open:true});
  },
  cancel: (target) => {
    events.push('cancel:' + target);
    if (target === 'commandPalette') bus.emit('session.command-palette', { open: false });
    else if (target === 'quickSwitchSessions') bus.emit('session.command-palette', {scope:'sessions',open:false});
    else if (target === 'quickSwitchFiles') bus.emit('library.quick-switch', {session:'s1',open:false});
  },
  trigger: (action) => {
    events.push('trigger:' + action);
  },
});

const router = createRouter({
  history: createMemoryHistory(),
  routes: [{ path: '/:pathMatch(.*)*', component: { render: () => null } }],
});
await router.push('/s/s1');
await router.isReady();

const showSettings = ref(false);
const App = {
  setup() {
    provide(pageActivityKey, ref(true));
    return () =>
      h(TooltipProvider, null, () => [
        h('div', { id: 'surface', style: 'height:240px;background:#eee' }, 'chat surface'),
        h('div', { id: 'pinch-surface', 'data-gesture-ignore': '', style: 'height:120px;background:#ddd' }, 'image'),
        h(SessionCommands, { sessionId: 's1', mobile: true }),
        showSettings.value ? h(ShortcutSettings) : null,
      ]);
  },
};

createApp(App).use(router).mount('#app');

function touch(el, id, x, y) {
  return new Touch({ identifier: id, target: el, clientX: x, clientY: y, pageX: x, pageY: y, screenX: x, screenY: y });
}
function fire(type, target, active, changed) {
  const ev = new TouchEvent(type, {
    bubbles: true,
    cancelable: true,
    composed: true,
    touches: active,
    targetTouches: active,
    changedTouches: changed ?? active,
  });
  target.dispatchEvent(ev);
  return ev;
}

let activeSession = null;
window.fixture = {
  events,
  launcherFocus, bus,
  openCommands: () => bus.emit('session.command-palette', { open: true }),
  gestures,
  gestureReveal,
  showSettings,
  stopGestures,
  startTwo(selector, a, b) {
    const el = document.querySelector(selector);
    const tA = touch(el, 1, a[0], a[1]);
    const tB = touch(el, 2, b[0], b[1]);
    fire('touchstart', el, [tA], [tA]);
    fire('touchstart', el, [tA, tB], [tB]);
    activeSession = { el, a, b };
  },
  moveTwo(a, b) {
    const { el } = activeSession;
    const tA = touch(el, 1, a[0], a[1]);
    const tB = touch(el, 2, b[0], b[1]);
    fire('touchmove', el, [tA, tB], [tA, tB]);
    activeSession.a = a;
    activeSession.b = b;
  },
  endTwo() {
    const { el, a, b } = activeSession;
    const tA = touch(el, 1, a[0], a[1]);
    const tB = touch(el, 2, b[0], b[1]);
    fire('touchend', el, [], [tA, tB]);
    activeSession = null;
  },
  swipeOne(selector, p0, p1) {
    const el = document.querySelector(selector);
    const t0 = touch(el, 9, p0[0], p0[1]);
    fire('touchstart', el, [t0], [t0]);
    const t1 = touch(el, 9, p1[0], p1[1]);
    fire('touchmove', el, [t1], [t1]);
    fire('touchend', el, [], [t1]);
  },
};
</script></body></html>`;

await browserFixture(
  html,
  async ({ send, js, until }) => {
    await send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 2,
      mobile: true,
    });
    await until('Boolean(window.fixture && document.querySelector("#surface"))', 'gesture fixture ready');

    // 1. One-finger swipe does nothing.
    await js(`window.fixture.swipeOne('#surface', [120, 100], [120, 220])`);
    assert.deepEqual(await js(`window.fixture.events`), []);

    // 2. Two-finger pinch spread does not trigger preview.
    await js(`window.fixture.startTwo('#surface', [150, 120], [190, 120])`);
    await js(`window.fixture.moveTwo([80, 210], [260, 210])`);
    await js(`window.fixture.endTwo()`);
    assert.deepEqual(await js(`window.fixture.events`), []);

    // 3. Two-finger swipe inside [data-gesture-ignore] does not trigger preview.
    await js(`window.fixture.startTwo('#pinch-surface', [120, 260], [200, 260])`);
    await js(`window.fixture.moveTwo([120, 380], [200, 380])`);
    await js(`window.fixture.endTwo()`);
    assert.deepEqual(await js(`window.fixture.events`), []);

    // 4. Partial two-finger swipe down previews Command Palette live without focusing input, then retracts on release!
    await js(`window.fixture.startTwo('#surface', [120, 80], [200, 80])`);
    await js(`window.fixture.moveTwo([120, 100], [200, 100])`);
    await until('Boolean(document.querySelector(".session-commands.gesture-driven"))', 'palette previews mid-drag');
    await js(`window.fixture.moveTwo([120, 145], [200, 145])`);
    const mid = await js(`(() => {
      const card = document.querySelector('.session-commands');
      const inp = card?.querySelector('input');
      const r = window.fixture.gestureReveal.value;
      return {
        progress: r?.progress,
        dragging: r?.dragging,
        translate: card?.style.translate,
        inputFocused: document.activeElement === inp,
      };
    })()`);
    assert.equal(mid.dragging, true);
    assert.ok(mid.progress > 0.25 && mid.progress < 0.6, `expected partial progress, got ${mid.progress}`);
    assert.ok(/^0(?:px)? -/.test(mid.translate), `expected downward slide-in from negative Y, got ${mid.translate}`);
    assert.equal(mid.inputFocused, false, 'must not pop mobile keyboard while dragging');

    // Wait briefly so velocity decays to ~0, then release before threshold -> retracts smoothly & closes.
    await new Promise((r) => setTimeout(r, 110));
    await js(`window.fixture.endTwo()`);
    await until(
      '!document.querySelector(".session-commands") && !window.fixture.gestureReveal.value',
      'retracted and closed',
    );
    assert.deepEqual(await js(`window.fixture.events`), ['preview:commandPalette', 'cancel:commandPalette']);

    // 5. Pull past threshold then pull BACK UP before release -> cancels & retracts!
    await js(`window.fixture.startTwo('#surface', [120, 80], [200, 80])`);
    await js(`window.fixture.moveTwo([120, 100], [200, 100])`);
    await until('Boolean(document.querySelector(".session-commands"))', 'palette mounted');
    await js(`window.fixture.moveTwo([120, 210], [200, 210])`);
    assert.ok((await js(`window.fixture.gestureReveal.value.progress`)) >= 1);
    await js(`window.fixture.moveTwo([120, 120], [200, 120])`);
    await new Promise((r) => setTimeout(r, 110));
    await js(`window.fixture.endTwo()`);
    await until('!document.querySelector(".session-commands")', 'pulled-back gesture cancelled');

    assert.deepEqual(await js('fixture.launcherFocus'), [], 'cancelled command gestures never focused an input');

    // 6. Mid-spring interruption: release to start retract spring, catch mid-air with 2 fingers, pull open -> commits & focuses input!
    await js(`window.fixture.startTwo('#surface', [120, 80], [200, 80])`);
    await js(`window.fixture.moveTwo([120, 100], [200, 100])`);
    await until('Boolean(document.querySelector(".session-commands"))', 'palette mounted for interrupt test');
    await js(`window.fixture.moveTwo([120, 155], [200, 155])`);
    await new Promise((r) => setTimeout(r, 110));
    await js(`window.fixture.endTwo()`);
    await until('window.fixture.gestureReveal.value?.settling === "cancel"', 'retract spring started');
    // Catch mid-retract!
    await js(`window.fixture.startTwo('#surface', [120, 150], [200, 150])`);
    assert.equal(await js(`window.fixture.gestureReveal.value?.dragging`), true, 'caught spring mid-air');
    await js(`window.fixture.moveTwo([120, 250], [200, 250])`);
    await new Promise((r) => setTimeout(r, 110));
    const committedFrames = await js(`(async () => {
      const frame = () => new Promise(requestAnimationFrame);
      const layers = ['.session-commands', '.modal-overlay'].map(selector => document.querySelector(selector));
      const snapshot = () => layers.map(el => ({
        opened: el.classList.contains('gesture-opened'),
        driven: el.classList.contains('gesture-driven'),
        animations: el.getAnimations().map(animation => animation.animationName),
        opacity: getComputedStyle(el).opacity,
      }));
      window.fixture.endTwo();
      do { await frame(); } while (window.fixture.gestureReveal.value);
      const first = snapshot();
      await frame();
      return [first, snapshot()];
    })()`);
    for (const layers of committedFrames) {
      for (const layer of layers) {
        assert.equal(layer.opened, true);
        assert.equal(layer.driven, false);
        assert.ok(!layer.animations.some((name) => ['modal-show', 'fade-in'].includes(name)));
        assert.equal(layer.opacity, '1');
      }
    }
    await until(
      'document.activeElement === document.querySelector(".session-commands input")',
      'input focused after commit',
    );

    // Both layers still run their normal exit when closed via Escape.
    await js(`window.fixture.exitAnimations = ['.session-commands', '.modal-overlay'].map(selector => {
      const names = [];
      const el = document.querySelector(selector);
      el.addEventListener('animationstart', event => {
        if (event.target === el) names.push(event.animationName);
      });
      return names;
    })`);
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape' });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape' });
    await until('!document.querySelector(".session-commands")', 'palette closed');
    assert.deepEqual(await js('window.fixture.exitAnimations'), [['popup-fade-out'], ['popup-fade-out']]);

    await js('fixture.openCommands()');
    await until('document.activeElement === document.querySelector(".session-commands input")', 'ordinary command opening focuses its input');
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape' });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape' });
    await until('!document.querySelector(".session-commands")', 'ordinary command opening closed');

    // Both quick switches use the same gesture/focus lifecycle as the command palette.
    for (const [action, selector] of [
      ['quickSwitchSessions', '.session-quick-switch'],
      ['quickSwitchFiles', '.library-quick-switch'],
    ]) {
      await js(`fixture.gestures.setBinding('twoFingerSwipeUp', '${action}')`);
      const focused = `document.activeElement === document.querySelector('${selector} input')`;
      async function preview() {
        await js("fixture.startTwo('#surface', [120,240], [200,240]); fixture.moveTwo([120,220], [200,220])");
        await until(`!!document.querySelector('${selector}.gesture-driven input')`, action + ' preview mounts');
        await js('fixture.moveTwo([120,180], [200,180])');
        assert.match(await js(`document.querySelector('${selector}').style.translate`), /^0(?:px)? [0-9]/);
        assert.equal(await js(focused), false, action + ' does not focus during drag');
      }
      async function release(settling) {
        await new Promise((resolve) => setTimeout(resolve, 110)); // let swipe velocity decay
        const snapshot = await js(`fixture.endTwo(); [fixture.gestureReveal.value?.settling, ${focused}]`);
        assert.deepEqual(snapshot, [settling, false], action + ' does not focus during spring');
      }
      async function close() {
        await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape' });
        await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape' });
        await until(`!document.querySelector('${selector}')`, action + ' closed');
      }
      const focusCount = await js('fixture.launcherFocus.length');
      await preview();
      await release('cancel');
      await until(`!fixture.gestureReveal.value && !document.querySelector('${selector}')`, action + ' cancellation settles');
      assert.equal(await js('fixture.launcherFocus.length'), focusCount, action + ' never focused during cancellation');
      await preview();
      await js('fixture.moveTwo([120,130], [200,130])');
      await release('open');
      await until(`!fixture.gestureReveal.value && ${focused}`, action + ' focused after commit');
      await close();

      await js(action === 'quickSwitchSessions'
        ? "fixture.bus.emit('session.command-palette',{scope:'sessions',open:true})"
        : "fixture.bus.emit('library.quick-switch',{session:'s1',open:true})");
      await until(focused, action + ' focuses on ordinary opening');
      assert.deepEqual(
        await js(`['${selector}', '.modal-overlay'].map(selector => {
          const el = document.querySelector(selector);
          return [el.classList.contains('gesture-opened'), getComputedStyle(el).animationName];
        })`),
        [[false, 'palette-in'], [false, 'fade-in']],
      );
      await close();
    }
    assert.deepEqual(await js("fixture.launcherFocus.filter(phase => phase !== 'settled')"), [], 'no launcher input receives even transient focus during a drag or spring');

    // 8. Rebinding to non-modal action & disabling works.
    await js(`window.fixture.showSettings.value = true`);
    await until('Boolean(document.querySelector("#touch-gestures-enabled"))', 'gesture settings rendered');
    await js(`window.fixture.gestures.setBinding('twoFingerSwipeDown', 'newSession')`);
    await js(`window.fixture.startTwo('#surface', [120, 80], [200, 80])`);
    await js(`window.fixture.moveTwo([120, 160], [200, 160])`);
    await js(`window.fixture.endTwo()`);
    assert.ok((await js(`window.fixture.events`)).includes('trigger:newSession'));

    await js(`window.fixture.gestures.setEnabled(false)`);
    const beforeDisabled = (await js(`window.fixture.events`)).length;
    await js(`window.fixture.startTwo('#surface', [120, 240], [200, 240])`);
    await js(`window.fixture.moveTwo([120, 100], [200, 100])`);
    await js(`window.fixture.endTwo()`);
    assert.equal((await js(`window.fixture.events`)).length, beforeDisabled);

    await js(`window.fixture.stopGestures()`);
  },
  {
    middleware: (req, res, next) => {
      if (req.url?.startsWith('/api/providers')) {
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify({ items: [] }));
        return;
      }
      if (req.url?.startsWith('/api/sessions/s1/blobs')) {
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify({ items: [], folders: [], next: null }));
        return;
      }
      if (req.url?.startsWith('/api/conversations')) {
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify({ items: [], next: null }));
        return;
      }
      if (req.url?.startsWith('/api/folders')) {
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify([]));
        return;
      }
      next();
    },
  },
);
console.log(
  'Touch gestures: live drag preview, retract-on-cancel, pull-back cancel, mid-spring catch, post-commit focus and disable passed',
);
