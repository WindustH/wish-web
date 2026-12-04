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
  editImage: 'image',
  video: 'video',
  audio: 'audio',
  transcribe: 'mic',
  shell: 'terminal',
  edit: 'file-diff',
  history: 'history-read',
  question: 'question',
  waiting: 'question',
  inspect: 'eye',
  task: 'tasks',
  file: 'file',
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
  [data-glyph='compact'] :deep(svg) {
    animation: work-breathe 2.3s ease-in-out infinite;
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
    transform: translateY(-2px);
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
    opacity: 0.48;
  }
  27% {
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
@keyframes work-breathe {
  0%,
  100% {
    opacity: 1;
  }
  52% {
    opacity: 0.67;
  }
}
@keyframes write-tick {
  0%,
  16%,
  70%,
  100% {
    transform: translate(0, 0);
  }
  39% {
    transform: translate(1px, -1.15px);
  }
  52% {
    transform: translate(-0.4px, 0.35px);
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
