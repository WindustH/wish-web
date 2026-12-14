import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { browserFixture } from "./browserFixture.mjs";

// Exercise the real composers, recovery notices and SSE handling with an isolated API.
// The test controls upload and POST replies separately: an upload is not a send receipt.
const fileName = "draft-attachment.txt";
const fileContents = "Attachment bytes retained across a refusal.\n";
const blobId = createHash("sha256").update(fileContents).digest("hex");
const html = `<!doctype html><html data-theme="dark"><meta name="viewport" content="width=device-width, initial-scale=1"><style>.saved-chat { min-height: 100dvh; display: flex; flex-direction: column; justify-content: flex-end; }</style><div id="app"></div><script type="module">
import { createApp, h, KeepAlive, ref } from 'vue';
import { createRouter, createMemoryHistory } from 'vue-router';
import { TooltipProvider } from 'reka-ui';
import { registerBrowserPlatform } from '/src/platform/browser/index.ts';
import { useIsMobile } from '/src/ui/composables/useMedia.ts';
import { applyTokens } from '/src/ui/applyTokens.ts';
import { createBackLayers, setBackLayers } from '/src/ui/backLayers.ts';
import { i18n } from '/src/core/i18n/index.ts';
import { chat } from '/src/core/state/chatSlice.ts';
import { sync } from '/src/core/state/syncSlice.ts';
import { installBackgroundNotify } from '/src/domain/chat/notify.ts';
import { installProviderUnavailableReports } from '/src/domain/chat/providerUnavailable.ts';
import StartChat from '/src/features/sessions/StartChat.vue';
import Composer from '/src/domain/chat/Composer.vue';
import QueueDock from '/src/features/sessions/QueueDock.vue';
import ErrorDialogHost from '/src/ui/components/ErrorDialogHost.vue';
import ToastHost from '/src/ui/components/ToastHost.vue';
import '/src/styles/tokens.css'; import '/src/styles/base.css'; import '/src/styles/layout.css';
import '/src/styles/components.css'; import '/src/styles/features.css';
registerBrowserPlatform({ namespace: 'send-provider-fixture', version: 1 });
setBackLayers(createBackLayers(window)); applyTokens();
const empty = { render: () => null };
const router = createRouter({ history: createMemoryHistory(), routes: [
  { path: '/new', name: 'new-chat', component: empty }, { path: '/s/:id', name: 'chat', component: empty },
] });
await router.push('/new');
const streams = new Map(), queue = [];
const f = window.fixture = {
  router, i18n, chat, catalog: 'present', uploads: [], posts: [], checks: 0, runs: 0, unexpectedWrites: [],
};
const code = 'session.provider_unavailable', noise = 'Raw provider diagnostic /private/provider/config';
const fail = (status, errorCode = code) => Response.json({ error: { code: errorCode, message: noise, details: {} } }, { status });
const ending = { type: 'operation_failed', error_code: code, error: noise, error_details: null };
const defaults = { cwd: '/tmp', provider: 'mock', model: 'static' };
const snapshot = (id = 'saved') => ({ session: { id, name: 'Saved', revision: 1, provider: 'mock' },
  status: { config: { model: 'static' }, phase: 'Idle', running: false, queue_head: 0, queue_count: queue.length } });
const push = (path, data) => streams.get(path)?.enqueue(new TextEncoder().encode('data: ' + JSON.stringify(data) + '\\n\\n'));
f.both = (id = 'saved') => {
  push('/events', { type: 'session_failed', id, name: 'Saved', ending });
  if (id === 'saved') push('/sessions/saved/events', ending);
};
f.snapshot = (lastOperation) => push('/sessions/saved/events', { type: 'snapshot',
  data: { ...snapshot(), status: { ...snapshot().status, last_operation: lastOperation } }, live_events: [] });
f.replayFailure = () => { f.snapshot(ending); f.both(); };
f.ready = () => streams.has('/events') && streams.has('/sessions/saved/events');
const hold = (key) => new Promise((resolve) => {
  // A duplicate is still recorded in the fetch log; don't overwrite the original reply gate.
  if (!f[key]) f[key] = (result) => { delete f[key]; resolve(result); };
});
const nativeFetch = window.fetch;
window.fetch = async (input, options = {}) => {
  const url = new URL(String(input), location.href);
  if (url.origin !== location.origin) throw new Error('Unexpected non-fixture request');
  if (!url.pathname.startsWith('/api/')) return nativeFetch(input, options);
  const path = url.pathname.slice(4), method = options.method ?? 'GET';
  if (path.endsWith('/events')) return new Response(new ReadableStream({ start(controller) {
    streams.set(path, controller);
    options.signal?.addEventListener('abort', () => {
      if (streams.get(path) === controller) streams.delete(path);
      controller.close();
    }, { once: true });
    if (path === '/events') push(path, { type: 'snapshot', session_failures: true }); else f.snapshot();
  } }), { headers: { 'content-type': 'text/event-stream' } });
  if (path === '/defaults') return Response.json({ defaults, session_config: {} });
  if (path === '/config') return Response.json({ config: { defaults } });
  if (path === '/providers') {
    if (f.catalog === 'offline') return fail(503, 'server.internal');
    return Response.json({ items: f.catalog === 'missing' ? [] : [
      { id: 'mock', enabled: f.catalog !== 'disabled', preset: 'custom', models: { static: {} } },
    ] });
  }
  if (path === '/version') return Response.json({ name: 'wish', api_contract: 5 });
  if (method === 'POST' && path.endsWith('/blobs')) {
    const bytes = new Uint8Array(await new Response(options.body).arrayBuffer());
    f.uploads.push({ path, name: url.searchParams.get('name'), bytes: new TextDecoder().decode(bytes) });
    if (f.holdUpload && await hold('uploadReply') === 'fail') return fail(413, 'request.invalid');
    return Response.json({ id: '${blobId}', byte_count: bytes.length, mime_type: 'text/plain' });
  }
  if (method === 'POST' && (path === '/sessions' || path === '/sessions/saved/input')) {
    const body = JSON.parse(options.body);
    f.posts.push({ path, body });
    const result = await hold('postReply');
    if (result === 'refuse') return fail(path === '/sessions' ? 404 : 409);
    if (result === 'not-found') return fail(404, 'request.not_found');
    if (result === 'unknown') return path === '/sessions' ? fail(504, 'upstream.timeout') : fail(409, 'operation.outcome_unknown');
    if (path === '/sessions') return Response.json({ ...snapshot('created'), first_input_entry: 12 }, { status: 201 });
    queue.push(body);
    // A run may fail before the acceptance response lands. This still owns a durable input.
    f.both();
    return Response.json({ entry: 12, first_user_message: false, request_id: body.request_id }, { status: 202 });
  }
  if (path === '/sessions/saved/run' && method === 'POST') {
    f.runs++; queue.length = 0;
    push('/sessions/saved/events', { type: 'session_event', event: { TurnStarted: {} } });
    push('/sessions/saved/events', { type: 'operation_finished', outcome: 'Completed' });
    return Response.json({});
  }
  if (path === '/sessions/created/generate-name' && method === 'POST') return Response.json({ name: 'Created', revision: 1 });
  if (path === '/sessions/created' && method === 'PATCH') return Response.json(snapshot('created'));
  if (path === '/sessions/saved') return Response.json(snapshot());
  if (path === '/sessions/' + f.posts.findLast(p => p.path === '/sessions')?.body.first_input.request_id) {
    f.checks++;
    return fail(404, 'session.not_found');
  }
  if (path === '/sessions/saved/queue') { f.checks++; return Response.json({ items: queue.map(() => 12), next: null }); }
  if (path === '/sessions/saved/entries') return Response.json({ items: queue.map(input => ({
    input_mode: input.mode,
    message: { User: { content: [{ Text: { text: input.text } }], metadata: {
      input_request_id: input.request_id, attachments: input.attachments,
    } } },
  })), next: null });
  if (method !== 'GET' || path.startsWith('/providers/')) f.unexpectedWrites.push({ path, method });
  return Response.json({ items: [], next: null });
};
const viewing = ref(false);
f.openSaved = async () => { await router.push('/s/saved'); await chat.open('saved'); viewing.value = true; };
f.openNew = async () => { viewing.value = false; chat.close(); await router.push('/new'); };
installProviderUnavailableReports();
// The router may be overlaid by settings while the active foreground stream still owns the failure.
installBackgroundNotify(() => false, undefined, id => chat.sessionId.value === id);
sync.start();
const Saved = { setup() {
  const mobile = useIsMobile();
  return () => h('main', { class: 'saved-chat' }, h(Composer, { owner: 'saved', mobile: mobile.value }, {
    tools: () => h(QueueDock, { items: chat.deliveries.value, refill: () => {} }),
  }));
} };
createApp({ render: () => h(TooltipProvider, {}, () => [
  h(KeepAlive, {}, () => viewing.value ? h(Saved) : h(StartChat)), h(ErrorDialogHost), h(ToastHost),
]) }).use(router).mount('#app');
</script></html>`;

