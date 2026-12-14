// Exercise the actual addon with Yazi's grid-of-placements protocol at fractional cell height.
import assert from "node:assert/strict";
import { browserFixture } from "./browserFixture.mjs";

function mount(Terminal, ImageAddon) {
  const term = new Terminal({
    cols: 60,
    rows: 30,
    fontSize: 15,
    allowProposedApi: true,
  });
  term.options.lineHeight = 1.17;
  const addon = new ImageAddon({ kittySupport: true });
  term.loadAddon(addon);
  const write = (s) => new Promise((resolve) => term.write(s, resolve));
  const kgp = (s, data = "") => "\x1b_Gq=2," + s + ";" + data + "\x1b\\";
  const move = (x, y) => "\x1b[" + (y + 1) + ";" + (x + 1) + "H";
  let decodes = 0;
  const bitmap = window.createImageBitmap.bind(window);
  window.createImageBitmap = (src, ...rest) => {
    if (src instanceof Blob || src instanceof ImageData) decodes++;
    return bitmap(src, ...rest);
  };
  const frame = () =>
    new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const cols = 24,
    rows = 16;
  const canvas = document.createElement("canvas");
  canvas.width = 480;
  canvas.height = 320;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#ff0000";
  ctx.fillRect(0, 0, 480, 320);
  const data = canvas.toDataURL().split(",")[1];
  async function draw() {
    term.open(document.querySelector("#term"));
    await frame();
    await write("\x1b[?1049h" + kgp("a=t,i=19,f=100", data));
    let placements = "";
    for (let y = 0; y < rows; y++)
      for (let x = 0; x < cols; x++)
        placements +=
          move(x + 2, y + 2) +
          kgp(
            "a=p,C=1,i=19,p=" +
              (1 + x + y * cols) +
              ",c=1,r=1,x=" +
              20 * x +
              ",y=" +
              20 * y +
              ",w=20,h=20",
          );
    const start = performance.now();
    await write(placements);
    await frame();
    const layer = document.querySelector("canvas.xterm-image-layer-top");
    const pixels = layer
      .getContext("2d")
      .getImageData(0, 0, layer.width, layer.height);
    const cell = term.dimensions.css.cell;
    let holes = 0;
    for (
      let y = Math.ceil(2 * cell.height) + 1;
      y < Math.floor((rows + 2) * cell.height) - 1;
      y++
    )
      for (
        let x = Math.ceil(2 * cell.width) + 1;
        x < Math.floor((cols + 2) * cell.width) - 1;
        x++
      ) {
        const i = 4 * (y * pixels.width + x);
        if (pixels.data[i] !== 255 || pixels.data[i + 3] !== 255) holes++;
      }
    return { ms: Math.round(performance.now() - start), decodes, holes, cell };
  }
  async function sendAndSample(sequence, points) {
    await write(sequence);
    await frame();
    return points.map(([x, y]) => color(x, y));
  }
  function color(x, y) {
    const layer = document.querySelector("canvas.xterm-image-layer-top");
    if (!layer) return [0, 0, 0, 0];
    const cell = term.dimensions.css.cell;
    return [
      ...layer
        .getContext("2d")
        .getImageData(
          Math.floor((x + 0.5) * cell.width),
          Math.floor((y + 0.5) * cell.height),
          1,
          1,
        ).data,
    ];
  }
  async function replaceUpload() {
    ctx.clearRect(0, 0, 480, 320);
    ctx.fillStyle = "#0000ff";
    ctx.fillRect(240, 0, 240, 320);
    await write(
      kgp("a=t,i=19,f=100", canvas.toDataURL().split(",")[1]) +
        move(1, 1) +
        kgp("a=p,C=1,i=19,p=1,x=240,w=240,c=1,r=1") +
        move(2, 1) +
        kgp("a=p,C=1,i=19,p=2,x=0,w=240,c=1,r=1"),
    );
    await frame();
    return [color(1, 1), color(2, 1), color(4, 2), decodes];
  }
  window.fixture = {
    draw,
    write,
    kgp,
    move,
    frame,
    color,
    replaceUpload,
    sendAndSample,
  };
}

const html = `<div id="term"></div><script type="module">
import { Terminal } from '@xterm/xterm';
import { ImageAddon } from '@xterm/addon-image';
import '@xterm/xterm/css/xterm.css';
${mount.toString()}
mount(Terminal, ImageAddon);
</script>`;
await browserFixture(html, async ({ js, send }) => {
  await send("Emulation.setDeviceMetricsOverride", {
    width: 1100,
    height: 800,
    deviceScaleFactor: 1.25,
    mobile: false,
  });
  await js("fixture.frame()");
  const draw = await js("fixture.draw()");
  console.log("Kitty 384 placements", draw);
  const removed = await js(
    "fixture.sendAndSample(fixture.kgp('a=d,d=i,i=19,p=1'), [[2,2],[3,2]])",
  );
  const reused = await js(
    "fixture.sendAndSample(fixture.move(1,1)+fixture.kgp('a=p,C=1,i=19,p=2,c=1,r=1'), [[1,1],[3,2]])",
  );
  const replaced = await js("fixture.replaceUpload()");
  await js("fixture.write(fixture.kgp('a=d,d=I,i=19')).then(fixture.frame)");
  const remaining = await js(
    "!!document.querySelector('canvas.xterm-image-layer-top')",
  );
  assert.ok(
    !Number.isInteger(draw.cell.height),
    "fractional cell height exercised",
  );
  assert.equal(draw.decodes, 1);
  assert.equal(draw.holes, 0);
  assert.deepEqual(removed, [
    [0, 0, 0, 0],
    [255, 0, 0, 255],
  ]);
  assert.deepEqual(reused, [
    [255, 0, 0, 255],
    [0, 0, 0, 0],
  ]);
  assert.deepEqual(replaced, [[0, 0, 255, 255], [0, 0, 0, 0], [0, 0, 0, 0], 2]);
  assert.equal(remaining, false);
});
