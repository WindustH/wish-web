// Run against an already built production Web checkout. No store mutations or test DOM are used.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { resolve, extname } from "node:path";
import { browserSession } from "./browserFixture.mjs";
import { writeArtifact, writeScreenshot } from "../artifacts.mjs";
import { installViewportProbe } from "./readingViewportProbe.mjs";

const width = Number(process.env.READING_WIDTH || 1100);
const variants = (
  process.env.READING_CASE ||
  "overscan,reflow,history,history-image,history-font,live,repeat-live,text,reference,bottom,move-control,move"
).split(",");
let mobileControl;
const assistant = 73;
const oldMessage = 68;
const historyMarker = "HISTORYANCHOR";
const liveMarker = "LIVEANCHOR";
const paragraph =
  "The notes describe the reading position. A paragraph has enough words to wrap naturally at narrower widths without using overflow.";
const picture = "a".repeat(64);
const imageBlock = {
  ImageRef: {
    blob_id: picture,
    mime_type: "image/svg+xml",
    filename: "reading-diagram.svg",
  },
};
const bytePNG = `<svg xmlns="http://www.w3.org/2000/svg" width="720" height="320"><rect width="720" height="320" fill="#234b56"/><path d="M50 270L250 40l180 190 190-145" stroke="#b4e1b4" fill="none" stroke-width="12"/></svg>`;
const message = (seq, content, role, model_call_id = null) => ({
  record: { sequence: seq, recorded_at: 1700000000000 + seq, model_call_id },
  content: {
    kind: "entry",
    value: {
      id: seq,
      origin: role === "User" ? "Input" : "Model",
      message: { [role]: { content } },
    },
  },
});
const old = Array.from({ length: 70 }, (_, index) => {
  const seq = index + 1;
  const text =
    seq === oldMessage
      ? [
          paragraph,
          paragraph,
          `This is ${historyMarker} in the old message.`,
          paragraph,
          paragraph,
        ].join("\n\n")
      : `${seq}. ${paragraph.repeat((seq % 3) + 1)}`;
  return message(
    seq,
    [{ Text: { text } }],
    seq % 2 ? "User" : "Assistant",
    seq % 2 ? null : seq / 2,
  );
});
const intro =
  "# Field notes\n\n" +
  paragraph +
  "\n\n- A list belongs to the reply.\n- Another list item.\n\n```ts\nconst example = 42;\n```\n\n$$x^2 + y^2 = z^2$$\n\n";
const answer =
  intro +
  Array.from({ length: 45 }, (_, i) =>
    i === 17
      ? `The ${liveMarker} is between ordinary paragraphs.`
      : `${i + 1}. ${paragraph}`,
  ).join("\n\n") +
  "\n\nThis is the actual final tail.";
