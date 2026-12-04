<script setup lang="ts">
import Icon from '../../ui/components/Icon.vue';
import type { WorkGlyphKind } from './workActivity.ts';

withDefaults(defineProps<{ kind: WorkGlyphKind; size?: number }>(), { size: 20 });
const icons: Partial<Record<WorkGlyphKind, string>> = {
  recovery: 'refresh-cw',
  thinking: 'thinking',
  writing: 'pencil',
  search: 'web-search',
  read: 'web-reader',
  image: 'image',
  video: 'video',
  audio: 'audio',
  edit: 'file-diff',
  history: 'history-read',
  question: 'question',
  waiting: 'question',
  inspect: 'eye',
  task: 'tasks',
  session: 'chat',
  tool: 'tool',
  compact: 'compact',
  queued: 'clock',
  paused: 'pause',
  failed: 'circle-x',
};
</script>

<template>
  <span class="work-glyph" :data-glyph="kind" :style="{ width: `${size}px`, height: `${size}px` }" aria-hidden="true">
    <Icon v-if="icons[kind]" :name="icons[kind]!" :size="size" />
    <svg
      v-else
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="1.75"
      stroke-linecap="round"
      stroke-linejoin="round"
      focusable="false"
    >
      <g v-if="kind === 'prepare'">
        <path
          class="glyph-braces"
          d="M8 4H7a2 2 0 0 0-2 2v3c0 1.7-.9 3-2.2 3C4.1 12 5 13.3 5 15v3a2 2 0 0 0 2 2h1m8-16h1a2 2 0 0 1 2 2v3c0 1.7.9 3 2.2 3-1.3 0-2.2 1.3-2.2 3v3a2 2 0 0 1-2 2h-1"
        />
        <path class="glyph-parameter" d="M9.5 8.5h3.5" />
        <path class="glyph-parameter later" d="M9.5 12h5" />
        <path class="glyph-parameter last" d="M9.5 15.5h2.5" />
      </g>
      <g v-else-if="kind === 'working'" class="glyph-beads" fill="currentColor" stroke="none">
        <circle cx="5.5" cy="12" r="1.55" />
        <circle cx="12" cy="12" r="1.55" />
        <circle cx="18.5" cy="12" r="1.55" />
      </g>
      <g v-else-if="kind === 'editImage'">
        <path d="M12 5H6a3 3 0 0 0-3 3v10a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3M5.5 16l3-3 3 3" />
        <path
          class="glyph-brush"
          d="m12.2 13.8 1.1-4L19.6 3.5a1.8 1.8 0 0 1 2.5 2.5l-6.3 6.4Z"
          fill="currentColor"
          fill-opacity=".2"
        />
      </g>
      <g v-else-if="kind === 'transcribe'">
        <path d="M3 9v5m3-8v11m3-8v5" />
        <path class="glyph-type" d="M13 8h8m-8 5h6m-6 5h8" />
      </g>
      <g v-else-if="kind === 'shell'">
        <rect x="3" y="4" width="18" height="16" rx="3" fill="currentColor" fill-opacity=".12" />
        <path d="m6.5 9 3.5 3-3.5 3" />
        <path class="glyph-type" d="M13 15h5" />
      </g>
      <g v-else-if="kind === 'file'">
        <path d="M14 3H6a1.5 1.5 0 0 0-1.5 1.5v15A1.5 1.5 0 0 0 6 21h12a1.5 1.5 0 0 0 1.5-1.5V8.5ZM14 3v5.5h5.5" />
        <path class="glyph-file-scan" d="M7 14h10" />
      </g>
      <path v-else-if="kind === 'completed'" d="m5 12 4.5 4.5L19 7" />
      <rect
        v-else-if="kind === 'stopped'"
        x="6.25"
        y="6.25"
        width="11.5"
        height="11.5"
        rx="2"
        fill="currentColor"
        stroke="none"
      />
      <circle v-else cx="12" cy="12" r="3" />
    </svg>
  </span>