await browserFixture(html, async ({ send, js, until, click }) => {
  const q = (selector) => `document.querySelector(${JSON.stringify(selector)})`;
  const providerCopy = /当前提供商不可用|The current provider is unavailable/;
  const returnCopy = /退回输入框|Return to composer/;
  const checkCopy = /核对送达状态|Check delivery/;
  const unknownCopy = /暂时无法确认是否送达|Delivery could not be confirmed/;
  const toastMatching = (regex, scope = ".toast") =>
    `Array.from(document.querySelectorAll(${JSON.stringify(scope)})).find(e => ${regex}.test(e.textContent))`;
  const dismiss = async (selector) => {
    await click(`${selector} .toast-close`);
    await until(`!${q(selector)}`, "toast closes");
  };
  const nextPaint = () =>
    js(
      "new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))",
    );
  const postCount = () => js("fixture.posts.length");
  const chooseRecovery = (surface, label) =>
    js(`Array.from(document.querySelectorAll(${JSON.stringify(surface + " button")}))
    .find(e => ${label}.test(e.textContent)).click()`);

  for (const width of [1100, 390]) {
    await send("Emulation.setDeviceMetricsOverride", {
      width,
      height: 844,
      deviceScaleFactor: 1,
      mobile: width < 900,
    });
    await send("Emulation.setTouchEmulationEnabled", { enabled: width < 900 });
    const zh = width === 390;
    const draftKept = zh ? /发送失败，草稿已保留/ : /Send failed — draft kept/;
    const providerDetail = zh
      ? /当前提供商不可用/
      : /The current provider is unavailable/;
    await js(`fixture.i18n.setLocale('${zh ? "zh" : "en"}')`);
    for (const target of ["new", "saved"]) {
      const isNew = target === "new";
      await js(`fixture.${isNew ? "openNew" : "openSaved"}()`);
      const composer = `${isNew ? ".start-chat" : ".saved-chat"} .composer`;
      const editor = `${composer} .composer-input`;
      const sendButton = `${composer} .send-btn`;
      const draft = `My ${target} draft at ${width}`;
      const file = `${composer} .inline-attachment-token`;
      const chip = `${composer} .composer-delivery-chip`;
      const recovery = ".pending-message[data-state=failed]";
      const enabled = `${q(sendButton)} && !${q(sendButton)}.disabled`;
      const onScreen = `${q(editor)}?.isContentEditable && ${q(editor)}.getBoundingClientRect().width > 0`;
      const readDraft = () =>
        js(`({ text: ${q(editor)}.textContent,
        files: Array.from(document.querySelectorAll(${JSON.stringify(file)}), el => el.textContent),
        queued: !!${q(chip)} })`);
      await until(onScreen, `${target} composer opens`);
      if (isNew) {
        await until(
          `${q(".start-chat .model-chip")}?.textContent.toLowerCase().includes("static")`,
          "selected model loaded",
        );
      } else {
        await until("fixture.ready()", "both SSE subscriptions open");
        // Same draft mode as editing a queued delivery, without an unrelated queue mutation.
        await js("fixture.chat.setDraftInputMode('saved', 'queue')");
      }
      await click(editor);
      await send("Input.insertText", { text: draft });
      await js(`(() => {
        const data = new DataTransfer();
        data.items.add(new File([${JSON.stringify(fileContents)}], ${JSON.stringify(fileName)}, { type: 'text/plain' }));
        ${q(editor)}.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
      })()`);
      await until(
        `${q(file)}?.textContent === ${JSON.stringify(fileName)} && ${enabled}`,
        "draft and attachment can be sent",
      );
      let original = await readDraft();
      assert.ok(original.text.includes(draft));
      assert.deepEqual(original.files, [fileName]);
      assert.equal(original.queued, !isNew);

      const assertHeld = async (phase) => {
        assert.deepEqual(
          await readDraft(),
          original,
          `${target} draft is retained while waiting for ${phase}`,
        );
        assert.equal(
          await js(`${q(sendButton)}.disabled`),
          true,
          `send is disabled while waiting for ${phase}`,
        );
        await js(`${q(sendButton)}.click()`); // a second send must not start another submission
        await nextPaint();
        assert.equal(
          await js(
            `!!${toastMatching(draftKept, ".toast:not(.toast-leave-active)")}`,
          ),
          false,
          `no refusal before the ${phase} reply`,
        );
      };
      const sendAndWait = async ({ failUpload = false } = {}) => {
        const posts = await postCount(),
          uploads = await js("fixture.uploads.length");
        await js("fixture.holdUpload = true");
        await click(sendButton);
        await until(
          "!!fixture.uploadReply",
          `${target} file upload is pending`,
        );
        await assertHeld("upload");
        assert.equal(
          await postCount(),
          posts,
          "no input POST before upload completes",
        );
        const upload = await js("fixture.uploads.at(-1)");
        assert.equal(upload.name, fileName);
        assert.equal(upload.bytes, fileContents);
        if (isNew)
          assert.match(upload.path, /^\/session-drafts\/[^/]+\/blobs$/);
        else assert.equal(upload.path, "/sessions/saved/blobs");
        await js(`fixture.uploadReply('${failUpload ? "fail" : "ok"}')`);
        if (failUpload) return posts;
        await until("!!fixture.postReply", `${target} input POST is pending`);
        await assertHeld("server acceptance");
        assert.equal(
          await postCount(),
          posts + 1,
          "only one POST while waiting for acceptance",
        );
        assert.equal(
          await js("fixture.uploads.length"),
          uploads + 1,
          "only one upload while waiting",
        );
        const submission = await js("fixture.posts.at(-1)");
        assert.equal(
          submission.path,
          isNew ? "/sessions" : "/sessions/saved/input",
        );
        const input = isNew ? submission.body.first_input : submission.body;
        assert.ok(input.text.includes(draft));
        assert.equal(input.mode, original.queued ? "queue" : undefined);
        assert.equal(input.attachments.length, 1);
        assert.equal(input.attachments[0].name, fileName);
        assert.equal(input.attachments[0].id, blobId);
        if (isNew)
          assert.equal(
            upload.path,
            `/session-drafts/${input.request_id}/blobs`,
          );
        return posts + 1;
      };
      const assertRefusal = async (copy, expectedPosts) => {
        const notice = ".toast";
        await until(
          `${toastMatching(copy, notice)} && ${onScreen} && ${enabled}`,
          `${target} refusal leaves an editable draft`,
        );
        const text = await js(`${toastMatching(copy, notice)}.textContent`);
        assert.match(text, draftKept);
        assert.doesNotMatch(
          text,
          /Raw provider diagnostic|private\/provider|仍在队列|still queued/,
        );
        if (copy !== providerDetail) assert.doesNotMatch(text, providerCopy);
        assert.equal(
          await js(`!!${q(".error-dialog")}`),
          false,
          "send refusal is not modal",
        );
        assert.equal(
          await js(`!!${q(recovery)}`),
          false,
          "definite refusal is not an outbox failure",
        );
        assert.equal(
          await js(
            `${toastMatching(copy, notice)}.querySelector('.toast-actions') === null`,
          ),
          true,
          "no Return to composer action when the draft never left",
        );
        assert.deepEqual(
          await readDraft(),
          original,
          "the original draft remains before the notice closes",
        );
        await dismiss(notice);
        assert.deepEqual(
          await readDraft(),
          original,
          "closing the notice cannot lose, restore, or duplicate any draft content",
        );
        assert.equal(
          await postCount(),
          expectedPosts,
          "closing the refusal never reposts",
        );
      };

      const beforeUploadFailure = await sendAndWait({ failUpload: true });
      await assertRefusal(
        zh ? /请求参数无效/ : /Check the request and try again/,
        beforeUploadFailure,
      );
      const refused = await sendAndWait();
      await js("fixture.postReply('refuse')");
      await assertRefusal(providerDetail, refused);
      if (isNew) {
        await js("fixture.holdUpload = false");
        for (const catalog of ["missing", "disabled"]) {
          await js(`fixture.catalog = '${catalog}'`);
          await click(sendButton);
          await assertRefusal(providerDetail, refused);
        }
        await js("fixture.catalog = 'offline'");
        await click(sendButton);
        await assertRefusal(
          zh
            ? /服务器未能完成请求/
            : /The server could not complete the request/,
          refused,
        );
        await js("fixture.catalog = 'present'");
      }
      const notFound = await sendAndWait();
      await js("fixture.postReply('not-found')");
      await assertRefusal(
        zh ? /请求的内容不存在/ : /The requested item was not found/,
        notFound,
      );
      if (!isNew) {
        // A normally sent input can be resumed via Continue if its run fails after acceptance.
        await click(`${chip} button`);
        original = { ...original, queued: false };
        assert.deepEqual(await readDraft(), original);
      }

      const unknown = await sendAndWait();
      await js("fixture.postReply('unknown')");
      const warning = ".toast[data-tone=warning]";
      await until(
        `${toastMatching(unknownCopy, warning)} && !${q(editor)}.textContent.trim() && !${q(file)}`,
        `${target} unknown receipt moves the draft into recovery, not back into send`,
      );
      assert.match(await js(`${q(warning)}.textContent`), checkCopy);
      assert.equal(
        await postCount(),
        unknown,
        "unknown receipt does not auto-repost",
      );
      await dismiss(warning);
      await until(
        `!!${q(recovery)} && ${q(recovery)}.textContent.includes(${JSON.stringify(draft)})`,
        "closing the unknown notice leaves inline recovery",
      );
      assert.ok(
        (await js(`${q(recovery)}.textContent`)).includes(fileName),
        "recovery still owns the attachment",
      );
      const checks = await js("fixture.checks");
      await chooseRecovery(recovery, checkCopy);
      await until(
        `fixture.checks > ${checks}`,
        "checking an unknown receipt reads server state",
      );
      assert.equal(
        await postCount(),
        unknown,
        "checking delivery does not repost",
      );
      // After a check, recovery may re-open a notice with the new result.
      await until(
        `${toastMatching(returnCopy, ".toast")} || ${q(recovery + " .pending-actions button:not(:disabled)")}`,
        "unknown receipt remains recoverable",
      );
      const actions = (await js(`!!${toastMatching(returnCopy, ".toast")}`))
        ? warning
        : recovery;
      await chooseRecovery(actions, returnCopy);
      await until(
        `${onScreen} && ${enabled}`,
        "explicitly returning the draft enables a new send",
      );
      assert.deepEqual(
        await readDraft(),
        original,
        "outbox return restores the exact text and attachment",
      );
      assert.equal(
        await postCount(),
        unknown,
        "returning the draft is not a send",
      );

      const accepted = await sendAndWait();
      await js("fixture.postReply('accept')");
      if (isNew) {
        await until(
          "fixture.router.currentRoute.value.path === '/s/created'",
          "new session is entered after acceptance",
        );
      } else {
        const run = /无需重新发送|no need to resend/;
        await until(
          `${toastMatching(run)} && fixture.chat.deliveries.value.length === 1 && !fixture.chat.pendingMessages.value.some(item => item.owner === 'saved')`,
          "durable queue replaces the preview even if the run fails before the receipt arrives",
        );
        assert.equal(
          await js("document.querySelectorAll('.toast').length"),
          1,
          "foreground and background don't duplicate the notice",
        );
        await dismiss(".toast");
        await js(
          "fixture.beforeReplay = fixture.chat.stream.value; fixture.replayFailure()",
        );
        await until(
          `fixture.chat.stream.value !== fixture.beforeReplay && fixture.chat.stream.value.error?.code === 'session.provider_unavailable'`,
          "the replayed session failure was processed",
        );
        assert.equal(
          await js(`!!${q(".toast")}`),
          false,
          "replayed failure does not repeat the dismissed notice",
        );
        await click(".composer-queue");
        await until(
          `!!${q(".queue-continue")}`,
          "durable queue has a Continue action",
        );
        assert.ok(
          (await js(`${q(".queue-bubble")}.textContent`)).includes(draft),
        );
        const beforeRun = await js("fixture.runs");
        await click(".queue-continue");
        await until(
          `fixture.runs === ${beforeRun + 1} && fixture.chat.deliveries.value.length === 0`,
          "explicit Continue invokes run",
        );
      }
      await until(
        `!${q(editor)}.textContent.trim() && !${q(file)} && !${q(chip)}`,
        "acceptance clears the submitted draft",
      );
      assert.equal(
        await postCount(),
        accepted,
        "acceptance or Continue must not repost an input",
      );
    }
  }
  await js("fixture.both('elsewhere')");
  await until(
    `${toastMatching(providerCopy)}`,
    "other sessions retain their background failure notice",
  );
  assert.deepEqual(
    await js("fixture.unexpectedWrites"),
    [],
    "all writes are accounted for by the offline fixture",
  );
  console.log(
    "New and existing drafts: gated uploads and receipts, definite refusals, unknown recovery without repost, and accepted queue at desktop/en and mobile/zh.",
  );
});
