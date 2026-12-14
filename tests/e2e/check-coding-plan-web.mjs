// Real production Web proxy and feature-gated Core; the Python harness owns local MCP traces.
import assert from 'node:assert/strict';
import { browserSession } from '../frontend/browserFixture.mjs';
import { writeScreenshot } from '../artifacts.mjs';

const [base, mode] = process.argv.slice(2);
const diagnostics = mode === 'diagnostics';
assert.equal(new URL(base).hostname, '127.0.0.1');
await browserSession(undefined, async ({ send, js, until, click, exceptions }) => {
  await send('Emulation.setDeviceMetricsOverride', { width: 1180, height: 900, deviceScaleFactor: 1, mobile: false });
  const request = async (label, call, method) => {
    // Capture the real same-origin JSON response, including the normalized DTO, not only a toast.
    await js(`(() => {
      if (!window.codingResponses) {
        window.codingResponses = {};
        const nativeFetch = window.fetch;
        window.fetch = async (...args) => {
          const response = await nativeFetch(...args);
          const path = new URL(response.url).pathname;
          if (path.endsWith('/check')) {
            window.codingResponses[path] = {status: response.status, body: await response.clone().json()};
          }
          return response;
        };
      }
    })()`);
    await call();
    await until(`!!window.codingResponses[${JSON.stringify(method)}]`, label);
    return js(`window.codingResponses[${JSON.stringify(method)}]`);
  };
  for (const kind of ['search', 'fetch']) {
    await send('Page.navigate', { url: `${base}/#/settings?section=extensions&tool=${kind}` });
    await until('!!document.querySelector(".extension-tools-settings .provider-add")', `${kind} settings ready`);
    if (!diagnostics) {
      for (const [prefix, id] of [['zhipu', 'cn-account'], ['zai', 'global-account']]) {
        const preset = `${prefix}_coding_${kind}`;
        const row = `[data-choice-key="${preset}:${id}"]`;
        await click('.extension-tools-settings .provider-add');
        await until(`!!document.querySelector(${JSON.stringify(row)})`, `${preset} from live catalog`);
        assert.equal(await js(`document.querySelector('[data-choice-key^="${preset}:"][data-choice-key$="rest-account"]') === null`), true);
        assert.equal(await js(`document.querySelector('[data-choice-key^="${preset}:"][data-choice-key$="${id === 'cn-account' ? 'global-account' : 'cn-account'}"]') === null`), true);
        await click(row);
        await click('.picker-dialog-actions .primary');
        await until('!document.querySelector(".picker-dialog")', 'creation goes back to list');
      }
      await until(`(() => {
        const button = document.querySelector('.settings-footer .primary:not(:disabled)');
        if (!button) return false;
        const box = button.getBoundingClientRect();
        return button.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
      })()`, 'save button receives pointer after picker closes');
      await click('.settings-footer .primary');
      await until('!document.querySelector(".settings-footer")', `${kind} settings saved`);
    }
    for (const [prefix, region, account] of [['zhipu', 'cn', 'CN Synthetic'], ['zai', 'global', 'Global Synthetic']]) {
      if (diagnostics && (kind === 'search' ? region !== 'cn' : region !== 'global')) continue;
      const preset = `${prefix}_coding_${kind}`;
      const find = `Array.from(document.querySelectorAll('.settings-item-heading')).find(node=>node.textContent.includes(${JSON.stringify(account)}))`;
      await until(`!!(${find})`, `${preset} bound to ${account}`);
      await js(`(${find}).dataset.codingTarget = ${JSON.stringify(prefix)}`);
      const button = `[data-coding-target="${prefix}"] .settings-item-actions button[aria-label^="Test"], [data-coding-target="${prefix}"] .settings-item-actions button[aria-label^="测试"]`;
      const result = await request(`${preset} check`, () => click(button), `/api/${kind}/providers/${preset}/check`);
      if (diagnostics) {
        const [code, stage, reason, copy] = kind === 'search'
          ? ['upstream.malformed', 'tools_list', 'tool_not_found', '没有.*找到|The required tool was not found']
          : ['fetch.check_failed', 'result_decode', 'nested_text_not_json', '无法读取其内容|content could not be read'];
        assert.equal(result.status, 400, JSON.stringify(result.body));
        assert.equal(result.body.error.code, code);
        assert.deepEqual(result.body.error.details.mcp_read, { stage, reason });
        await until(`new RegExp(${JSON.stringify(copy)}).test(document.querySelector('.error-dialog-message')?.textContent ?? '')`, `localized ${stage} message`);
        assert.equal(await js(`!!document.querySelector('.error-dialog-original')`), false);
        assert.doesNotMatch(await js(`document.querySelector('.error-dialog').textContent`), /fixture-coding-plan-only-|Unsupported arbitrary prose|\/api\/mcp/);
        await writeScreenshot(send, `coding-plan-${kind}-${stage}.png`);
        await click('.error-dialog .primary');
        await until(`!document.querySelector('.error-dialog')`, 'error acknowledged');
      } else {
        assert.equal(result.status, 200, JSON.stringify(result.body));
        if (kind === 'search') assert.equal(result.body.results[0].title, region === 'cn' ? 'Synthetic search hit' : 'global synthetic hit');
        else {
          assert.equal(result.body.title, region === 'cn' ? 'Synthetic reader' : 'global synthetic page');
          assert.match(result.body.content, /^Synthetic reader text for cursor testing\./);
        }
      }
    }
    if (!diagnostics) await writeScreenshot(send, `coding-plan-${kind}-settings.png`);
  }
  assert.deepEqual(exceptions, []);
  console.log(diagnostics
    ? 'Production Web: discovery and result decoding failures use localized, safe error dialogs.'
    : 'Production Web: saved opt-in additions; normalized search/fetch checks for both regions passed.');
});
