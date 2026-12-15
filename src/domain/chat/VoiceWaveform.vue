<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { useReducedMotion } from '../../ui/motion/reducedMotion.ts';

const props = defineProps<{ stream: MediaStream; started: number }>();
const canvas = ref<HTMLCanvasElement>();
const reduced = useReducedMotion();
const available = ref(true);
const step = 4;
const barsPerSecond = 16;
// Store a bounded envelope, never a second recording. A fixed time scale lets
// the view change width or pixel density without stretching earlier samples.
const levels = new Float32Array(256);
let audio: AudioContext | undefined;
let source: MediaStreamAudioSourceNode | undefined;
let frame = 0;
function release() {
  cancelAnimationFrame(frame);
  source?.disconnect();
  source = undefined;
  void audio?.close().catch(() => {});
  audio = undefined;
}
onBeforeUnmount(release);

onMounted(() => {
  const el = canvas.value!;
  const ctx = el.getContext('2d');
  if (!ctx) {
    available.value = false;
    return;
  }
  // The recorder owns the tracks. Analysis has no route to the speakers and
  // must not prevent recording on devices without a working Web Audio graph.
  let analyser: AnalyserNode;
  try {
    audio = new AudioContext();
    source = audio.createMediaStreamSource(props.stream);
    analyser = audio.createAnalyser();
    analyser.fftSize = audio.sampleRate > 48000 ? 4096 : 2048;
    source.connect(analyser);
    if (audio.state === 'suspended') {
      void audio.resume().catch(() => {
        available.value = false;
        release();
      });
    }
  } catch {
    available.value = false;
    release();
    return;
  }
  const samples = new Float32Array(analyser.fftSize);
  let last = -1;
  let sampled = -Infinity;
  let painted = -Infinity;
  const draw = (now: number) => {
    frame = requestAnimationFrame(draw);
    if (now - sampled < 30) return;
    sampled = now;
    const seconds = Math.max(0, now - props.started) / 1000;
    const position = seconds * barsPerSecond;
    const index = Math.floor(position);
    analyser.getFloatTimeDomainData(samples);
    let energy = 0;
    for (const sample of samples) energy += sample * sample;
    // RMS in dB, with a quiet floor so silence stays flat.
    const level = Math.min(1, Math.max(0, (10 * Math.log10(energy / samples.length) + 60) / 54));
    for (let i = Math.max(last + 1, index - levels.length + 1); i <= index; i++) levels[i % levels.length] = 0;
    last = index;
    levels[index % levels.length] = Math.max(levels[index % levels.length], level);
    if (reduced.value && now - painted < 200) return;
    painted = now;
    const w = el.clientWidth,
      h = el.clientHeight;
    const dpr = devicePixelRatio || 1;
    if (el.width !== Math.round(w * dpr)) el.width = Math.round(w * dpr);
    if (el.height !== Math.round(h * dpr)) el.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const middle = w / 2;
    const y = (h - 16) / 2;
    const style = getComputedStyle(el);
    ctx.strokeStyle = ctx.fillStyle = style.color;
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    ctx.font = `10px ${style.fontFamily}`;
    ctx.textAlign = 'center';
    const head = reduced.value ? index : position;
    const radius = Math.ceil(middle / step);
    for (let i = index - radius; i <= index + radius; i++) {
      const x = middle + (i - head) * step;
      const recorded = i >= 0 && i <= index && index - i < levels.length;
      const half = recorded ? 1 + levels[i % levels.length] * (y - 5) : 1;
      ctx.globalAlpha = recorded ? 0.88 : 0.16;
      ctx.beginPath();
      ctx.moveTo(x, y - half);
      ctx.lineTo(x, y + half);
      ctx.stroke();
      if (i >= 0 && i % barsPerSecond === 0) {
        const t = i / barsPerSecond;
        ctx.globalAlpha = recorded ? 0.58 : 0.34;
        ctx.fillText(`${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`, x, h - 2);
      }
    }
  };
  frame = requestAnimationFrame(draw);
});
</script>

<template>
  <div v-if="available" class="voice-timeline" aria-hidden="true">
    <canvas ref="canvas" />
  </div>
</template>

<style scoped>
.voice-timeline {
  position: relative;
  height: 66px;
  width: 100%;
  mask-image: linear-gradient(90deg, transparent, black 7%, black 93%, transparent);
}
canvas {
  display: block;
  width: 100%;
  height: 100%;
  color: var(--fg-muted);
}
.voice-timeline::after {
  content: '';
  position: absolute;
  inset: 0 auto 16px 50%;
  transform: translateX(-50%);
  width: 2px;
  border-radius: 2px;
  background: var(--danger);
}
</style>