const root = resolve(process.cwd(), "dist");
const defaults = { provider: "fixture", model: "review", tools: {}, cwd: "/" };
const provider = {
  enabled: true,
  base_url: "http://127.0.0.1/",
  path: "/v1/chat/completions",
  protocol: "openai_chat",
  auth: "none",
  models: { review: {} },
};
const kinds = {
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".webmanifest": "application/manifest+json",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

for (const variant of variants) {
  const earlier = variant.startsWith("history");
  const moving = variant.startsWith("move");
  const replayOld =
    variant === "history-image"
      ? old.map((item) =>
          item.record.sequence === oldMessage
            ? message(
                oldMessage,
                [imageBlock, ...item.content.value.message.Assistant.content],
                "Assistant",
                oldMessage / 2,
              )
            : item,
        )
      : [...old];
  if (variant === "repeat-live")
    replayOld[oldMessage - 1] = message(
      oldMessage,
      [{ Text: { text: answer } }],
      "Assistant",
      oldMessage / 2,
    );
  if (variant === "stress") {
    for (let seq = 71; seq <= 600; seq++)
      replayOld.push(
        message(
          seq,
          [{ Text: { text: `Notes ${seq}. ${paragraph.repeat(2)}` } }],
          seq % 2 ? "User" : "Assistant",
          seq,
        ),
      );
  }
  if (variant === "reflow") {
    replayOld[67] = message(
      68,
      [
        {
          Text: {
            text: Array.from({ length: 60 }, (_, i) =>
              i === 30 ? "REFLOWMARKER" : `${i}: ${paragraph.repeat(3)}`,
            ).join("\n\n"),
          },
        },
      ],
      "Assistant",
      34,
    );
  }
  if (variant === "overscan") {
    // Older, taller than the estimator's source-line cap, initially unmounted.
    // Its bottom, not its eventual measured top, is the reader's nearest edge.
    replayOld[49] = message(
      50,
      [
        {
          Text: {
            text: Array.from(
              { length: 650 },
              (_, i) => `Section ${i}: detailed field notes.`,
            ).join("\n\n"),
          },
        },
      ],
      "Assistant",
      25,
    );
  }
  const withFinalImage = ["live", "repeat-live"].includes(variant);
  if (variant === "history-font") {
    const n = oldMessage - 1;
    const text = old[n].content.value.message.Assistant.content[0].Text.text;
    replayOld[n] = message(
      oldMessage,
      [
        {
          Text: {
            text:
              "$$\\frac{\\sum_{k=1}^{n}k^2}{\\dfrac{1}{1+x^3}}+\\left(\\sqrt{\\frac{a}{b}}\\right)^{\\int_0^1\\! f(x) dx}$$\n\n" +
              text,
          },
        },
      ],
      "Assistant",
      oldMessage / 2,
    );
  }
  const tools =
    variant === "reference"
      ? [
          message(71, [], "Assistant"),
          {
            record: {
              sequence: 72,
              recorded_at: 1700000000072,
              model_call_id: 76,
            },
            content: {
              kind: "entry",
              value: {
                id: 72,
                origin: "Tool",
                message: {
                  ToolResult: {
                    name: "blob",
                    call_id: "artifact-call",
                    content: {
                      status: "success",
                      output: {
                        mention: {
                          owner: "replay",
                          id: picture,
                          name: "reading-diagram.svg",
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        ]
      : [];
  if (tools.length)
    tools[0].content.value.message = {
      ToolUse: { name: "blob", call_id: "artifact-call", arguments: {} },
    };
  let settled = false,
    started = false,
    historyRead = [],
    clientHistory = [],
    openImages = [],
    fontRequests = [];

  const httpServer = createServer(async (req, res) => {
    const url = new URL(req.url, "http://127.0.0.1"),
      path = url.pathname;
    function json(body) {
      res.writeHead(200, {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      });
      res.end(JSON.stringify(body));
    }
    function enqueue(out, frame) {
      out.write("data: " + JSON.stringify(frame) + "\n\n");
    }
    if (path === "/api/events" || path === "/api/sessions/replay/events") {
      res.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-store",
      });
      res.flushHeaders();
      enqueue(res, { type: "snapshot" });
      if (path !== "/api/events") {
        clientHistory.push(res);
        req.on("close", () => {
          clientHistory = clientHistory.filter((n) => n !== res);
        });
      }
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
          name: "Reading replay",
          revision: settled ? 2 : 1,
          provider: "fixture",
          cwd: "/",
        },
        status: {
          last_run: settled ? { sequence: 76, outcome: "completed" } : null,
          running: started && !settled,
          phase: started && !settled ? "Running" : "Idle",
          config: { model: "review", tools: [] },
        },
      });
    if (path === "/api/sessions/replay/history") {
      const entries = settled
        ? [
            ...replayOld,
            ...tools,
            message(
              assistant,
              [
                ...(withFinalImage ? [imageBlock] : []),
                { Text: { text: answer } },
              ],
              "Assistant",
              77,
            ),
          ]
        : replayOld;
      const after = Number(url.searchParams.get("after") ?? -1),
        before = Number(url.searchParams.get("before") ?? 1000);
      const limit = Number(url.searchParams.get("limit") ?? 40),
        desc = url.searchParams.get("order") !== "asc";
      const rows = entries.filter(
        (r) => r.record.sequence > after && r.record.sequence < before,
      );
      if (desc) rows.reverse();
      const items = rows.slice(0, limit);
      historyRead.push({
        after,
        before,
        returned: items.map((r) => r.record.sequence),
      });
      return json({
        items,
        next:
          rows.length > limit
            ? { after_sequence: items.at(-1).record.sequence }
            : null,
      });
    }
    if (
      path === "/api/sessions/replay/blobs/" + picture ||
      path === "/api/sessions/replay/blobs/" + picture + "/image"
    ) {
      openImages.push(res);
      return;
    }
    if (path.startsWith("/api/"))
      return json({ items: [], next: null, queued: [], tasks: [] });
    const file =
      path === "/" ? resolve(root, "index.html") : resolve(root, "." + path);
    if (variant === "history-font" && /STIXTwoMath/.test(path)) {
      fontRequests.push({ res, file });
      return;
    }
    try {
      const contents = await readFile(file);
      res.writeHead(200, {
        "Content-Type": kinds[extname(file)] || "text/html",
      });
      res.end(contents);
    } catch {
      res.writeHead(404);
      res.end();
    }
  });
  const server = {
    httpServer,
    listen: () => new Promise((r) => httpServer.listen(0, "127.0.0.1", r)),
    close: () =>
      new Promise((r) => {
        httpServer.closeAllConnections();
        httpServer.close(r);
      }),
  };
  function sse(value) {
    for (const stream of clientHistory)
      stream.write("data: " + JSON.stringify(value) + "\n\n");
  }
  const sessionEvent = (name, value) =>
    sse({ type: "session_event", event: { [name]: value } });
  await browserSession(server, async ({ send, js, until, port }) => {
    const screen = {
      width,
      height: 844,
      deviceScaleFactor: 1,
      mobile: width < 600,
    };
    await send("Emulation.setDeviceMetricsOverride", screen);
    await send("Emulation.setTouchEmulationEnabled", {
      enabled: screen.mobile,
    });
    const browser = await send("Browser.getVersion");
    await send("Page.navigate", { url: `http://127.0.0.1:${port}/#/s/replay` });
    await until(
      `!!document.querySelector('.chatlog .entry-anchor[data-seq="${variant === "stress" ? 600 : 70}"]')`,
      "production initial history renders",
    );
    if (variant === "history-font")
      await js(
        `Promise.all([...document.fonts].filter(f=>!f.family.includes('STIX2')&&f.status==='loading').map(f=>f.loaded.catch(()=>{}))).then(()=>true)`,
      );
    else await js("document.fonts.ready.then(()=>true)");
    const untilNode = async () => {
      for (let i = 0; i < 60 && !clientHistory.length; i++)
        await new Promise((r) => setTimeout(r, 25));
      assert.ok(clientHistory.length);
    };
    await untilNode();
    if (variant === "reflow") {
      const locate = `(()=>{const view=document.querySelector('.chatlog'),p=[...view.querySelectorAll('.entry-anchor[data-seq="68"] p')].find(n=>n.textContent==='REFLOWMARKER');
        if(!p)return null;
        return p.getBoundingClientRect().top-view.getBoundingClientRect().top;})()`;
      await until(`(${locate})!==null`, "long reading passage mounted");
      await js(
        `(()=>{const view=document.querySelector('.chatlog');view.dispatchEvent(new WheelEvent('wheel',{bubbles:true,deltaY:-10}));view.scrollTop+=${locate}-view.clientHeight*.48;})()`,
      );
      await new Promise((r) => setTimeout(r, 350));
      const before = await js(locate);
      assert.ok(before > 100 && before < 600, `marker visible ${before}`);
      await send("Emulation.setDeviceMetricsOverride", {
        ...screen,
        width: width < 600 ? 332 : 920,
      });
      await new Promise((r) => setTimeout(r, 350));
      const after = await js(locate);
      console.log({ width, before, after });
      assert.ok(
        Math.abs(after - before) < 2,
        "reading line survives column width change",
      );
      return;
    }
    if (variant === "stress") {
      const initialMs = await js("performance.now()");
      const frame = () =>
        js(
          "new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))",
        );
      const stats = () =>
        js(
          `(()=>{const v=document.querySelector('.chatlog'); return {rows:v.querySelectorAll('.chat-virtual-row').length,spacers:v.querySelectorAll('.history-spacer').length,nodes:v.querySelectorAll('*').length,top:v.scrollTop,height:v.scrollHeight}})()`,
        );
      const snapshots = [];
      await frame();
      await js(
        `(()=>{window.slow=[];new PerformanceObserver(l=>slow.push(...l.getEntries().map(e=>e.duration))).observe({type:'longtask'});})()`,
      );
      for (let i = 0; i < 12; i++) {
        const expected = 600 - (i + 1) * 40 + 1;
        await js(
          `(()=>{const v=document.querySelector('.chatlog');v.dispatchEvent(new WheelEvent('wheel',{deltaY:-100,bubbles:true}));v.scrollTop=0})()`,
        );
        await until(
          `!!document.querySelector('.entry-anchor[data-seq="${expected}"]') && document.querySelector('.chatlog').scrollTop>500`,
          "real older page " + expected,
        );
        await frame();
        await frame();
        await send("HeapProfiler.collectGarbage");
        const { usedSize } = await send("Runtime.getHeapUsage");
        snapshots.push({ ...(await stats()), heap: usedSize });
      }
      const loads = await js(`slow.splice(0)`);
      const frames =
        await js(`new Promise(done=>{const v=document.querySelector('.chatlog');let prev; const result=[]; const tick=t=>{
        const b=v.getBoundingClientRect(); const at=document.elementFromPoint(b.left+b.width*.5,b.top+b.height*.48);
        if(prev)result.push({dt:t-prev,blank:!!at?.closest('.history-spacer'),rows:v.querySelectorAll('.chat-virtual-row').length});prev=t;
        if(result.length>=150){done(result);return;}
        v.scrollTop+=120; requestAnimationFrame(tick);
      };requestAnimationFrame(tick)})`);
      const deltas = frames.map((f) => f.dt).sort((a, b) => a - b);
      const report = {
        width,
        initialMs,
        peakRows: Math.max(...[...snapshots, ...frames].map((s) => s.rows)),
        peakNodes: Math.max(...snapshots.map((s) => s.nodes)),
        heapMiB: snapshots.map((s) => +(s.heap / 1048576).toFixed(2)),
        p95: deltas[Math.floor(deltas.length * 0.95)],
        fps: Math.round(
          (1000 * frames.length) / deltas.reduce((a, b) => a + b),
        ),
        longScrollTasks: await js("slow"),
        longPageTasks: loads,
        blank: frames.filter((f) => f.blank).length,
      };
      console.log(JSON.stringify(report));
      await writeArtifact(
        `${width}-stress.json`,
        JSON.stringify({ report, snapshots, frames }),
      );
      assert.ok(
        report.peakRows < 80 && report.blank === 0,
        "bounded document without visible spacers",
      );
      return;
    }

    if (variant === "overscan") {
      const sample = `(() => {
        const view = document.querySelector('.chatlog');
        const row = n => view.querySelector('.entry-anchor[data-seq="'+n+'"]');
        return { top:view.scrollTop, max:view.scrollHeight - view.clientHeight,
          // The new document wakes by pixel distance rather than six list
          // indices. Track whichever keyed message is visible before waking.
          visible:Object.fromEntries([...view.querySelectorAll('.entry-anchor[data-seq]')].map(n=>[n.dataset.seq,n.getBoundingClientRect().top-view.getBoundingClientRect().top])),
          height:view.clientHeight,
          long:row(50)?.getBoundingClientRect().height || 0, following:view.dataset.following,
          overlap:row(50) && row(51) ? row(50).getBoundingClientRect().bottom-row(51).getBoundingClientRect().top : null,
          first:view.querySelector('.entry-anchor')?.dataset.seq };
      })()`;
      const frames = () =>
        js(`new Promise(done => {
        const samples = [];
        const read = () => {
          samples.push(${sample});
          if (samples.length < 4) requestAnimationFrame(read);
          else done(samples);
        };
        requestAnimationFrame(read);
      })`);
      await frames();
      const move = async (pixels) => {
        await js(
          `(()=>{const v=document.querySelector('.chatlog');v.dispatchEvent(new WheelEvent('wheel',{deltaY:-${pixels},bubbles:true})); v.scrollTop-=${pixels};})()`,
        );
        return frames();
      };
      let state = await js(sample);
      const samples = [state];
      let during;
      for (let i = 0; i < 120 && !state.long; i++) {
        during = await move(60);
        state = during.at(-1);
        samples.push(state);
      }
      await frames();
      const after = await js(sample);
      await writeArtifact(
        `${width}-overscan.json`,
        JSON.stringify({ samples, during, after }, null, 2),
      );
      await writeScreenshot(send, `${width}-overscan.png`);
      const before = samples.at(-2);
      assert.ok(
        before && !before.long && state.long > 20000,
        "long reply mounted by upward scroll",
      );
      assert.equal(before.following, "false");
      const marker = Object.keys(before.visible).find(
        (key) =>
          before.visible[key] > 0 && before.visible[key] < before.height - 70,
      );
      assert.ok(marker, JSON.stringify(before));
      assert.ok(
        [...during, after].every(
          (frame) =>
            Math.abs(frame.visible[marker] - before.visible[marker] - 60) <= 2,
        ),
        `reading line should move by the 60px gesture only: ${JSON.stringify({ before, during, after })}`,
      );
      assert.ok(
        during.every((frame) => frame.overlap == null || frame.overlap <= 1),
        `older reply must not paint over later messages: ${during.map((frame) => frame.overlap)}`,
      );
      return;
    }
    started = true;
    sessionEvent("TurnStarted", {});
    sessionEvent("ModelStream", { TextDelta: { index: 0, delta: answer } });
    await until(
      `document.querySelector('.live-text')?.textContent.includes('actual final tail')`,
      "production streaming Markdown renders",
    );
    const marker = earlier
      ? historyMarker
      : variant === "bottom"
        ? "actual final tail"
        : liveMarker;
    const toAnchor = `(() => {
      const v=document.querySelector('.chatlog');
      const span=[...v.querySelectorAll(${JSON.stringify(earlier ? '.entry-anchor[data-seq="' + oldMessage + '"] .markdown p' : ".live-text .markdown p")})].find(e=>e.textContent.includes(${JSON.stringify(marker)}));
      if(!span)return false;
      const b=v.getBoundingClientRect(), ideal=b.top+b.height*.48; let dy=span.getBoundingClientRect().top-ideal;
      if(Math.abs(dy)<2)return true;
      v.dispatchEvent(new WheelEvent('wheel',{deltaY:-1,bubbles:true}));
      v.scrollTop+=dy;
      return false;
    })()`;
    if (earlier) {
      // Bring the known historical row into the actual virtual window by scrolling up from the live tail.
      await js(
        `(() => {const e=document.querySelector('.chatlog');e.dispatchEvent(new WheelEvent('wheel',{deltaY:-1,bubbles:true}));e.scrollTop=document.querySelector('.live-text').getBoundingClientRect().top+e.scrollTop-e.getBoundingClientRect().top-e.clientHeight*.65})()`,
      );
    }
    if (variant !== "bottom") {
      await until(toAnchor, "non-following marker centered");
      assert.ok(
        await js(
          `(() => {const e=document.querySelector('.chatlog');return e.dataset.following==='false' && e.scrollTop>100 && e.scrollHeight-e.scrollTop-e.clientHeight>100})()`,
        ),
        "reader is far from either edge and not following",
      );
    } else
      await until(
        `document.querySelector('.chatlog').dataset.following==='true' && Math.abs(document.querySelector('.chatlog').scrollHeight-document.querySelector('.chatlog').scrollTop-document.querySelector('.chatlog').clientHeight)<3`,
        "following live tail",
      );
    await js(
      `(${installViewportProbe.toString()})(${JSON.stringify({ marker, viewport: ".chatlog", roots: earlier ? `.entry-anchor[data-seq="${oldMessage}"] .markdown` : `.live-text .markdown, .entry-anchor[data-seq="${assistant}"] .markdown`, live: ".live-text", final: `.entry-anchor[data-seq="${assistant}"]` })})`,
    );
    await js(
      "new Promise(r=>{let i=0; const f=()=>++i>12?r():requestAnimationFrame(f);f();})",
    );
    await writeScreenshot(send, `${width}-${variant}-before.png`);
    const oldMath = `.entry-anchor[data-seq="${oldMessage}"] math`;
    const fontBefore =
      variant === "history-font"
        ? await js(
            `document.querySelector(${JSON.stringify(oldMath)}).getBoundingClientRect().height`,
          )
        : null;
    if (variant === "text")
      await js(
        `window.originalMarkdown=document.querySelector('.live-text .markdown')`,
      );
    await js(`window.__readingProbe.mark('release')`);
    let endTouch;
    if (moving && screen.mobile) {
      const touch = (type, y) =>
        send("Input.dispatchTouchEvent", {
          type,
          touchPoints: y == null ? [] : [{ x: width * 0.56, y, id: 1 }],
        });
      await touch("touchStart", 512);
      await touch("touchMove", 489);
      await touch("touchMove", 422);
      await js(
        "new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))",
      );
      endTouch = new Promise((r) => setTimeout(r, 240)).then(() =>
        touch("touchEnd"),
      );
    } else if (moving)
      await send("Input.dispatchMouseEvent", {
        type: "mouseWheel",
        x: width * 0.56,
        y: 460,
        deltaX: 0,
        deltaY: 74,
      });
    if (variant !== "move-control") {
      settled = true;
      sessionEvent("ResponseAccepted", {
        turn: 3,
        entry_start: 70,
        entry_end: 71,
        stop_reason: "Stop",
      });
      sessionEvent("Finished", {});
      sse({ type: "operation_finished" });
      await until(
        `!document.querySelector('.live-text')`,
        "live text released through the real history merge",
      );
    }
    if (variant === "text" && !process.env.READING_BASELINE) {
      assert.ok(
        await js(
          `originalMarkdown && originalMarkdown===document.querySelector('.entry-anchor[data-seq="${assistant}"] .markdown')`,
        ),
        "committing plain text keeps the actual streaming Markdown node",
      );
    }
    if (endTouch) await endTouch;
    await new Promise((r) => setTimeout(r, 140));
    for (const image of openImages.splice(0)) {
      image.writeHead(200, { "Content-Type": "image/svg+xml" });
      image.end(bytePNG);
    }
    await js(`window.__readingProbe.mark('delayed-layout-released')`);
    if (variant === "history-font") {
      assert.ok(fontRequests.length, "real delayed math font request");
      for (const { res, file } of fontRequests.splice(0)) {
        res.writeHead(200, { "Content-Type": "font/woff2" });
        res.end(await readFile(file));
      }
      await js("document.fonts.ready.then(()=>true)");
    }
    if (variant === "history-image")
      await until(
        `!!document.querySelector('.entry-anchor[data-seq="${oldMessage}"] .image-ready')`,
        "historical image actually decodes",
      );
    await new Promise((r) => setTimeout(r, 850));
    const result = await js("window.__readingProbe.stop()");
    const release = result.marks[0].t;
    const fontAfter =
      variant === "history-font"
        ? await js(
            `document.querySelector(${JSON.stringify(oldMath)}).getBoundingClientRect().height`,
          )
        : null;
    if (variant === "history-font")
      assert.ok(
        Math.abs(fontAfter - fontBefore) > 2,
        "font load really changes geometry above the read line: " +
          [fontBefore, fontAfter],
      );
    assert.ok(
      result.rows.at(-1).t - result.marks.at(-1).t >= 500,
      "covers late layout plus at least 500ms",
    );
    const before = result.rows.filter((r) => r.t < release).slice(-8);
    assert.equal(before.length, 8);
    const after = result.rows.filter((r) => r.t >= release);
    assert.ok(after.length > 20);
    if (variant !== "move-control")
      assert.ok(
        historyRead.some((r) => r.returned.includes(assistant)),
        "wire contains the committed assistant sequence",
      );
    if (variant === "reference")
      await until(
        `!!document.querySelector('.blob-mention-card')`,
        "stored tool reference projects its real card",
      );
    const y = (r) =>
      r.candidates.length === 1 && r.candidates[0].visible
        ? r.candidates[0].yVisual
        : null;
    const stable = before.map(y).sort((a, b) => a - b),
      baseline = stable[4];
    const max = Math.max(
      ...after.flatMap((r) =>
        y(r) === null ? [] : [Math.abs(y(r) - baseline)],
      ),
    );
    const missing = after.filter((r) => r.candidates.length === 0).length;
    const duplicate = after.filter((r) => r.candidates.length > 1).length;
    const invisible = after.filter(
      (r) => r.candidates.length === 1 && !r.candidates[0].visible,
    ).length;
    const delta = y(after.at(-1)) == null ? null : y(after.at(-1)) - baseline;
    const adjacent = Math.max(
      0,
      ...after
        .slice(1)
        .flatMap((second, index) =>
          y(after[index]) === null || y(second) === null
            ? []
            : [Math.abs(y(second) - y(after[index]))],
        ),
    );
    const worst = after.findIndex(
      (r) => y(r) !== null && Math.abs(y(r) - baseline) === max,
    );
    console.log(
      JSON.stringify({
        width,
        variant,
        baseline,
        max,
        adjacent,
        worst,
        missing,
        duplicate,
        invisible,
        bottom: after.at(-1).gap,
        delta,
      }),
    );
    await writeArtifact(
      `${width}-${variant}.json`,
      JSON.stringify(
        {
          browser,
          screen,
          variant,
          historyRead,
          fontBefore,
          fontAfter,
          baseline,
          max,
          adjacent,
          worst,
          delta,
          missing,
          duplicate,
          invisible,
          ...result,
        },
        null,
        2,
      ),
    );
    await writeScreenshot(send, `${width}-${variant}-after.png`);
    if (variant === "bottom") {
      assert.ok(
        max <= 2 && missing + duplicate + invisible === 0,
        `the status handoff must not move the last line even for a single frame: ${max}`,
      );
      assert.ok(
        after.at(-1).gap <= 2 && y(after.at(-1)) != null,
        "still following the visible real final tail",
      );
    } else if (moving) {
      assert.equal(
        missing + duplicate + invisible,
        0,
        "the moved marker remains uniquely visible",
      );
      if (screen.mobile) {
        assert.ok(
          delta != null && delta < -35 && delta > -120,
          "real touch moves the marker without a fling or snapback: " + delta,
        );
        if (variant === "move-control") mobileControl = delta;
        else if (mobileControl != null)
          assert.ok(
            Math.abs(delta - mobileControl) <= 5,
            `same movement with or without commit: ${delta} vs ${mobileControl}`,
          );
      } else
        assert.ok(
          delta !== null && Math.abs(delta + 74) <= 2,
          "user wheel moves the marker instead of being restored: " + delta,
        );
    } else {
      assert.ok(
        after.slice(-10).flatMap((r) => y(r) ?? []).length === 10 &&
          Math.max(...after.slice(-10).map(y)) -
            Math.min(...after.slice(-10).map(y)) <=
            1,
        "last 10 frames are settled",
      );
      assert.ok(
        stable.every((n) => n !== null) && stable.at(-1) - stable[0] <= 1,
        "precommit settled on visible stable text",
      );
      if (!process.env.READING_RECORD_ONLY) {
        assert.equal(
          missing + duplicate + invisible,
          0,
          "same visible word is present exactly once in every frame",
        );
        assert.ok(
          max <= 2,
          "reading word stays on the same display line: " + max,
        );
      }
    }
  });
}
