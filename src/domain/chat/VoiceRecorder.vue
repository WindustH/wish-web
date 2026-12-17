<script setup lang="ts">
import { computed, ref, watch, onBeforeUnmount } from 'vue';
import { tr } from '../../core/i18n/tr.ts';
import { toast } from '../../ui/toast.ts';
import Icon from '../../ui/components/Icon.vue';
import { useBackLayer } from '../../ui/composables/useBackLayer.ts';
import VoiceWaveform from './VoiceWaveform.vue';
import { maxVoiceSeconds, voiceWav } from './voiceRecording.ts';

const props = defineProps<{ shortcut: boolean }>();
const emit = defineEmits<{ recorded: [bytes: ArrayBuffer, direct: boolean] }>();
const state = ref<'idle' | 'requesting' | 'recording' | 'encoding'>('idle');
const elapsed = ref(0);
const clock = computed(() => Math.floor(elapsed.value / 60) + ':' + String(elapsed.value % 60).padStart(2, '0'));
// Capture from pointer-down so the first syllable isn't lost while we distinguish
// a tap (keep recording for review) from a hold (send only on deliberate release).
const intent = ref<'pending' | 'review' | 'hold' | 'send'>('review');
const cancelTarget = ref<HTMLButtonElement>();
const overCancel = ref(false);
let press: { id: number; x: number; y: number; timer: number } | undefined;
let capped: ArrayBuffer | undefined;
function beginPress(event: PointerEvent) {
  if (!event.isPrimary || event.button !== 0 || state.value !== 'idle') return;
  event.preventDefault();
  (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
  press = {
    id: event.pointerId,
    x: event.clientX,
    y: event.clientY,
    timer: window.setTimeout(() => {
      intent.value = 'hold';
    }, 320),
  };
  window.addEventListener('blur', cancel);
  intent.value = 'pending';
  void start();
}
function clearPress() {
  clearTimeout(press?.timer);
  window.removeEventListener('blur', cancel);
  press = undefined;
  overCancel.value = false;
}
function movePress(event: PointerEvent) {
  if (press?.id !== event.pointerId) return;
  const moved = Math.hypot(event.clientX - press.x, event.clientY - press.y);
  if (intent.value === 'pending') {
    if (moved > 20) cancel();
    return;
  }
  // The keyboard may retract and move the entire composer under a stationary
  // finger. Only a slide can select Cancel. Give the small circle a touch margin.
  const box = cancelTarget.value?.getBoundingClientRect();
  overCancel.value =
    !!box &&
    moved > 16 &&
    Math.hypot(event.clientX - box.left - box.width / 2, event.clientY - box.top - box.height / 2) <=
      box.width / 2 + 14;
}
function endPress(event: PointerEvent) {
  movePress(event);
  if (press?.id !== event.pointerId) return;
  if (overCancel.value) return cancel();
  clearPress();
  if (intent.value === 'pending') intent.value = 'review';
  else if (state.value === 'requesting') cancel();
  else {
    intent.value = 'send';
    if (capped) complete(capped);
    else finish();
  }
}
function interrupted(event: PointerEvent) {
  if (press?.id === event.pointerId) cancel();
}
watch(
  () => props.shortcut,
  (available) => {
    if (!available && intent.value !== 'review') cancel();
  },
);
function complete(bytes: ArrayBuffer) {
  const direct = intent.value === 'send';
  cancel();
  emit('recorded', bytes, direct);
}
let started = 0;
let generation = 0,
  timer = 0;
let recorder: MediaRecorder | undefined;
function release() {
  clearInterval(timer);
  if (recorder) {
    recorder.onstop = recorder.onerror = recorder.ondataavailable = null;
    if (recorder.state !== 'inactive') recorder.stop();
    recorder.stream.getTracks().forEach((track) => track.stop());
    recorder = undefined;
  }
  document.removeEventListener('visibilitychange', visibility);
  window.removeEventListener('pagehide', cancel);
  window.removeEventListener('wish:android-pause', pause);
}
function cancel() {
  generation++;
  clearPress();
  capped = undefined;
  intent.value = 'review';
  release();
  state.value = 'idle';
}
function pause() {
  if (press || state.value === 'recording') cancel();
}
function visibility() {
  if (document.hidden) cancel();
}
onBeforeUnmount(cancel);
useBackLayer(
  () => state.value !== 'idle',
  cancel,
  () => 45,
);
function failed(error?: unknown) {
  cancel();
  toast(
    error instanceof DOMException && error.name === 'NotAllowedError'
      ? tr('请允许 Wish 使用麦克风后重试', 'Allow microphone access to record audio')
      : tr(
          '录音失败，请检查麦克风或录制更长的片段',
          'Recording failed. Check your microphone or record a longer clip.',
        ),
    { tone: 'warning' },
  );
}
function finish() {
  if (state.value !== 'recording' || !recorder) return;
  state.value = 'encoding';
  clearInterval(timer);
  if (recorder.state !== 'inactive') recorder.stop();
  recorder.stream.getTracks().forEach((track) => track.stop());
}
async function start() {
  if (state.value !== 'idle') return;
  const id = ++generation;
  state.value = 'requesting';
  document.addEventListener('visibilitychange', visibility);
  window.addEventListener('pagehide', cancel);
  window.addEventListener('wish:android-pause', pause);
  let stream: MediaStream | undefined;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1 } });
    if (id !== generation || document.hidden) {
      stream.getTracks().forEach((track) => track.stop());
      if (id === generation) cancel();
      return;
    }
    const chunks: Blob[] = [];
    const capture = (recorder = new MediaRecorder(stream));
    capture.ondataavailable = (event) => {
      if (event.data.size) chunks.push(event.data);
    };
    capture.onerror = () => {
      if (id === generation) failed();
    };
    capture.onstop = async () => {
      if (id !== generation) return;
      if (state.value !== 'encoding') return failed();
      try {
        const bytes = await voiceWav(new Blob(chunks, { type: capture.mimeType }));
        if (id !== generation) return;
        // At the time limit stop the microphone, but never send under a held finger.
        if (press) capped = bytes;
        else complete(bytes);
      } catch (error) {
        if (id === generation) failed(error);
      }
    };
    capture.start(1000);
    elapsed.value = 0;
    state.value = 'recording';
    started = performance.now();
    timer = window.setInterval(() => {
      elapsed.value = Math.floor((performance.now() - started) / 1000);
      if (elapsed.value >= maxVoiceSeconds) finish();
    }, 250);
  } catch (error) {
    stream?.getTracks().forEach((track) => track.stop());
    if (id === generation) failed(error);
  }
}
defineExpose({ start, active: computed(() => state.value !== 'idle') });
</script>
<template>
  <!-- Suppress the synthetic click: without a waveform it lands on the new Stop button. -->
  <button
    v-if="shortcut"
    :data-hint="state === 'idle' ? tr('点按录音 · 长按发送', 'Tap to record · Hold to send') : undefined"
    type="button"
    class="send-btn voice-btn"
    :aria-label="tr('录制语音', 'Record audio')"
    :disabled="state !== 'idle' && intent === 'review'"
    @pointerdown="beginPress"
    @pointermove="movePress"
    @pointerup="endPress"
    @touchend.prevent
    @pointercancel="interrupted"
    @lostpointercapture="interrupted"
    @contextmenu.prevent
    @click.stop="!$event.detail && start()"
  >
    <Icon name="audio" class="voice-wave" :size="21" />
  </button>
  <div
    v-if="state !== 'idle' && intent !== 'pending'"
    class="voice-strip"
    :class="{ holding: intent === 'hold', discarding: overCancel }"
    @keydown.esc.stop="cancel"
  >
    <span v-if="intent === 'hold'" class="voice-release" role="status">
      <template v-if="state === 'requesting'">{{ tr('等待麦克风…', 'Waiting for microphone…') }}</template>
      <template v-else>{{
        overCancel ? tr('松开取消', 'Release to cancel') : tr('松开发送', 'Release to send')
      }}</template>
    </span>
    <button
      v-else
      type="button"
      class="btn ghost icon-only voice-cancel"
      :aria-label="tr('取消录音', 'Discard recording')"
      @click="cancel"
    >
      <Icon name="x" />
    </button>
    <span v-if="state === 'recording' || (intent === 'hold' && state === 'encoding')" class="voice-time"
      >{{ clock }} <small>/ 4:00</small></span
    >
    <span v-else-if="intent !== 'hold'" role="status">{{
      state === 'requesting' ? tr('等待麦克风…', 'Waiting for microphone…') : tr('正在准备音频…', 'Preparing audio…')
    }}</span>
    <button
      v-if="intent === 'hold'"
      ref="cancelTarget"
      type="button"
      class="voice-discard"
      :class="{ targeted: overCancel }"
      :aria-label="tr('取消录音', 'Discard recording')"
      @click="cancel"
    >
      <Icon name="x" :size="19" />
    </button>
    <button
      v-else-if="state === 'recording'"
      type="button"
      class="voice-finish"
      :aria-label="tr('结束录音并试听', 'Stop and review recording')"
      @click="finish"
    >
      <Icon name="square" />
    </button>
    <Icon v-else name="loader-circle" class="spin" />
    <VoiceWaveform v-if="state === 'recording' && recorder" :stream="recorder.stream" :started="started" />
  </div>
