import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { crc32, deflateSync } from "node:zlib";
import { extname, resolve } from "node:path";
import { browserSession } from "./browserFixture.mjs";
import { installViewportProbe } from "./readingViewportProbe.mjs";
import { writeArtifact, writeScreenshot } from "../artifacts.mjs";

const width = Number(process.env.INLINE_IMAGE_WIDTH || 1100);
const mobile = width === 390;
const candidate = process.env.INLINE_IMAGE_BASELINE !== "1";
const narrow = process.env.INLINE_IMAGE_NARROW === "1";
const testTouch = process.env.INLINE_IMAGE_TOUCH === "1";
const withPrependFix = process.env.INLINE_IMAGE_PREPEND_FIX === "1";
const root = resolve("dist");
const types = {
  ".html": "text/html",
  ".png": "image/png",
  ".webmanifest": "application/manifest+json",
  ".js": "text/javascript",
  ".css": "text/css",
  ".woff2": "font/woff2",
};
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
const marker = "VISIBLEHISTORYLINE";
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
      mime_type: "image/png",
      filename,
      ...(dims ? { dimensions: dims } : {}),
    },
  };
};
const set = (seq, role, content) => {
  list[seq - 1] = msg(seq, role, content);
};
const images = (label, n) =>
  Array.from({ length: n }, (_, i) => image(`${label}-${i}.png`));
// Mixed ownership, adjacent messages, count threshold, and a failed unknown frame.
set(55, "Assistant", images("older-album", 4));
set(57, "User", images("older-user-three", 3));
set(59, "Assistant", [
  text("Before the unknown-size historical images."),
  image("first-unknown.png", null),
  image("failed-unknown.png", null, { failed: true }),
  image("known-portrait.png", [540, 900]),
]);
set(61, "Assistant", [
  text(`${marker} — this line remains visible while older previews settle.`),
  text(paragraph(61)),
]);
set(76, "User", [
  text("SINGLE-USER"),
  image("single-portrait.png", [720, 1280]),
]);
set(78, "Assistant", [
  text("SINGLE-ASSISTANT"),
  image("single-wide.png", [1200, 760]),
]);
set(80, "User", [text("TWO-USER"), ...images("two-user", 2)]);
set(82, "Assistant", [
  text("THREE-ASSISTANT"),
  ...images("three-assistant", 3),
  text("AFTER-THREE"),
]);
set(84, "User", images("cross-user-a", 1));
set(85, "User", images("cross-user-b", 2));
set(87, "Assistant", images("cross-assistant-a", 1));
set(88, "Assistant", images("cross-assistant-b", 1));
set(90, "User", images("album", 4));
set(98, "Assistant", [...images("first-open", 2), text("FIRSTOPENREADING")]);

