import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { browserSession } from "../frontend/browserFixture.mjs";
import { writeArtifact, writeScreenshot } from "../artifacts.mjs";
const [base, sid, dir, gate] = process.argv.slice(2);
assert.equal(new URL(base).hostname, "127.0.0.1");
const editor = ".composer-input",
  chip = ".composer-delivery-chip";
const queue = '.queue-mode[data-mode="queue"]';
const modeEntries = `Array.from(document.querySelectorAll('${queue} .queue-text')).map(e=>e.textContent.trim())`;
const q = (selector) => `document.querySelector(${JSON.stringify(selector)})`;
async function open(b) {
  await b.send("Emulation.setDeviceMetricsOverride", {
    width: 1100,
    height: 844,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await b.send("Page.addScriptToEvaluateOnNewDocument", {
    source: `(() => {
    const send=window.fetch.bind(window);
    window.__wire=[];
    window.fetch=(input,init)=>{const url=new URL(String(input),location.href);
      if(url.pathname===${JSON.stringify("/api/sessions/" + sid + "/input")} || url.pathname===${JSON.stringify("/api/sessions/" + sid + "/run")}){
        window.__wire.push({path:url.pathname,body:init?.body?JSON.parse(init.body):null});
      }return send(input,init);
    };
  })()`,
  });
  await b.send("Page.navigate", { url: base + "/#/s/" + sid });
  await b.until(`!!${q(editor)}`, "actual composer ready");
}
async function palette(b) {
  await b.js(`${q(editor)}.blur()`);
  await b.send("Input.dispatchKeyEvent", {
    type: "keyDown",
    code: "Semicolon",
    key: ":",
    text: ":",
    modifiers: 8,
  });
  await b.send("Input.dispatchKeyEvent", {
    type: "keyUp",
    code: "Semicolon",
    key: ":",
    modifiers: 8,
  });
  await b.until(
    `!!document.querySelector('[role=combobox][aria-controls="session-command-options"]')`,
    "normal keyboard opens command palette",
  );
  await b.send("Input.insertText", { text: "queue" });
  const name =
    '.launcher-row[role="option"]:has(.completion-name[title="queue"])';
  await b.until(`!!${q(name)}`, "type queue finds the genuine action");
  await b.send("Input.dispatchKeyEvent", {
    type: "keyDown",
    code: "Enter",
    key: "Enter",
    windowsVirtualKeyCode: 13,
  });
  await b.send("Input.dispatchKeyEvent", {
    type: "keyUp",
    code: "Enter",
    key: "Enter",
    windowsVirtualKeyCode: 13,
  });
  if (gate === "off") {
    await b.until(
      `document.querySelector('.command-feedback[role="alert"]')?.textContent.includes('此服务器不支持')`,
      "unsupported command is explained",
    );
  } else {
    await b.until(`!${q(name)}`, "command exits palette");
  }
}
async function populate(b, text) {
  await b.js(`${q(editor)}.focus()`);
  await b.send("Input.insertText", { text });
  await b.until(
    `${q(editor)}.textContent.trim()===${JSON.stringify(text)}`,
    "native editor text is entered",
  );
}
async function openBubble(b) {
  await b.until(`!!${q(".composer-queue")}`, "durable list available");
  if (!(await b.js(`!!${q(".queue-bubble")}`)))
    await b.click(".composer-queue");
  await b.until(
    `!!${q(queue)}`,
    "the same queue bubble shows its independent delivery group",
  );
}
const checkRows = (b, expected) =>
  b.until(
    `JSON.stringify(${modeEntries})===${JSON.stringify(JSON.stringify(expected))}`,
    "durable queued rows in exact order",
  );
await browserSession(undefined, async (b) => {
  await open(b);
  if (gate === "off") {
    await populate(b, "plain draft");
    await palette(b);
    assert.equal(
      await b.js(`!!${q(chip)}`),
      false,
      "unsupported server does not silently change the draft delivery mode",
    );
    assert.equal(await b.js(`${q(editor)}.textContent.trim()`), "plain draft");
    assert.equal(
      await b.js("__wire.length"),
      0,
      "no input nor run was sent by unsupported command",
    );
    await writeScreenshot(b.send, "queue-feature-disabled.png");
    return;
  }
  await b.until(`!!${q(".send-btn.stop")}`, "real held model run");
  await populate(b, "Q1");
  await b.js(
    `(() => {const e=${q(editor)},n=e.firstChild,s=getSelection(),r=document.createRange();r.setStart(n,0);r.setEnd(n,n.length);s.removeAllRanges();s.addRange(r);})()`,
  );
  await palette(b);
  await b.until(`!!${q(chip)}`, "queued delivery chip appears at the front");
  assert.equal(
    await b.js(`${q(editor)}.textContent`),
    "Q1",
    "mode chip is not serialized into the editor",
  );
  assert.equal(
    await b.js("getSelection().toString()"),
    "Q1",
    "draft selection survived opening/choosing the command",
  );
  await writeScreenshot(b.send, "queue-command-chip.png");
  const oldDocument = randomUUID();
  const oldLoader = (await b.send("Page.getFrameTree")).frameTree.frame
    .loaderId;
  await b.js(
    `document.documentElement.dataset.queueTestPreviousDocument = ${JSON.stringify(oldDocument)}`,
  );
  await b.send("Page.reload", {});
  const sendQueued = '.send-btn:not(.stop):enabled[aria-label="发送到队列"]';
  let reloadState;
  for (let attempt = 0; attempt < 100; attempt++) {
    const loader = (await b.send("Page.getFrameTree")).frameTree.frame.loaderId;
    if (loader && loader !== oldLoader) {
      try {
        reloadState = await b.js(`({
          newDocument: !!document.documentElement && document.documentElement.dataset.queueTestPreviousDocument !== ${JSON.stringify(oldDocument)},
          route: location.hash === ${JSON.stringify("#/s/" + sid)},
          loadedSession: [...document.querySelectorAll('.chatlog [data-seq] .entry.user')].some(e => e.textContent.trim() === 'R'),
          chip: !!${q(chip)},
          text: ${q(editor)}?.textContent === 'Q1',
          send: !!${q(sendQueued)}?.getBoundingClientRect().width,
          recorder: Array.isArray(window.__wire),
        })`);
        if (Object.values(reloadState).every(Boolean)) break;
      } catch (error) {
        // CDP can briefly have no execution context while the browser commits the new loader.
        if (
          !/Cannot find (?:default )?context|Execution context was destroyed|Inspected target navigated/i.test(
            error?.message ?? "",
          )
        )
          throw error;
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.ok(
    reloadState && Object.values(reloadState).every(Boolean),
    `new document has loaded the held session and enabled queued send with restored draft: ${JSON.stringify(reloadState)}`,
  );
  assert.equal(
    await b.js("__wire.length"),
    0,
    "an unsent draft does not submit on reload",
  );
  await b.click(sendQueued);
  await b.until(
    `!${q(chip)}`,
    "mode is per submitted draft, not a sticky preference",
  );
  for (const word of ["Q2", "Discard"]) {
    await populate(b, word);
    await palette(b);
    await b.until(`!!${q(chip)}`, "mode selected for this draft");
    await b.click(".send-btn");
    await b.until(`!${q(chip)}`, "mode cleared for next draft");
  }
  await populate(b, "Legacy steer");
  await palette(b);
  await b.until(`!!${q(chip)}`, "queued draft can opt out before sending");
  await b.click(".composer-delivery-clear");
  await b.until(
    `!${q(chip)} && ${q(editor)}.textContent==='Legacy steer'`,
    "removing the chip preserves text",
  );
  await b.click(".send-btn");
  await openBubble(b);
  await checkRows(b, ["Q1", "Q2", "Discard"]);
  const legacyRemove =
    '.queue-mode[data-mode="steer"] .queue-item:not(.queue-pending):has(.queue-text[data-hint="Legacy steer"]) button[aria-label="删除待发消息"]';
  await b.until(
    `!!${q(legacyRemove)} && !${q(legacyRemove)}.disabled`,
    "real steer and queue have separate sections of one bubble",
  );
  await writeScreenshot(b.send, "queue-command-mixed-groups.png");
  await b.click(legacyRemove);
  await b.until(
    `!${q('.queue-mode[data-mode="steer"]')}`,
    "only the steer group disappears",
  );
  const remove = `${queue} .queue-item:not(.queue-pending):has(.queue-text[data-hint="Discard"]) button[aria-label="删除待发消息"]`;
  await b.until(
    `!!${q(remove)} && !${q(remove)}.disabled`,
    "Discard is committed by Core before removal",
  );
  await b.click(remove);
  await checkRows(b, ["Q1", "Q2"]);
  await b.click(
    `${queue} .queue-item:not(.queue-pending):has(.queue-text[data-hint="Q2"]) button[aria-label="编辑待发消息"]`,
  );
  await b.until(
    `!!${q(chip)} && ${q(editor)}.textContent.trim()==='Q2'`,
    "cancel-first edit restores queued draft and mode",
  );
  await b.until(
    `!${q(".queue-bubble")}`,
    "edit closes durable list before resubmitting",
  );
  await b.click(".send-btn");
  await openBubble(b);
  await checkRows(b, ["Q1", "Q2"]);
  const requests = await b.js("__wire");
  assert.equal(
    requests.filter((r) => r.path.endsWith("/run")).length,
    0,
    "Web does not schedule a server-owned run",
  );
  const inputs = requests.filter((r) => r.path.endsWith("/input"));
  assert.deepEqual(
    inputs.map((i) => i.body.text),
    ["Q1", "Q2", "Discard", "Legacy steer", "Q2"],
  );
  assert.ok(
    inputs
      .filter((i) => i.body.text !== "Legacy steer")
      .every(
        (i) =>
          i.body.mode === "queue" &&
          i.body.request_id &&
          !i.body.text.includes("queue"),
      ),
  );
  assert.notEqual(
    inputs[1].body.request_id,
    inputs[4].body.request_id,
    "edited submission gets its own id, only after cancel",
  );
  assert.ok(
    !("mode" in inputs[3].body),
    "legacy input is still wire-compatible",
  );
  await writeArtifact(
    "queue-command-wire.json",
    JSON.stringify(requests, null, 2),
  );
  await writeScreenshot(b.send, "queue-command-group.png");
});
if (gate === "off") process.exit(0);
await browserSession(undefined, async (b) => {
  await open(b);
  await openBubble(b);
  await checkRows(b, ["Q1", "Q2"]);
  assert.equal(
    await b.js("__wire.length"),
    0,
    "reconnect does not resend a durable input",
  );
  assert.equal(
    await b.js(`!!${q(".queue-continue")}`),
    false,
    "queue-only work does not use the steer recovery command",
  );
  await writeScreenshot(b.send, "queue-command-reconnect.png");
  await writeFile(resolve(dir, "reconnected"), "Q1 Q2");
  await b.until(
    `!!${q(".work-readout[data-activity=completed]")} && !${q(".composer-queue")}`,
    "server alone settles both deferred runs",
  );
  assert.equal(
    await b.js("__wire.length"),
    0,
    "reconnected Web watches but never initiates either deferred run",
  );
  await writeScreenshot(b.send, "queue-command-fifo-completed.png");
});
