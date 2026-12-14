import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, resolve } from "node:path";
import { browserSession } from "./browserFixture.mjs";
import { installViewportProbe } from "./readingViewportProbe.mjs";
import { writeArtifact, writeScreenshot } from "../artifacts.mjs";

const width = Number(process.env.HISTORY_READING_WIDTH || 1100);
const mobile = width === 390;
const delayImages = process.env.HISTORY_READING_IMAGES === "late";
const overlap = process.env.HISTORY_READING_BOTTOM === "grow";
const offsetMs = Number(process.env.HISTORY_READING_OFFSET || 0);
const strict = process.env.HISTORY_READING_STRICT !== "0";
const gesture = process.env.HISTORY_READING_MOVE;
const probeSelection = process.env.HISTORY_READING_SELECTION === "1";
const root = resolve("dist");
const types = {
  ".html": "text/html",
  ".png": "image/png",
  ".webmanifest": "application/manifest+json",
  ".js": "text/javascript",
  ".css": "text/css",
  ".woff2": "font/woff2",
  ".svg": "image/svg+xml",
};
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
const marker = "VISIBLEHISTORYLINE";
const motionMarker = "MOVINGHISTORYLINE";
const defaults = { provider: "fixture", model: "review", tools: {}, cwd: "/" };
const provider = {
  enabled: true,
  base_url: "http://127.0.0.1/",
  path: "/v1/chat/completions",
  protocol: "openai_chat",
  auth: "none",
  models: { review: {} },
};
const paragraph = (n) =>
  `Field report ${n}. ${"Stable history words on four lines for the transcript measurement. ".repeat(4)}`;
const text = (text) => ({ Text: { text } });
const msg = (seq, role, content) => ({
  record: {
    sequence: seq,
    recorded_at: 1700000000000 + seq,
    model_call_id: role === "Assistant" ? seq + 100 : null,
  },
  content: {
    kind: "entry",
    value: {
      id: seq + 500,
      origin: role === "Assistant" ? "Model" : "Input",
      message: { [role]: { content } },
    },
  },
});
const list = Array.from({ length: 100 }, (_, i) =>
  msg(i + 1, i % 2 ? "User" : "Assistant", [text(paragraph(i + 1))]),
);
const imageKeys = new Map();
let serial = 0;
const image = (filename, dims = [900, 600], options = {}) => {
  const id = (++serial).toString(16).padStart(64, "0");
  imageKeys.set(id, { filename, dims: dims || [420, 900], ...options });
  return {
    ImageRef: {
      blob_id: id,
      mime_type: "image/svg+xml",
      filename,
      ...(dims ? { dimensions: dims } : {}),
    },
  };
};
const set = (seq, role, content) => {
  list[seq - 1] = msg(seq, role, content);
};
const images = (label, n) =>
  Array.from({ length: n }, (_, i) => image(`${label}-${i}.svg`));
