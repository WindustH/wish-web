// Paint-based regression. Real production fonts, RecentSessions and SessionList;
// bounding rectangles only crop the PNG. The measured y values come from pixels.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, resolve } from "node:path";
import { browserSession } from "./browserFixture.mjs";
import { writeArtifact } from "../artifacts.mjs";

const screenCases = [
  { width: 390, height: 844, deviceScaleFactor: 1, mobile: true },
  { width: 390, height: 844, deviceScaleFactor: 2.625, mobile: true },
  {
    width: 360,
    height: 800,
    deviceScaleFactor: 2.75,
    mobile: true,
    textScale: 1.25,
  },
  { width: 1100, height: 840, deviceScaleFactor: 1, mobile: false },
];
const names = [
  "# Web Audit",
  "# Web Worker",
  "# Core Audit",
  "# Core Worker",
  "# xjtulms",
  "# 中文对齐",
  "# Core Worker · 中文",
  "# 会话 进度",
  "# 排队测试",
  "# 停止",
];
const expected = [
  "working",
  "working",
  "idle",
  "working",
  "idle",
  "working",
  "completed",
  "failed",
  "queued",
  "stopped",
];
const root = resolve(process.env.INK_DIST_ROOT || process.cwd(), "dist");
const defaults = { provider: "fixture", model: "review", tools: {}, cwd: "/" };
const provider = {
  enabled: true,
  base_url: "http://127.0.0.1/",
  protocol: "openai_chat",
  path: "/v1/chat/completions",
  auth: "none",
  models: { review: {} },
};
const contentTypes = {
  ".js": "text/javascript",
  ".css": "text/css",
  ".woff2": "font/woff2",
  ".svg": "image/svg+xml",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json",
  ".png": "image/png",
  ".ico": "image/x-icon",
};
const json = (res, body) => {
  res.writeHead(200, {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
  });
  res.end(JSON.stringify(body));
};
const now = Date.now();
const sessions = names.map((name, i) => ({
  kind: "session",
  parent: null,
  pinned: false,
  session: {
    id: `case-${i}`,
    name,
    provider: "fixture",
    revision: 1,
    created_at: now - i,
    updated_at: now - i,
  },
  status: {
    config: { model: "review", tools: [] },
    running: expected[i] === "working",
    phase:
      expected[i] === "queued"
        ? "Ready"
        : expected[i] === "stopped"
          ? "Suspended"
          : "Idle",
    queue_count: expected[i] === "queued" ? 1 : 0,
    ...(["completed", "failed", "stopped"].includes(expected[i])
      ? {
          last_run: {
            sequence: i + 1,
            outcome: expected[i] === "stopped" ? "interrupted" : expected[i],
          },
          unseen_completion:
            expected[i] === "completed"
              ? { sequence: i + 1, token: "fixture" }
              : null,
        }
      : {}),
  },
}));
let sample = 0;
const httpServer = createServer(async (req, res) => {
  const url = new URL(req.url, "http://127.0.0.1"),
    path = url.pathname;
  if (path === "/api/events") {
    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-store",
    });
    res.write('data: {"type":"snapshot"}\n\n');
    return;
  }
  if (path === "/api/version")
    return json(res, { name: "wish", version: "0.0.0-fixture", api_contract: 5 });
  if (path === "/api/config")
    return json(res, {
      config: { defaults, providers: { fixture: provider } },
    });
  if (path === "/api/defaults") return json(res, { defaults });
  if (path === "/api/providers")
    return json(res, { items: [{ id: "fixture", ...provider }] });
  if (path === "/api/providers/fixture")
    return json(res, { models: provider.models });
  if (path === "/api/conversations")
    return json(res, {
      items: url.searchParams.get("flat")
        ? sessions.slice(sample * 5, sample * 5 + 5)
        : sessions,
      next: null,
    });
  if (path.startsWith("/api/")) return json(res, { items: [], next: null });
  const file =
    path === "/" ? resolve(root, "index.html") : resolve(root, "." + path);
  try {
    const contents = await readFile(file);
    res.writeHead(200, {
      "Content-Type": contentTypes[extname(file)] || "text/html",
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

// Read visible contrast in a pixel crop of a completed compositor screenshot.
// Local flat row background is estimated from the crop's edges. No DOM writes.
async function ink(data, crops, dpr) {
  const png = await createImageBitmap(
    await (await fetch("data:image/png;base64," + data)).blob(),
  );
  const canvas = new OffscreenCanvas(png.width, png.height),
    ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(png, 0, 0);
  const read = ([x, y, w, h]) => {
    const left = Math.round(x * dpr),
      top = Math.round(y * dpr),
      width = Math.round(w * dpr),
      height = Math.round(h * dpr);
    const v = ctx.getImageData(left, top, width, height).data;
    const lines = [];
    let sum = 0,
      weighted = 0;
    for (let i = 0; i < height; i++) {
      let contrast = 0;
      for (let j = 1; j < width - 1; j++) {
        const a = 4 * (i * width + j),
          b = 4 * (i * width);
        contrast += Math.max(
          0,
          Math.max(
            Math.abs(v[a] - v[b]),
            Math.abs(v[a + 1] - v[b + 1]),
            Math.abs(v[a + 2] - v[b + 2]),
          ) - 15,
        );
      }
      if (contrast > 20) lines.push(top + i + 0.5);
      sum += contrast;
      weighted += contrast * (top + i + 0.5);
    }
    if (lines.length < 2) return null;
    return {
      start: lines[0] / dpr,
      end: lines.at(-1) / dpr,
      center: (lines[0] + lines.at(-1)) / 2 / dpr,
      weighted: weighted / sum / dpr,
    };
  };
  return crops.map((row) => ({
    id: row.id,
    title: read(row.title),
    glyph: read(row.glyph),
    menu: row.menu ? read(row.menu) : null,
  }));
}
const frame =
  "new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))";
const median = (values) =>
  [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];

for (const screen of screenCases.filter(
  (s) => !process.env.INK_QUICK || s.deviceScaleFactor === 2.625,
)) {
  for (const theme of ["dark", "light"].filter(
    (t) => !process.env.INK_QUICK || t === "dark",
  )) {
    for (sample = 0; sample < (screen.mobile ? 2 : 1); sample++)
      await browserSession(server, async ({ send, js, until, port }) => {
        const { textScale, ...metrics } = screen;
        await send("Emulation.setDeviceMetricsOverride", metrics);
        await send("Emulation.setTouchEmulationEnabled", {
          enabled: screen.mobile,
        });
        await send("Emulation.setEmulatedMedia", {
          features: [
            { name: "prefers-color-scheme", value: theme },
            { name: "prefers-reduced-motion", value: "reduce" },
          ],
        });
        await send("Emulation.setUserAgentOverride", {
          userAgent: (await send("Browser.getVersion")).userAgent,
          acceptLanguage: "zh-CN,zh,en",
        });
        await send("DOM.enable");
        await send("CSS.enable");
        const address = `http://127.0.0.1:${port}/`;
        const listModes = screen.mobile
          ? sample === 0
            ? ["recent", "all"]
            : ["recent"]
          : ["all"];
        if (screen.textScale)
          await send("Page.addScriptToEvaluateOnNewDocument", {
            source: `if(location.protocol==='http:')localStorage.setItem('wish-webui.v1.pref.textSize',${JSON.stringify(String(screen.textScale))});`,
          });
        for (const mode of listModes) {
          if (screen.mobile && mode === "all")
            await js(`document.querySelector('.recent-all').click()`);
          else
            await send("Page.navigate", {
              url:
                address + (mode === "recent" ? "#/sessions" : "#/sessions/all"),
            });
          const scope =
            mode === "recent" ? ".recent-sessions" : "#session-list";
          await until(
            `document.querySelectorAll('${scope} [data-session-id]').length >= ${mode === "recent" ? 5 : 10}`,
            "production rows: " + mode,
          );
          await until(
            `document.fonts.check('500 15px "Montserrat Variable"', '# Core Worker') && [...document.fonts].some(f=>f.family.includes('Sarasa') && f.status==='loaded')`,
            "app fonts loaded",
          );
          await js("document.fonts.ready.then(()=>true)");
          await until(
            `(() => {const e=document.querySelector('${scope} .sl-name');if(!e)return false;const b=e.getBoundingClientRect();return e.contains(document.elementFromPoint(b.x+7,b.y+b.height/2));})()`,
            "viewport paints the intended active list",
          );
          await js(frame);
          const rows = await js(`(() => {
          const box=e=>{const b=e.getBoundingClientRect();return [b.x-2,b.y,b.width+4,b.height]};
          return Array.from(document.querySelectorAll('${scope} [data-session-id]')).map(row=>{
            const title=row.querySelector('.sl-name .fade-text-content'),glyph=row.querySelector('.sl-status svg'),menu=row.querySelector('.sl-menu-trigger svg');
            if(!title || !glyph) return null;
            const style=getComputedStyle(title), r=title.getBoundingClientRect();
            if(r.top<0||r.bottom>innerHeight) return null;
            return {id:row.dataset.sessionId, name:title.textContent, kind:row.querySelector('[data-glyph]').dataset.glyph, title:box(title),glyph:box(glyph),menu:menu&&Number(getComputedStyle(menu.closest('button')).opacity)>0.98?box(menu):null,family:style.fontFamily,size:style.fontSize,weight:style.fontWeight};
          }).filter(Boolean);
        })()`);
          assert.ok(
            rows.length >= 5,
            `at least five visible titles in ${mode}`,
          );
          const { root: dom } = await send("DOM.getDocument");
          for (const row of rows) {
            assert.equal(row.kind, expected[Number(row.id.split("-")[1])]);
            const { nodeId } = await send("DOM.querySelector", {
              nodeId: dom.nodeId,
              selector: `${scope} [data-session-id="${row.id}"] .fade-text-content`,
            });
            row.platformFonts = (
              await send("CSS.getPlatformFontsForNode", { nodeId })
            ).fonts;
          }
          const dpr = await js("devicePixelRatio");
          const shot = await send("Page.captureScreenshot", { format: "png" });
          const pixels = await js(
            `(${ink.toString()})(${JSON.stringify(shot.data)},${JSON.stringify(rows)},${dpr})`,
          );
          const report = rows.map((row, i) => ({
            ...row,
            ...{ counts: pixels[i] },
            delta:
              pixels[i].glyph && pixels[i].title
                ? pixels[i].glyph.center - pixels[i].title.center
                : null,
          }));
          const prefix = `${screen.width}-${screen.deviceScaleFactor}-${theme}-${sample}-${mode}`;
          const ordinary = report.filter(
            (r) =>
              ![
                "case-4",
                "case-5",
                "case-6",
                "case-7",
                "case-8",
                "case-9",
              ].includes(r.id),
          );
          const metric = median(
            ordinary.length
              ? ordinary.map((r) => r.delta)
              : report.map((r) => r.delta),
          );
          const record = {
            chrome: await send("Browser.getVersion"),
            screen,
            dpr,
            theme,
            mode,
            docLang: await js("document.documentElement.lang"),
            metric,
            rows: report,
          };
          console.log(
            prefix,
            metric,
            report.map((r) => [r.name, r.kind, Number(r.delta?.toFixed(2))]),
          );
          await writeArtifact(
            `${prefix}.json`,
            JSON.stringify(record, null, 2),
          );
          await writeArtifact(
            `${prefix}.png`,
            Buffer.from(shot.data, "base64"),
          );
          assert.ok(
            report.every((r) => r.delta !== null),
            "every title and left glyph have contrasting ink",
          );
          // The trailing menu is deliberately absent in the supplied resting
          // mobile screenshot. Keep reporting its painted pixels if visible;
          // do not make a menu appear or change the list to measure the left.
          if (!process.env.INK_RECORD_ONLY && screen.mobile) {
            assert.ok(
              Math.abs(metric) <= (dpr === 1 ? 1 : 0.85),
              `optical center median: ${metric}`,
            );
            assert.ok(
              report.every((r) => Math.abs(r.delta) <= 2.1),
              "no visually unrelated glyph strays far above or below the title",
            );
          }
        }
      });
  }
}
