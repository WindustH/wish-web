import assert from 'node:assert/strict';
import { browserSession } from '../frontend/browserFixture.mjs';

const [base, session] = process.argv.slice(2);
// The panel list is now in the tab launcher, not the retired sidebar title menu.
for (const width of [1440, 390]) {
  await browserSession(null, async ({ send, js, until, click }) => {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 900 });
    await send('Page.navigate', { url: `${base}/#/s/${session}` });
    await until('!!document.querySelector("[data-sidebar-toggle]")', 'session ready');
    await click('[data-sidebar-toggle]');
    const button = '#session-sidebar :is([aria-label="新建标签页"], [aria-label="New tab"])';
    await until(`!!document.querySelector('${button}')`, 'tab launcher mounts');
    if (!await js('!!document.querySelector(".launcher-row")')) await click(button);
    await until('document.querySelectorAll(".launcher-row").length>2', 'sidebar destinations');
    const names = await js('[...document.querySelectorAll(".launcher-row-title")].map(el=>el.textContent.trim())');
    assert.ok(names.some(name => /^(库|Library)$/.test(name)), JSON.stringify(names));
    assert.ok(!names.some(name => /^(浏览器|Browser)$/.test(name)), JSON.stringify(names));
  });
}