const streams = [];
const requests = [];
const pending = [];
const history = [];
const bookmarks = [];
let holding = true;
let oldestGate;
const rendered = new Map();
const makeImage = ([w, h]) => {
  const key = `${w}x${h}`;
  if (rendered.has(key)) return rendered.get(key);
  const chunk = (name, data = Buffer.alloc(0)) => {
    const bytes = Buffer.concat([Buffer.from(name), data]);
    const start = Buffer.alloc(4),
      end = Buffer.alloc(4);
    start.writeUInt32BE(data.length);
    end.writeUInt32BE(crc32(bytes));
    return Buffer.concat([start, bytes, end]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(w);
  header.writeUInt32BE(h, 4);
  header[8] = 8;
  header[9] = 2;
  const pixels = Buffer.alloc((w * 3 + 1) * h);
  const bg = w > h ? [35, 75, 86] : [91, 52, 89];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const p = y * (w * 3 + 1) + 1 + x * 3;
      const grid =
        Math.min(x, y, w - x - 1, h - y - 1) < 5 ||
        Math.abs(x / w - y / h) < 0.006 ||
        Math.abs(x / w + y / h - 1) < 0.006;
      pixels.set(grid ? [199, 216, 164] : bg, p);
    }
  const image = Buffer.concat([
    Buffer.from("89504e470d0a1a0a", "hex"),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(pixels)),
    chunk("IEND"),
  ]);
  rendered.set(key, image);
  return image;
};
const deliver = ({ res, spec, method }) => {
  if (res.destroyed) return;
  if (spec.failed) {
    res.writeHead(404);
    res.end();
    return;
  }
  const bytes = makeImage(spec.dims);
  res.writeHead(200, {
    "Content-Type": "image/png",
    "Content-Length": bytes.length,
    etag: `"${spec.filename}"`,
  });
  res.end(method === "HEAD" ? undefined : bytes);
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
  const detail = (id) => ({
    session: {
      id,
      name: id === "child" ? "Child check" : "Inline image history",
      provider: "fixture",
      cwd: "/",
      revision: 1,
      parent_id: id === "child" ? "replay" : null,
    },
    status: {
      running: false,
      phase: "Idle",
      config: { model: "review", tools: [] },
    },
    parent_id: id === "child" ? "replay" : null,
    parent_name: id === "child" ? "Inline image history" : null,
    children: {
      total: id === "replay" ? 1 : 0,
      running: 0,
      attention: 0,
      descendants: id === "replay" ? 1 : 0,
    },
  });
  if (path === "/api/sessions/replay" || path === "/api/sessions/child")
    return json(detail(path.split("/").at(-1)));
  if (path === "/api/conversations" || path === "/api/sessions")
    return json({
      items: [
        {
          ...detail(
            url.searchParams.get("parent") === "replay" ? "child" : "replay",
          ),
          kind: "session",
        },
      ],
      next: null,
    });
  if (path === "/api/sessions/child/history")
    return json({
      items: [msg(201, "Assistant", [text("CHILD BY NAVIGATION")])],
      next: null,
    });
  if (path === "/api/sessions/replay/children")
    return json({ items: [detail("child")], next: null });
  if (path === "/api/sessions/replay/history") {
    const after = Number(url.searchParams.get("after") || 0),
      before = Number(url.searchParams.get("before") || Infinity);
    const limit = Number(url.searchParams.get("limit") || 40),
      asc = url.searchParams.get("order") === "asc";
    if (before === 61 && oldestGate) await oldestGate;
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
  if (path === "/api/sessions/replay/library/bookmarks") {
    if (req.method !== "POST") return json(bookmarks);
    const body = [];
    for await (const chunk of req) body.push(chunk);
    const target = JSON.parse(Buffer.concat(body).toString());
    const item = {
      id: String(bookmarks.length + 1),
      name: `Image ${target.seq}`,
      text: "",
      created_at: 1700000000000,
      ...target,
    };
    bookmarks.push(item);
    return json(item);
  }
  if (path === "/api/sessions/replay/blobs")
    return json({ items: [], next: null, total: 0, folders: [] });
  const blob =
    /^\/api\/sessions\/replay\/blobs\/([a-f0-9]{64})(\/(?:image|meta|playback))?$/.exec(
      path,
    );
  if (blob && imageKeys.has(blob[1])) {
    const spec = imageKeys.get(blob[1]);
    if (blob[2] === "/meta")
      return json({
        id: blob[1],
        mime_type: "image/png",
        byte_count: makeImage(spec.dims).length,
        version: "1",
        name: spec.filename,
        dimensions: spec.dims,
      });
    if (blob[2] === "/playback")
      return json({
        path: `/sessions/replay/blobs/${blob[1]}?ticket=fixture`,
        expires_at: Math.floor(Date.now() / 1000) + 600,
      });
    requests.push({
      filename: spec.filename,
      preview: !!blob[2],
      width: url.searchParams.get("width"),
    });
    if (holding && blob[2]) pending.push({ res, spec, method: req.method });
    else deliver({ res, spec, method: req.method });
    return;
  }
  if (path.startsWith("/api/"))
    return json({ items: [], next: null, queued: [], tasks: [] });
  const file = resolve(root, path === "/" ? "index.html" : "." + path);
  try {
    const bytes = await readFile(file);
    res.writeHead(200, {
      "Content-Type": types[extname(file)] || "application/octet-stream",
    });
    res.end(bytes);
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
  await send("Page.navigate", {
    url: `http://127.0.0.1:${port}/#/s/replay${narrow ? "?panel=subagents" : ""}`,
  });
  const find = (seq) => `.chatlog [data-seq="${seq}"]`;
  const waitFrames = (n = 3) =>
    js(
      `new Promise(r=>{let n=${n};const f=()=>--n<=0?r():requestAnimationFrame(f);requestAnimationFrame(f)})`,
    );
  const at = async (seq, offset = 0.2) => {
    let state;
    for (let attempt = 0; attempt < 100; attempt++) {
      state = await js(`(() => {
        const v = document.querySelector('.chatlog'), a = document.querySelector(${JSON.stringify(find(seq))});
        if (!v) return null;
        const box = v.getBoundingClientRect();
        const lo = v.scrollTop, hi = v.scrollHeight - v.clientHeight;
        const visible = [...v.querySelectorAll('[data-seq]')].filter(e => {
          const r = e.getBoundingClientRect();return r.bottom > box.top && r.top < box.bottom;
        }).map(e => +e.dataset.seq).filter(Number.isFinite);
        const dy = a ? a.getBoundingClientRect().top - box.top - v.clientHeight * ${offset}
          : (Math.min(...visible) > ${seq} || (lo >= hi - 2 && ${seq} < 95) ? -1 : 1) * v.clientHeight * .65;
        return {dy, lo, hi, visible, found:!!a, x:Math.floor(box.x + box.width * .43),y:Math.floor(box.y + box.height * .45)};
      })()`);
      if (
        state &&
        state.found &&
        (Math.abs(state.dy) <= 2 || (state.lo === 0 && state.dy < 0))
      ) {
        await waitFrames();
        return;
      }
      if (state)
        await send("Input.dispatchMouseEvent", {
          type: "mouseWheel",
          x: state.x,
          y: state.y,
          deltaX: 0,
          deltaY: state.dy,
        });
      await waitFrames();
    }
    assert.fail(`native wheel to seq ${seq}: ${JSON.stringify(state)}`);
  };
  const boxMetrics = async (seq) =>
    js(`(() => {const a=document.querySelector(${JSON.stringify(find(seq))}), row=a?.closest('.chat-virtual-row');
    const out=[...(a?.querySelectorAll('.image-frame')??[])].map(f=>{const r=f.getBoundingClientRect(),img=f.querySelector('img');return {x:r.x,y:r.y,w:r.width,h:r.height,fit:img?getComputedStyle(img).objectFit:null,alt:img?.alt??null,ready:f.classList.contains('image-ready'),failed:!!f.querySelector('.image-failed')};});
    return {images:out,rowW:row?.offsetWidth,rowH:row?.offsetHeight,group:!!row?.querySelector('.image-strip-entry'),album:!!row?.querySelector('.image-album'),html:a?.innerText};})()`);
  const viewport = () =>
    js(
      `(() => {const e=document.querySelector('.chatlog');return {top:e.scrollTop,gap:e.scrollHeight-e.clientHeight-e.scrollTop,width:document.querySelector('.chatlog-inner').clientWidth};})()`,
    );
  const gates = async () => {
    for (const item of [...pending.splice(0)]) {
      deliver(item);
      await delay(70);
    }
  };
  const startProbe = (seq, word) =>
    js(
      `(${installViewportProbe.toString()})(${JSON.stringify({ marker: word, viewport: ".chatlog", roots: find(seq) + " .markdown" })})`,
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
    if (steady && candidate) {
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
    "initial tail",
  );
  assert.ok(
    requests.filter((r) => r.preview).length < 8,
    "never preloads the full history",
  );
  await gates();
  assert.ok(
    (await viewport()).gap <= 2,
    "decoding at first open keeps the tail",
  );
  // Reach the first page boundary via the actual virtual viewport. Hold the real previous page.
  let allowOld;
  oldestGate = new Promise((r) => (allowOld = r));
  await at(61, 0.13);
  await startProbe(61, marker);
  await waitFrames(12);
  await mark("prepend release");
  allowOld();
  await until(
    `document.querySelector(${JSON.stringify(find(59))})!=null`,
    "old page reached production virtual rows",
  );
  await waitFrames(10);
  await stopProbe("prepend", withPrependFix); // Standalone images stay separate from the independent pagination fix.
  assert.ok(history.some((p) => p.before === 61 && p.seqs.includes(59)));
  // Move just enough to expose the unknown frames to the preview IntersectionObserver,
  // but keep the distinctive text below them on screen. Confirm actual bytes or failure.
  await at(59, 0.1);
  for (
    let i = 0;
    i < 25 && !requests.some((r) => r.filename === "failed-unknown.png");
    i++
  )
    await delay(60);
  assert.ok(
    requests.some((r) => r.filename === "failed-unknown.png"),
    "the earlier frame starts fetching while near the viewport",
  );
  await at(61, 0.2);
  const initial = await boxMetrics(59);
  const viewTop = await js(
    `document.querySelector('.chatlog').getBoundingClientRect().top`,
  );
  assert.ok(
    initial.images.some((i) => i.y + i.h < viewTop),
    "at least one loading frame is strictly screen-above",
  );
  const touch = (type, y) =>
    send("Input.dispatchTouchEvent", {
      type,
      touchPoints: y == null ? [] : [{ x: width * 0.47, y, id: 1 }],
    });
  const motion = async (release) => {
    await at(61, 0.2);
    await startProbe(61, marker);
    await waitFrames(12);
    await mark(release ? "touch with delayed decode" : "touch before decode");
    await touch("touchStart", 590);
    await touch("touchMove", 570);
    await touch("touchMove", 528);
    await waitFrames(3);
    const released = release ? gates() : null;
    await touch("touchMove", 502);
    await delay(170);
    await touch("touchEnd");
    await released;
    await waitFrames(22);
    const d = await stopProbe(
      release ? "touch-decode" : "touch-control",
      false,
    );
    const first = d.rows.filter((r) => r.t < d.marks[0].t).at(-1)
      ?.candidates[0]?.yVisual;
    const last = d.rows.at(-1)?.candidates[0]?.yVisual;
    assert.ok(Number.isFinite(first) && Number.isFinite(last));
    assert.ok(
      last - first < -35 && last - first > -170,
      "the actual touch goes forward: " + [first, last],
    );
    return last - first;
  };
  if (testTouch) {
    assert.ok(mobile);
    const control = await motion(false);
    const during = await motion(true);
    assert.ok(
      Math.abs(during - control) <= 2,
      "delayed images must not undo real touch: " + [control, during],
    );
    reports.touch = { control, during };
    await at(61, 0.2);
  } else {
    await startProbe(61, marker);
    await waitFrames(12);
    await mark("decode above");
    for (let i = 0; i < 4; i++) {
      await gates();
      await delay(80);
    }
    await stopProbe("historical-decode");
  }
  await until(
    `document.querySelector(${JSON.stringify(find(59) + " .image-failed")})!=null`,
    "actual failure above the reading line",
  );
  const loaded = await boxMetrics(59);
  assert.ok(
    loaded.images.some((i) => i.ready) && loaded.images.some((i) => i.failed),
  );
  assert.deepEqual(
    loaded.images.map((i) => [i.w, i.h]),
    initial.images.map((i) => [i.w, i.h]),
    "decode/fail unchanged on the first mount",
  );
  await at(95);
  await until(
    `!document.querySelector(${JSON.stringify(find(59))})`,
    "old image row virtualized out",
  );
  holding = false;
  // Release requests started while scrolling past the held range as well.
  await gates();
  await at(61, 0.5);
  await until(
    `document.querySelector(${JSON.stringify(find(59) + " .image-ready")})!=null`,
    "cached previews repainted on re-mount",
  );
  const remounted = await boxMetrics(59);
  if (candidate)
    assert.deepEqual(
      remounted.images.map((i) => [i.w, i.h]),
      initial.images.map((i) => [i.w, i.h]),
      "decoding or cached natural size never changes the reserved box on remount",
    );
  reports.remount = { initial, loaded, remounted };
  if (narrow) {
    const v = await viewport();
    assert.ok(
      v.width < 470,
      "the actual desktop message column, not just browser width, is narrow: " +
        v.width,
    );
    await until(
      `!!document.querySelector('[data-child-id="child"] .subagent-open')`,
      "production task sidebar shows a real child",
    );
    const readingLineY = () =>
      js(`(() => {
      const row=document.querySelector(${JSON.stringify(find(61) + " .markdown")});
      const nodes=document.createTreeWalker(row,NodeFilter.SHOW_TEXT);
      let n; while(n=nodes.nextNode()) {const i=n.data.indexOf(${JSON.stringify(marker)}); if(i<0) continue;
        const r=new Range();r.setStart(n,i);r.setEnd(n,i+${marker.length});return r.getBoundingClientRect().top;}
      return null;
    })()`);
    const markerTop = await readingLineY();
    await click('[data-child-id="child"] .subagent-open');
    await until(
      `!!document.querySelector(${JSON.stringify(find(201))})`,
      "child chat opened via the task panel",
    );
    const button = await js(
      `[...document.querySelectorAll('.chatbar button')].find(b=>b.getAttribute('aria-label')?.includes('#Inline image history'))?.getAttribute('aria-label')`,
    );
    assert.ok(button, "explicit Back to parent");
    await click(`.chatbar button[aria-label=${JSON.stringify(button)}]`);
    await until(
      `!!document.querySelector(${JSON.stringify(find(61))})`,
      "back in the previously read history window",
    );
    await waitFrames(12);
    const restored = await readingLineY();
    assert.ok(Number.isFinite(restored) && Number.isFinite(markerTop));
    assert.ok(
      Math.abs(restored - markerTop) <= 2,
      "same reading message after normal navigation: " + [markerTop, restored],
    );
    reports.restore = { markerTop, restored };
  }
  for (const seq of [76, 78, 80, 82, 84, 87, 90]) {
    const sel = find(seq);
    await at(seq);
    await until(
      `!!document.querySelector(${JSON.stringify(sel + " .image-ready")})`,
      "visible preview decoded",
    );
    const m = await boxMetrics(seq);
    reports[seq] = m;
    const row = await js(
      `(() => {const a=document.querySelector(${JSON.stringify(sel)}).closest('.chat-virtual-row');return [...a.querySelectorAll('.image-frame')].map(f=>{const b=f.getBoundingClientRect();return [b.x,b.y,b.width,b.height]});})()`,
    );
    const expectedCount = { 76: 1, 78: 1, 80: 2, 82: 3, 84: 3, 87: 2, 90: 4 }[
      seq
    ];
    if (candidate) {
      assert.equal(
        row.length,
        expectedCount,
        `${seq}: all images remain visible and independent`,
      );
      if (seq !== 90) {
        assert.ok(row.every((i) => i[2] <= 248));
        assert.ok(m.images.every((i) => i.fit === "contain"));
      }
      if (seq === 82 || seq === 84) {
        const usable = m.rowW * (seq === 84 && !mobile ? 0.92 : 1);
        assert.equal(
          new Set(row.map((r) => Math.round(r[1]))).size,
          usable >= 472 ? 1 : usable >= 312 ? 2 : 3,
        );
      }
      if (seq === 90) assert.equal(row.length, 4);
      if (seq === 82) assert.match(m.html, /THREE-ASSISTANT\s+AFTER-THREE/);
    }
    reports[seq].rowImages = row;
    await writeScreenshot(send, `${width}-seq${seq}.png`);
  }
  if (candidate) {
    const gesture = async (seq, user) => {
      await at(seq);
      const selector = find(seq) + " .image-frame";
      const point = await js(
        `(() => {const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+Math.min(r.height/2,55)};})()`,
      );
      if (mobile) {
        await send("Input.dispatchTouchEvent", {
          type: "touchStart",
          touchPoints: [point],
        });
        await delay(650);
        await send("Input.dispatchTouchEvent", {
          type: "touchEnd",
          touchPoints: [],
        });
      } else {
        await send("Input.dispatchMouseEvent", {
          type: "mousePressed",
          button: "right",
          clickCount: 1,
          ...point,
        });
        await send("Input.dispatchMouseEvent", {
          type: "mouseReleased",
          button: "right",
          clickCount: 1,
          ...point,
        });
      }
      const menu = '.menu-pop[role="menu"]';
      await until(
        `!!document.querySelector(${JSON.stringify(menu)})`,
        "native image context menu",
      );
      const items = await js(
        `[...document.querySelectorAll(${JSON.stringify(menu + ' [role="menuitem"]')})].map(e=>e.textContent.trim())`,
      );
      assert.ok(
        items.some(
          (text) => text.includes("添加书签") || text.includes("Add bookmark"),
        ),
      );
      assert.equal(
        items.some(
          (text) => text.includes("保存图片") || text.includes("Save image"),
        ),
        user,
      );
      const i = items.findIndex(
        (text) => text.includes("添加书签") || text.includes("Add bookmark"),
      );
      await click(`${menu} [role="menuitem"]:nth-child(${i + 1})`);
      await until(
        `!document.querySelector(${JSON.stringify(menu)})`,
        "bookmark closes the image menu",
      );
    };
    await gesture(85, true);
    await gesture(88, false);
    assert.deepEqual(
      bookmarks.map((item) => item.seq),
      [85, 88],
      "second adjacent user/assistant image keeps original message ownership",
    );
  }
  if (candidate && !mobile && !narrow) {
    await at(95);
    const sidebar = '.chatbar button[aria-label="库"]';
    await click(sidebar);
    const bookmark = '.bookmark-open[data-bookmark-id="1"]';
    await until(
      `!!document.querySelector(${JSON.stringify(bookmark)})`,
      "bookmarked second image message appears in Library",
    );
    await click(bookmark);
    await until(
      `(() => {const e=document.querySelector('.history-target ${find(85).replace(".chatlog ", "")}');
      const log=document.querySelector('.chatlog'), r=e?.getBoundingClientRect(), box=log.getBoundingClientRect();
      return !!r && r.top>=box.top && r.bottom<=box.bottom;})()`,
      "bookmark locates the owned original message inside the strip",
    );
    reports.locatedSequence = 85;
  }
  assert.ok(
    requests.length > 10 && requests.every((r) => r.preview),
    "only bounded previews before explicit viewer",
  );
  await at(78);
  await click(find(78) + " .image-frame");
  await until(
    `[...document.images].some(i=> i.naturalWidth===1200 && !i.closest('.chatlog'))`,
    "the native viewer decodes the explicitly opened original",
  );
  assert.deepEqual(
    requests.filter((r) => !r.preview).map((r) => r.filename),
    ["single-wide.png"],
  );
  await writeScreenshot(send, `${width}-viewer.png`);
  await writeArtifact(
    `${width}-report.json`,
    JSON.stringify({ reports, requests, history, bookmarks }, null, 2),
  );
});