</template>
<style scoped>
.voice-btn {
  touch-action: none;
}
.voice-wave {
  stroke-width: 2.5;
}
/* Keep the existing island and its controls' footprint; use the full width for the signal. */
:global(.composer:has(.voice-strip) > *) {
  visibility: hidden;
}
:global(.composer:has(.voice-timeline, .voice-strip.holding)) {
  min-height: 126px;
}
.voice-strip {
  visibility: visible;
  position: absolute;
  inset: 1px;
  display: grid;
  grid-template-columns: 36px minmax(0, 1fr) 36px;
  align-content: center;
  align-items: center;
  justify-items: center;
  row-gap: 4px;
  padding: 0 11px;
  z-index: 5;
  font-size: 13px;
}
.voice-timeline {
  grid-column: 1 / -1;
  color: var(--fg-muted);
}
.voice-time {
  display: flex;
  gap: 7px;
  align-items: baseline;
  font-variant-numeric: tabular-nums;
  font-size: 19px;
  line-height: 1.2;
  font-weight: 600;
}
.voice-time::before {
  content: '';
  align-self: center;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--danger);
}
.voice-time small {
  color: var(--fg-subtle);
  font-size: 12px;
  font-weight: 400;
}
.voice-strip.holding {
  /* Keep the action on the playhead, independent of timer and target widths. */
  grid-template-columns: 1fr auto 1fr;
  grid-template-rows: 36px 66px;
  container-type: inline-size;
}
.holding .voice-time {
  grid-area: 1 / 1;
  justify-self: start;
  padding-inline-start: 5px;
  font-size: 16px;
  gap: 6px;
}
.holding .voice-time::before {
  width: 6px;
  height: 6px;
}
@container (max-width: 360px) {
  .holding .voice-time small {
    display: none;
  }
}
.voice-release {
  grid-area: 1 / 2;
  color: var(--fg-muted);
  font-size: 13px;
  font-weight: 500;
  letter-spacing: 0.02em;
  text-align: center;
}
.discarding .voice-release,
.discarding .voice-timeline {
  color: var(--danger);
}
.voice-discard,
.voice-finish {
  display: grid;
  place-items: center;
  border-radius: 50%;
  width: 34px;
  height: 34px;
  padding: 0;
  border: 0;
  color: var(--danger-fg);
  background: var(--danger);
  cursor: pointer;
}
.voice-discard {
  grid-area: 1 / 3;
  justify-self: end;
  margin-inline-end: 1px;
  background: color-mix(in srgb, currentColor 8%, transparent);
  color: var(--fg-muted);
  transition:
    background-color var(--dur-fast),
    color var(--dur-fast);
}
.voice-discard.targeted {
  background: var(--danger);
  color: var(--danger-fg);
}
.voice-finish :deep(rect) {
  fill: currentColor;
  fill-opacity: 1;
}
</style>