// Mixed ownership, adjacent messages, count threshold, and a failed unknown frame.
set(55, "Assistant", images("older-album", 4));
set(57, "User", images("older-user-three", 3));
set(59, "Assistant", [
  text("Before the unknown-size historical images."),
  image("first-unknown.svg", null),
  image("failed-unknown.svg", null, { failed: true }),
  image("known-portrait.svg", [540, 900]),
]);
set(61, "Assistant", [
  text(`${marker} — this line remains visible while older previews settle.`),
  text(paragraph(61) + (gesture ? `\n\n${motionMarker}` : "")),
]);
const streams = [];
const requests = [];
const pending = [];
const history = [];
let holding = delayImages;
let oldestGate, newestGate;
let oldRequested, newRequested;
const deliver = ({ res, spec }) => {
  if (res.destroyed) return;
  if (spec.failed) {
    res.writeHead(404);
    res.end();
    return;
  }
  const [w, h] = spec.dims;
  res.writeHead(200, {
    "Content-Type": "image/svg+xml",
    etag: `"${spec.filename}"`,
  });
  res.end(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 90 60"><rect width="90" height="60" fill="${w > h ? "#234b56" : "#5b3459"}"/><path d="M1 1H89V59H1Z M1 59L89 1" fill="none" stroke="#c7d8a4" stroke-width="2"/></svg>`,
  );
};
const httpServer = createServer(async (req, res) => {
  const url = new URL(req.url, "http://127.0.0.1");
  const path = url.pathname;
  const json = (data) => {
    res.writeHead(200, {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    });
    res.end(JSON.stringify(data));
  };
  if (path === "/api/events" || path === "/api/sessions/replay/events") {
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    res.write(`data: ${JSON.stringify({ type: "snapshot" })}\n\n`);
    if (path.includes("sessions")) streams.push(res);
    return;
  }
  if (path === "/api/version") return json({ name: "wish", api_contract: 5 });
  if (path === "/api/config")
    return json({ config: { defaults, providers: { fixture: provider } } });
  if (path === "/api/defaults") return json({ defaults });
  if (path === "/api/providers")
    return json({ items: [{ id: "fixture", ...provider }] });
  if (path === "/api/providers/fixture")
    return json({ models: { review: {} } });
  if (path === "/api/sessions/replay")
    return json({
      session: {
        id: "replay",
        name: "Inline image history",
        provider: "fixture",
        cwd: "/",
        revision: 1,
      },
      status: {
        running: false,
        phase: "Idle",
        config: { model: "review", tools: [] },
      },
    });
  if (path === "/api/sessions/replay/history") {
    const after = Number(url.searchParams.get("after") || 0),
      before = Number(url.searchParams.get("before") || Infinity);
    const limit = Number(url.searchParams.get("limit") || 40),
      asc = url.searchParams.get("order") === "asc";
    if (before === 61 && oldestGate) {
      oldRequested = true;
      await oldestGate;
    }
    if (after === 100 && newestGate) {
      newRequested = true;
      await newestGate;
    }
    const available = list.filter(
      (i) => i.record.sequence > after && i.record.sequence < before,
    );
    if (!asc) available.reverse();
    const items = available.slice(0, limit);
    history.push({ before, after, seqs: items.map((i) => i.record.sequence) });
    return json({
      items,
      next:
        available.length > limit
          ? { after_sequence: items.at(-1).record.sequence }
          : null,
    });
  }
  const blob =
    /^\/api\/sessions\/replay\/blobs\/([a-f0-9]{64})(\/image)?$/.exec(path);
  if (blob && imageKeys.has(blob[1])) {
    const spec = imageKeys.get(blob[1]);
    requests.push({
      filename: spec.filename,
      preview: !!blob[2],
      width: url.searchParams.get("width"),
    });
    if (holding && blob[2]) pending.push({ res, spec });
    else deliver({ res, spec });
    return;
  }
  if (path.startsWith("/api/"))
    return json({ items: [], next: null, queued: [], tasks: [] });
  const file = resolve(root, path === "/" ? "index.html" : "." + path);
  try {
    res.writeHead(200, {
      "Content-Type": types[extname(file)] || "application/octet-stream",
    });
    res.end(await readFile(file));
  } catch {
    res.writeHead(404);
    res.end();
  }
});
const fixture = {
  httpServer,
  listen: () => new Promise((r) => httpServer.listen(0, "127.0.0.1", r)),
  close: () =>
    new Promise((r) => {
      httpServer.closeAllConnections();
      httpServer.close(r);
    }),
};
await browserSession(fixture, async ({ js, send, click, until, port }) => {
  await send("Emulation.setDeviceMetricsOverride", {
    width,
    height: 844,
    deviceScaleFactor: 1,
    mobile,
  });
  if (mobile)
    await send("Emulation.setTouchEmulationEnabled", { enabled: true });
  await send("Page.navigate", { url: `http://127.0.0.1:${port}/#/s/replay` });
  const find = (seq) => `.chatlog [data-seq="${seq}"]`;
  const waitFrames = (n = 3) =>
    js(
      `new Promise(r=>{let n=${n};const f=()=>--n<=0?r():requestAnimationFrame(f);requestAnimationFrame(f)})`,
    );
  const at = async (seq, offset = 0.2) => {
    await until(
      `(() => {const v=document.querySelector('.chatlog'), a=document.querySelector(${JSON.stringify(find(seq))});
      if (!v) return false;
      const box=v.getBoundingClientRect();
      if (a) {const dy=a.getBoundingClientRect().top-box.top-v.clientHeight*${offset};if(Math.abs(dy)<=2||(v.scrollTop===0&&dy<0))return true;
        v.dispatchEvent(new WheelEvent('wheel',{deltaY:dy,bubbles:true}));v.scrollTop+=dy;return false;}
      const visible=[...v.querySelectorAll('.entry-anchor[data-seq]')].map(e=>+e.dataset.seq).filter(Number.isFinite);
      const dy=(Math.min(...visible)>${seq}?-1:1)*v.clientHeight*.7;
      v.dispatchEvent(new WheelEvent('wheel',{deltaY:dy,bubbles:true}));v.scrollTop+=dy;return false;
    })()`,
      `real scroll to chronological ${seq}`,
    );
    await waitFrames();
  };
  const gates = async () => {
    for (const item of [...pending.splice(0)]) {
      deliver(item);
      await delay(70);
    }
  };
  const startProbe = (seq, word) =>
    js(
      `(${installViewportProbe.toString()})(${JSON.stringify({ marker: word, viewport: ".chatlog", roots: find(seq) + " .markdown", messageContext: true })})`,
    );
  const mark = (label) => js(`__readingProbe.mark(${JSON.stringify(label)})`);
  const reports = {};
  const stopProbe = async (name, steady = true) => {
    const d = await js("__readingProbe.stop()");
    const y = (r) =>
      r.candidates.length === 1 && r.candidates[0].visible
        ? r.candidates[0].yVisual
        : null;
    const base = d.rows
      .filter((r) => r.t < d.marks[0].t)
      .slice(-9)
      .map(y)
      .sort((a, b) => a - b)[4];
    const after = d.rows.filter((r) => r.t >= d.marks[0].t);
    const absent = after.filter((r) => y(r) == null).length;
    const max = Math.max(
      0,
      ...after
        .map(y)
        .filter((a) => a != null)
        .map((a) => Math.abs(a - base)),
    );
    reports[name] = { base, absent, max };
    await writeArtifact(`${width}-${name}-frames.json`, JSON.stringify(d));
    if (steady && strict) {
      assert.equal(absent, 0, name);
      assert.ok(max <= 2, `${name}: ${max}px`);
    }
    return d;
  };
  await until(
    `!!document.querySelector(${JSON.stringify(find(100))})`,
    "production tail shown",
  );
  await js("document.fonts.ready.then(()=>true)");
  await until(
    `Math.abs(document.querySelector('.chatlog').scrollHeight-document.querySelector('.chatlog').scrollTop-document.querySelector('.chatlog').clientHeight)<2`,
    "initial production tail",
  );
  let allowOld, allowNew;
  oldestGate = new Promise((r) => (allowOld = r));
  newestGate = overlap ? new Promise((r) => (allowNew = r)) : false;
  await at(61, 0.13);
  if (probeSelection)
    await js(`(() => {
    const root=document.querySelector(${JSON.stringify(find(61) + " .markdown")});
    const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
    while(walker.nextNode())if(walker.currentNode.data.includes(${JSON.stringify(marker)}))break;
    const node=walker.currentNode,i=node.data.indexOf(${JSON.stringify(marker)});
    const range=document.createRange();range.setStart(node,i);range.setEnd(node,i+${marker.length});
    window.__originalText=node;
    window.getSelection().removeAllRanges();window.getSelection().addRange(range);
  })()`);
  await startProbe(61, gesture ? motionMarker : marker);
  await waitFrames(12);
  const untilServer = async (test, label) => {
    for (let i = 0; i < 80 && !test(); i++) await delay(25);
    assert.ok(test(), label);
  };
  await untilServer(() => oldRequested, "real older page is in flight");
  if (overlap) {
    for (let seq = 101; seq <= 114; seq++)
      list.push(msg(seq, "Assistant", [text(paragraph(seq).repeat(3))]));
    const raw = {
      type: "session_event",
      event: {
        ResponseAccepted: {
          turn: 1,
          entry_start: 601,
          entry_end: 615,
          stop_reason: "Stop",
        },
      },
    };
    const data = `data: ${JSON.stringify(raw)}\n\n`;
    await untilServer(() => streams.length > 0, "real session SSE connected");
    streams.forEach((stream) => stream.write(data));
    await untilServer(
      () => newRequested,
      "SSE triggered actual newer history request",
    );
  }
  const readDom = `(() => {const v=document.querySelector('.chatlog'),a=document.querySelector(${JSON.stringify(find(61))});return [v.scrollHeight,v.scrollTop,a?.getBoundingClientRect().top];})()`;
  await js("window.__readingPrefix=[]");
  const before = await js(readDom);
  await mark("HTTP releases");
  const touch = (type, y) =>
    send("Input.dispatchTouchEvent", {
      type,
      touchPoints: y == null ? [] : [{ x: width * 0.54, y, id: 1 }],
    });
  if (gesture) {
    assert.ok(mobile);
    await touch("touchStart", 590);
    await touch("touchMove", 570);
    await touch("touchMove", 528);
    await waitFrames(3);
  }
  if (gesture === "control") {
    await touch("touchMove", 502);
    await delay(170);
    await touch("touchEnd");
    await waitFrames(30);
    const control = await stopProbe("motion", false);
    const initial = control.rows.filter((r) => r.t < control.marks[0].t).at(-1)
      .candidates[0]?.yVisual;
    const last = control.rows.at(-1).candidates[0]?.yVisual;
    assert.ok(last - initial < -35 && last - initial > -170, [last, initial]);
    console.log(JSON.stringify({ gesture, delta: last - initial }));
    await writeArtifact(
      `${width}-report.json`,
      JSON.stringify({ gesture, delta: last - initial }),
    );
    allowOld();
    return;
  }
  if (overlap && offsetMs < 0) {
    allowNew();
    await delay(-offsetMs);
    allowOld();
  } else {
    allowOld();
    if (overlap) {
      if (offsetMs > 0) await delay(offsetMs);
      allowNew();
    }
  }
  if (gesture) {
    await waitFrames(3);
    await touch("touchMove", 502);
    await delay(170);
    await touch("touchEnd");
  }
  await until(
    `document.querySelector(${JSON.stringify(find(59))})!=null`,
    "old page reached production virtual rows",
  );
  if (overlap)
    await untilServer(
      () => history.some((p) => p.after === 100 && p.seqs.includes(114)),
      "newer replies really appended",
    );
  await waitFrames(19);
  const settled = await js(readDom);
  const prepend = await stopProbe("prepend", !gesture);
  const selection = probeSelection
    ? await js(
        `(() => {const s=getSelection();return {same:s.anchorNode===window.__originalText, range:s.rangeCount?s.getRangeAt(0).toString():''};})()`,
      )
    : null;
  if (probeSelection && strict)
    assert.deepEqual(selection, { same: true, range: marker });
  await js("getSelection().removeAllRanges()");
  if (gesture) {
    const start = prepend.rows.filter((r) => r.t < prepend.marks[0].t).at(-1)
      .candidates[0]?.yVisual;
    const end = prepend.rows.at(-1).candidates[0]?.yVisual;
    reports.motion = { delta: end - start };
    assert.ok(end - start < -35 && end - start > -170, [start, end]);
  }
  // Verify which logical growth was present, independently of the Range at top.
  assert.ok(history.some((p) => p.before === 61 && p.seqs.includes(59)));
  await at(61, 0.72);
  await startProbe(61, marker);
  await waitFrames(12);
  await mark("delayed images");
  if (delayImages)
    for (let i = 0; i < 4; i++) {
      await gates();
      await delay(80);
    }
  await until(
    `document.querySelector(${JSON.stringify(find(59) + " .image-ready")})!=null`,
    "real image preview decoded",
  );
  await waitFrames(12);
  await stopProbe("images");
  await writeScreenshot(send, `${width}-replay.png`);
  await until(
    `!!document.querySelector('.jump-latest')`,
    "production jump button exposed",
  );
  await js(`document.querySelector('.jump-latest').click()`);
  await until(
    `document.querySelector('.chatlog').dataset.following==='true' && document.querySelector('.chatlog').scrollHeight-document.querySelector('.chatlog').scrollTop-document.querySelector('.chatlog').clientHeight<=2`,
    "explicit jump restores true tail-following",
  );
  const playback = {
    width,
    overlap,
    delayImages,
    offsetMs,
    before,
    settled,
    reports,
    selection,
    requests,
    history,
    detail: await js("window.__readingPrefix"),
  };
  console.log(
    JSON.stringify({
      width,
      overlap,
      delayImages,
      offsetMs,
      before,
      settled,
      reports,
    }),
  );
  await writeArtifact(
    `${width}-report.json`,
    JSON.stringify(playback, null, 2),
  );
});
