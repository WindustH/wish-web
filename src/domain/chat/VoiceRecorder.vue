<script setup lang="ts">
import { computed, ref, onBeforeUnmount } from 'vue';
import { tr } from '../../core/i18n/tr.ts';
import { toast } from '../../ui/toast.ts';
import Icon from '../../ui/components/Icon.vue';
import Hint from '../../ui/components/Hint.vue';
import { useBackLayer } from '../../ui/composables/useBackLayer.ts';
import VoiceWaveform from './VoiceWaveform.vue';
import { maxVoiceSeconds, voiceWav } from './voiceRecording.ts';

defineProps<{ shortcut: boolean }>();
const emit = defineEmits<{ recorded: [bytes: ArrayBuffer] }>();
const state = ref<'idle' | 'requesting' | 'recording' | 'encoding'>('idle');
const elapsed = ref(0);
const clock = computed(() => Math.floor(elapsed.value / 60) + ':' + String(elapsed.value % 60).padStart(2, '0'));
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
  release();
  state.value = 'idle';
}
function pause() {
  if (state.value === 'recording') cancel();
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
        cancel();
        emit('recorded', bytes);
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
  <Hint v-if="shortcut" :text="tr('录制语音', 'Record audio')">
    <button
      type="button"
      class="send-btn voice-btn"
      :aria-label="tr('录制语音', 'Record audio')"
      :disabled="state !== 'idle'"
      @click="start"
    >
      <Icon name="audio" class="voice-wave" :size="21" />
    </button>
  </Hint>
  <div v-if="state !== 'idle'" class="voice-strip" @keydown.esc.stop="cancel">
    <button
      type="button"
      class="btn ghost icon-only voice-cancel"
      :aria-label="tr('取消录音', 'Discard recording')"
      @click="cancel"
    >
      <Icon name="x" />
    </button>
    <span v-if="state === 'recording'" class="voice-time">{{ clock }} <small>/ 4:00</small></span>
    <span v-else role="status">{{
      state === 'requesting' ? tr('等待麦克风…', 'Waiting for microphone…') : tr('正在准备音频…', 'Preparing audio…')
    }}</span>
    <button
      v-if="state === 'recording'"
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
.voice-wave {
  stroke-width: 2.5;
}
/* Keep the existing island and its controls' footprint; use the full width for the signal. */
:global(.composer:has(.voice-strip) > *) {
  visibility: hidden;
}
:global(.composer:has(.voice-timeline)) {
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
.voice-finish :deep(rect) {
  fill: currentColor;
  fill-opacity: 1;
}
</style>
