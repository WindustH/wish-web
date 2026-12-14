// Use the browser input pipeline, not DOM-dispatched PointerEvents: the latter cannot
// exercise WebKit's default-action arbitration or reveal an occluded hit target.
import assert from 'node:assert/strict';
export async function checkDrawerTouch(p, engine, capture) {
  // Playwright exposes taps publicly but not multi-point drags. Its pinned local WebKit
  // driver accepts this input command on the page proxy; Chromium exposes it through CDP.
  const session =
    engine === 'webkit' ? p._connection.toImpl(p).delegate._pageProxySession : await p.context().newCDPSession(p);
  const send = (type, x, y) =>
    session.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: type === 'touchEnd' && engine === 'chromium' ? [] : [{ x: Math.round(x), y: Math.round(y), id: 1 }],
    });
  async function drag(x, y, dx, dy) {
    await send('touchStart', x, y);
    for (let n = 1; n <= 8; n++) {
      await send('touchMove', x + (n * dx) / 8, y + (n * dy) / 8);
      await p.waitForTimeout(20);
    }
    await send('touchEnd', x + dx, y + dy);
  }
  const state = (open) =>
    p.waitForFunction(
      (open) => {
        const offset = new DOMMatrixReadOnly(getComputedStyle(document.querySelector('.chatlog-content')).transform)
          .m41;
        return (
          !document.querySelector('.rail-settling,.rail-gesture') &&
          document.querySelector('.rail-clip').hasAttribute('aria-hidden') !== open &&
          Math.abs(offset - (open ? 44 : 0)) < 0.1
        );
      },
      open,
      { timeout: 3500 },
    );
  const hit = () => {
    const pane = document.querySelector('.chatlog').getBoundingClientRect();
    for (const node of document.querySelectorAll('.history-rail-node')) {
      const r = node.getBoundingClientRect(),
        x = r.left + r.width / 2,
        y = r.top + r.height / 2;
      if (r.top < pane.top + 20 || r.bottom > pane.bottom - 20 || r.left < pane.left || r.right > pane.left + 44)
        continue;
      if (document.elementFromPoint(x, y)?.closest('.history-rail-node') === node)
        return { x, y, offset: x - pane.left };
    }
    return null;
  };
  const results = [];
  for (const [w, h, squeezed] of [
    [820, 1180, true],
    [834, 1180, true],
    [430, 844, false],
    [390, 844, false],
  ]) {
    await p.setViewportSize({ width: w, height: h });
    // Replicate the space reserved by both sidebars without resizing the viewport.
    await p.evaluate((s) => {
      fixture.split.value = s;
      fixture.width.value = 0;
    }, squeezed);
    await p.waitForSelector('.rail-drawer .rail-clip.hidden', { state: 'attached' });
    await state(false);
    assert.equal(await p.locator('.rail-drawer-toggle').count(), 0);
    if (w === 390) await capture('phone-390x844-closed');
    const box = await p.locator('.chatlog').boundingBox();
    const x = box.x + box.width / 2,
      y = box.y + box.height / 2;
    assert.equal(await p.locator('.chatlog').evaluate((el) => getComputedStyle(el).touchAction), 'pan-y');
    await p.evaluate(() => {
      window.pointerTrace = [];
      const log = (e) => pointerTrace.push([e.type, e.isTrusted, e.defaultPrevented]);
      if (!window.traceInstalled) {
        for (const k of ['pointerdown', 'pointermove', 'pointercancel', 'pointerup']) window.addEventListener(k, log);
        window.traceInstalled = true;
      }
    });
    await drag(x, y, 100, 2);
    await state(true);
    const trace = await p.evaluate(() => pointerTrace);
    assert.ok(trace.some(([k, trusted]) => k === 'pointerup' && trusted));
    assert.ok(!trace.some(([k]) => k === 'pointercancel'));
    await p.waitForFunction(hit);
    const point = await p.evaluate(hit);
    if (w === 390) await capture('phone-390x844-open');
    if (w === 820) await capture('ipad-split-820x1180-open');
    await p.touchscreen.tap(point.x, point.y);
    await p.locator('.process-detail').waitFor();
    await p.locator('.process-detail-heading button').last().tap();
    await p.locator('.process-detail').waitFor({ state: 'detached' });
    if (w === 820) {
      await p.evaluate(() => (fixture.session.value = 'another'));
      await state(true);
      await p.waitForFunction(hit);
    }
    await drag(x, y, -100, 1);
    await state(false);
    assert.equal(await p.evaluate(hit), null);
    await p.locator('.chatlog').evaluate((el) => (el.scrollTop = el.scrollHeight / 2));
    const top = await p.locator('.chatlog').evaluate((el) => el.scrollTop);
    await p.evaluate(() => (window.pointerTrace = []));
    await drag(x, y, 2, -110);
    assert.ok(
      !(await p.evaluate(() => pointerTrace)).some(([type, , prevented]) => type === 'pointermove' && prevented),
      'vertical pan is not consumed by the drawer',
    );
    // WPE's touch protocol delivers trusted pointer input but not OS kinetic scrolling.
    // Chromium also checks the actual native scroll offsets after the same gesture.
    if (engine === 'chromium')
      await p.waitForFunction((t) => document.querySelector('.chatlog').scrollTop > t + 15, top, { timeout: 3000 });
    await state(false);
    results.push({
      viewport: w,
      clientWidth: await p.locator('.chatlog').evaluate((el) => el.clientWidth),
      hit: point.offset,
    });
  }
  await p.evaluate(() => fixture.history('code'));
  const pre = p.locator('.chatlog pre').last();
  await pre.scrollIntoViewIfNeeded();
  assert.ok(await pre.evaluate((el) => el.scrollWidth > el.clientWidth && getComputedStyle(el).overflowX === 'auto'));
  const b = await pre.boundingBox();
  await pre.evaluate((el) => (el.scrollLeft = 80));
  await p.evaluate(() => (window.pointerTrace = []));
  await drag(b.x + b.width / 2, b.y + b.height / 2, 80, 0);
  assert.ok(
    !(await p.evaluate(() => pointerTrace)).some(([type, , prevented]) => type === 'pointermove' && prevented),
    'overflowing code keeps its pan',
  );

  await state(false);
  if (engine === 'chromium')
    await p.waitForFunction(() => document.querySelector('.chatlog pre').scrollLeft < 75, undefined, { timeout: 3000 });
  await p.evaluate(() => {
    fixture.history('all');
    fixture.session.value = 'fixture';
  });
  if (engine === 'chromium') await session.detach();
  return results;
}