</template>

<style scoped>
.work-glyph {
  display: inline-grid;
  place-items: center;
  flex: none;
}
.work-glyph > svg {
  width: 100%;
  height: 100%;
}
.glyph-parameter {
  stroke-width: 1.4;
}
@media (prefers-reduced-motion: no-preference) {
  .glyph-parameter {
    animation: parameter-land 2.35s cubic-bezier(0.2, 0.6, 0.28, 1) infinite backwards;
  }
  .glyph-parameter.later {
    animation-delay: 150ms;
  }
  .glyph-parameter.last {
    animation-delay: 300ms;
  }
  .glyph-beads circle {
    animation: work-beat 1.75s ease-in-out infinite;
  }
  .glyph-beads circle:nth-child(2) {
    animation-delay: 140ms;
  }
  .glyph-beads circle:nth-child(3) {
    animation-delay: 280ms;
  }
  [data-glyph='thinking'] :deep(.thought-point) {
    animation: thought-sweep 3.2s linear infinite;
  }
  [data-glyph='thinking'] :deep(.thought-glint) {
    transform-box: fill-box;
    transform-origin: center;
    animation: thought-catch 3.2s ease-in-out infinite;
  }
  [data-glyph='thinking'] :deep(.thought-trail) {
    stroke-opacity: 0.46;
  }
  [data-glyph='compact'] :deep(path) {
    transform-origin: 12px 12px;
    animation: press-in 1.45s ease-in-out infinite;
  }
  [data-glyph='search'] :deep(circle),
  [data-glyph='search'] :deep(path:last-child),
  [data-glyph='inspect'] :deep(circle) {
    animation: look-around 1.7s ease-in-out infinite;
  }
  [data-glyph='read'] :deep(path:last-child),
  [data-glyph='history'] :deep(path:last-child),
  .glyph-file-scan {
    animation: scan-page 1.6s ease-in-out infinite;
  }
  [data-glyph='image'] :deep(path:last-child),
  [data-glyph='edit'] :deep(path:last-child),
  [data-glyph='task'] :deep(path) {
    stroke-dasharray: 24;
    animation: draw-line 1.65s ease-in-out infinite;
  }
  .glyph-brush {
    animation: brush-stroke 1.45s ease-in-out infinite;
  }
  [data-glyph='audio'] :deep(path) {
    transform-origin: 12px 12px;
    animation: sound-wave 0.85s ease-in-out infinite alternate;
  }
  [data-glyph='audio'] :deep(path:nth-child(2n)) {
    animation-delay: -0.55s;
  }
  [data-glyph='audio'] :deep(path:nth-child(3)) {
    animation-delay: -0.3s;
  }
  .glyph-type {
    stroke-dasharray: 8;
    animation: type-line 1.45s steps(4) infinite;
  }
  [data-glyph='video'] :deep(path:last-child) {
    animation: advance-frame 1.5s ease-in-out infinite;
  }
  [data-glyph='session'] :deep(path:last-child) {
    animation: hop 1.35s ease-in-out infinite;
  }
  [data-glyph='question'] :deep(svg),
  [data-glyph='waiting'] :deep(path:last-child) {
    animation: hop 1.65s ease-in-out infinite;
  }
  [data-glyph='tool'] :deep(svg) {
    transform-origin: 27% 74%;
    animation: wrench-turn 1.45s ease-in-out infinite;
  }
  [data-glyph='queued'] :deep(path) {
    transform-origin: 12px 12px;
    animation: clock-turn 3.6s steps(8) infinite;
  }
  [data-glyph='writing'] :deep(svg) {
    animation: write-tick 1.9s ease-in-out infinite;
  }
  [data-glyph='recovery'] :deep(svg) {
    animation: recover-tick 2.2s cubic-bezier(0.45, 0, 0.22, 1) infinite;
  }
}
@keyframes parameter-land {
  0%,
  5% {
    opacity: 0.28;
    transform: translateY(-3.2px) scaleX(0.55);
  }
  19%,
  76% {
    opacity: 1;
    transform: translateY(0);
  }
  89%,
  100% {
    opacity: 0.28;
    transform: translateY(0);
  }
}
@keyframes work-beat {
  0%,
  65%,
  100% {
    opacity: 0.55;
    transform: translateY(1px);
  }
  27% {
    transform: translateY(-3.2px);
    opacity: 1;
  }
}
/* The point rounds the open lower arc and lifts away; only then does the main spark catch the light. */
@keyframes thought-sweep {
  0%,
  8% {
    opacity: 0;
    transform: translate(-14.2px, 8.1px);
  }
  17% {
    opacity: 1;
    transform: translate(-15.9px, 10.3px);
  }
  24% {
    transform: translate(-16.5px, 12.3px);
  }
  31% {
    transform: translate(-15.4px, 14.1px);
  }
  40% {
    transform: translate(-12px, 14.6px);
  }
  50% {
    transform: translate(-7.1px, 12.9px);
  }
  62% {
    transform: translate(-2.2px, 9.5px);
  }
  72% {
    transform: translate(0.5px, 5.9px);
  }
  78% {
    transform: translate(0.8px, 3.7px);
  }
  88%,
  92% {
    opacity: 1;
    transform: translate(0, 0);
  }
  100% {
    opacity: 0;
    transform: translate(-0.5px, -0.7px);
  }
}
@keyframes thought-catch {
  0%,
  55%,
  100% {
    transform: rotate(-3deg) scale(0.93);
    opacity: 0.84;
  }
  84% {
    transform: rotate(4deg) scale(1.05);
    opacity: 1;
  }
}
@keyframes press-in {
  0%,
  100% {
    transform: scaleY(1.05);
  }
  52% {
    transform: scaleY(0.5);
  }
}
@keyframes look-around {
  0%,
  100% {
    transform: translate(-3px, -1px);
  }
  44% {
    transform: translate(1.6px, -2px);
  }
  73% {
    transform: translate(0, 1.3px);
  }
}
@keyframes scan-page {
  0%,
  100% {
    transform: translateY(-2.6px);
  }
  60% {
    transform: translateY(2.2px);
  }
}
@keyframes draw-line {
  0% {
    stroke-dashoffset: 24;
  }
  74%,
  100% {
    stroke-dashoffset: 0;
  }
}
@keyframes brush-stroke {
  0%,
  100% {
    transform: translate(-2px, 2px);
  }
  46% {
    transform: translate(1px, -1px);
  }
  68% {
    transform: translate(0, 1px);
  }
}
@keyframes sound-wave {
  from {
    transform: scaleY(0.38);
  }
  to {
    transform: scaleY(1.2);
  }
}
@keyframes type-line {
  0% {
    stroke-dashoffset: 8;
  }
  70%,
  100% {
    stroke-dashoffset: 0;
  }
}
@keyframes advance-frame {
  0% {
    transform: translateX(-2.5px);
    opacity: 0.35;
  }
  65% {
    opacity: 1;
  }
  100% {
    transform: translateX(2.2px);
  }
}
@keyframes hop {
  0%,
  80%,
  100% {
    transform: translateY(1px);
  }
  40% {
    transform: translateY(-2.5px);
  }
}
@keyframes wrench-turn {
  0%,
  90%,
  100% {
    transform: rotate(-12deg);
  }
  53% {
    transform: rotate(15deg);
  }
}
@keyframes clock-turn {
  to {
    transform: rotate(360deg);
  }
}
@keyframes write-tick {
  0%,
  100% {
    transform: translate(-2px, 1px);
  }
  30% {
    transform: translate(0.5px, -2px);
  }
  48% {
    transform: translate(0, 1px);
  }
  68% {
    transform: translate(2px, -1.5px);
  }
}
@keyframes recover-tick {
  0% {
    transform: rotate(0);
  }
  67%,
  100% {
    transform: rotate(360deg);
  }
}
</style>
