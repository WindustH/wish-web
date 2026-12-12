// Android keeps the WebView inside the system/IME insets. Continue the same
// composited surface through the two native margins, without moving any controls.
import { defineComponent, h, onMounted, onUnmounted, onUpdated, ref } from 'vue';
import { androidSystemBars } from '../platform/native.ts';

const layers = new Set<HTMLElement>();
let surface = '';
let last = '';
let frame = 0;
let paint: CanvasRenderingContext2D | null = null;

export function setAndroidSurfaceColor(color: string) {
  if (!androidSystemBars()) return;
  surface = color;
  schedule();
}
function schedule() {
  if (!frame && surface) frame = requestAnimationFrame(sync);
}
function sync() {
  frame = 0;
  const bridge = androidSystemBars();
  if (!bridge) return;
  let top = surface,
    bottom = surface;
  if (layers.size) {
    // Two offscreen pixels use the browser's own CSS color parser and alpha
    // blending. No screenshots, document-wide observers or idle polling.
    if (!paint) {
      const canvas = document.createElement('canvas');
      canvas.width = 2;
      canvas.height = 1;
      paint = canvas.getContext('2d', { willReadFrequently: true });
    }
    if (!paint) return;
    paint.globalAlpha = 1;
    paint.fillStyle = surface;
    paint.fillRect(0, 0, 2, 1);
    const ordered = Array.from(layers, (el) => ({ el, css: getComputedStyle(el) })).sort(
      (a, b) => Number(a.css.zIndex) - Number(b.css.zIndex),
    );
    for (const { el, css } of ordered) {
      if (!el.isConnected || css.display === 'none' || css.visibility === 'hidden') continue;
      const moving = el.getAnimations().some((a) => a.playState === 'running');
      if (moving) schedule();
      else if (el.dataset.state === 'closed') continue;
      const edge = el.dataset.surface;
      // A full page covers both edges. A bottom sheet covers the lower one.
      paint.globalAlpha = 1;
      paint.fillStyle = surface;
      if (edge === 'page' || edge === 'sheet') paint.fillRect(edge === 'page' ? 0 : 1, 0, 2, 1);
      if (edge !== 'page') {
        paint.globalAlpha = Number(css.opacity);
        paint.fillStyle = css.backgroundColor;
        paint.fillRect(0, 0, edge === 'sheet' ? 1 : 2, 1);
      }
    }
    const pixels = paint.getImageData(0, 0, 2, 1).data;
    const hex = (i: number) =>
      '#' + Array.from(pixels.subarray(i, i + 3), (v) => v.toString(16).padStart(2, '0')).join('');
    top = hex(0);
    bottom = hex(4);
  }
  const colors = `${top},${bottom}`;
  if (colors !== last) {
    bridge.postMessage(colors);
    last = colors;
  }
}

// Render the actual Reka overlay element, so its presence, exits, nested dialogs
// and gesture-driven opacity all follow the same lifecycle as the visible scrim.
export const scrimSurface = androidSystemBars()
  ? defineComponent({
      setup() {
        const node = ref<HTMLElement>();
        onMounted(() => {
          const el = node.value!;
          layers.add(el);
          schedule();
          onUnmounted(() => {
            layers.delete(el);
            schedule();
          });
        });
        onUpdated(schedule);
        return () => h('div', { ref: node, onAnimationstart: schedule, onAnimationend: schedule });
      },
    })
  : 'div';
