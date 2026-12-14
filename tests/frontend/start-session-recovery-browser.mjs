import assert from "node:assert/strict";
import { browserFixture } from "./browserFixture.mjs";

const html = `<!doctype html><meta charset="utf-8"><main id="app"></main><script type="module">
import { createApp, h, KeepAlive } from 'vue';
import { createRouter, createMemoryHistory } from 'vue-router';
import { TooltipProvider } from 'reka-ui';
import StartChat from '/src/features/sessions/StartChat.vue';
import ToastHost from '/src/ui/components/ToastHost.vue';
import { registerBrowserPlatform } from '/src/platform/browser/index.ts';
import { applyTokens } from '/src/ui/applyTokens.ts';
import '/src/styles/tokens.css';
import '/src/styles/base.css';
import '/src/styles/components.css';
import '/src/styles/features.css';

registerBrowserPlatform({ namespace: 'start-session-recovery', version: 1 });
applyTokens();
window.fixture = { creates: [], checks: [] };
window.fetch = async (input, options = {}) => {
  const path = new URL(String(input), location.href).pathname;
  if (path.endsWith('/defaults')) return Response.json({ defaults: { cwd: '/tmp', provider: 'mock', model: 'mock' }, session_config: {} });
  if (path.endsWith('/providers')) return Response.json({ items: [{ id: 'mock', enabled: true, models: { mock: {} } }] });
  if (path.endsWith('/sessions') && options.method === 'POST') {
    fixture.creates.push(JSON.parse(options.body));
    return new Promise(resolve => fixture.fail = () => resolve(Response.json({ title: 'Gateway unavailable' }, { status: 502 })));
  }
  if (path.endsWith('/sessions/' + fixture.creates[0]?.first_input.request_id)) {
    fixture.checks.push(path);
    return Response.json({ error: { code: 'session.not_found', message: 'Fixture session missing' } }, { status: 404 });
  }
  return Response.json({ items: [], next: null });
};

const empty = { render: () => null };
const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/new', name: 'new-chat', component: empty }, { path: '/settings', component: empty }] });
await router.push('/new');
createApp({ render: () => h(TooltipProvider, {}, { default: () => [h(KeepAlive, {}, { default: () => h(StartChat) }), h(ToastHost)] }) }).use(router).mount('#app');
</script>`;

await browserFixture(html, async ({ click, js, send, until }) => {
  const editor = ".start-chat .composer-input";
  const draft = "Keep this draft";
  await until(
    `document.querySelector('${editor}')?.isContentEditable`,
    "composer is ready",
  );
  await click(editor);
  await send("Input.insertText", { text: draft });
  await until(
    '!document.querySelector(".send-btn")?.disabled',
    "the first message can be sent",
  );
  await click(".send-btn");
  await until(
    'fixture.creates.length === 1 && document.querySelector(".start-preview .entry.user .bubble")',
    "first message uses the regular bubble during creation",
  );
  await js("fixture.fail()");
  await until(
    'document.querySelector(".toast[data-tone=warning] .toast-actions")',
    "draft stays available after a lost response",
  );

  const choose = (label) =>
    js(
      `Array.from(document.querySelectorAll('.toast[data-tone=warning] .toast-actions button')).findLast(button=>button.textContent.trim()===${JSON.stringify(label)}).click()`,
    );
  await js('fixture.previousNotice = document.querySelector(".toast[data-tone=warning]")');
  await choose("核对送达状态");
  await until(
    'fixture.checks.length === 1 && Array.from(document.querySelectorAll(".toast[data-tone=warning]")).some(notice => notice !== fixture.previousNotice && notice.querySelector(".toast-actions")) && !fixture.previousNotice.isConnected',
    "missing session returns to usable recovery controls",
  );
  assert.equal(
    await js("fixture.creates.length"),
    1,
    "checking status does not retry the submission",
  );
  await js('fixture.previousNotice = document.querySelector(".toast[data-tone=warning]")');
  await choose("重试发送");
  await until(
    "fixture.creates.length === 2",
    "manual retry reaches the server",
  );
  assert.deepEqual(
    await js("fixture.creates[1]"),
    await js("fixture.creates[0]"),
  );
  await js("fixture.fail()");
  await until(
    'Array.from(document.querySelectorAll(".toast[data-tone=warning]")).some(notice => notice !== fixture.previousNotice && notice.querySelector(".toast-actions")) && !fixture.previousNotice.isConnected',
    "failed retry retains the draft",
  );
  await choose("退回输入框");
  await until(
    `document.querySelector('${editor}')?.isContentEditable && document.querySelector('${editor}').textContent === ${JSON.stringify(draft)}`,
    "original draft returns to the composer",
  );
  console.log(
    "First message preview, missing session check, manual retry and draft recovery passed",
  );
});
