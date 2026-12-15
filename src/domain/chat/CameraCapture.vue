<script setup lang="ts">
// Desktop browsers ignore the file input's capture hint. A live, local preview
// lets the user frame photos and videos. Only recording asks for a microphone.
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { tr } from '../../core/i18n/tr.ts';
import { toast } from '../../ui/toast.ts';
import Icon from '../../ui/components/Icon.vue';
import Modal from '../../ui/components/Modal.vue';

const emit = defineEmits<{ capture: [file: File]; close: [] }>();
const video = ref<HTMLVideoElement>();
const ready = ref(false);
let stream: MediaStream | undefined;
const supportsVideo = typeof MediaRecorder !== 'undefined';
const mode = ref<'preview' | 'requesting' | 'recording' | 'finishing'>('preview');
const elapsed = ref(0);
let microphone: MediaStream | undefined;
let recorder: MediaRecorder | undefined;
let clock = 0;
function releaseRecording() {
  clearInterval(clock);
  if (recorder) {
    recorder.ondataavailable = recorder.onstop = recorder.onerror = null;
    if (recorder.state !== 'inactive') recorder.stop();
    recorder = undefined;
  }
  microphone?.getTracks().forEach((track) => track.stop());
  microphone = undefined;
}
let closed = false;
function release() {
  closed = true;
  releaseRecording();
  stream?.getTracks().forEach((track) => track.stop());
  stream = undefined;
}
function close() {
  release();
  emit('close');
}
function visibility() {
  if (document.hidden) close();
}
function failed() {
  if (closed) return;
  toast(tr('无法使用相机，请检查设备和访问权限', 'Check your camera and camera permissions.'), { tone: 'warning' });
  close();
}
onMounted(() => {
  document.addEventListener('visibilitychange', visibility);
  window.addEventListener('pagehide', close);
});
// The portal can attach its content after the owning component has mounted.
watch(video, async (preview) => {
  if (!preview || closed) return;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1920 }, height: { ideal: 1080 } } });
    if (closed || preview !== video.value) return release();
    stream.getVideoTracks()[0]?.addEventListener('ended', failed, { once: true });
    preview.srcObject = stream;
    await preview.play();
  } catch {
    failed();
  }
});
onBeforeUnmount(() => {
  document.removeEventListener('visibilitychange', visibility);
  window.removeEventListener('pagehide', close);
  release();
});
function stopRecording() {
  if (mode.value !== 'recording' || !recorder) return;
  mode.value = 'finishing';
  clearInterval(clock);
  if (recorder.state !== 'inactive') recorder.stop();
}
function recordingFailed() {
  releaseRecording();
  if (closed) return;
  mode.value = 'preview';
  toast(
    tr('无法录像，请检查麦克风权限和浏览器支持', 'Cannot record video. Check microphone access and browser support.'),
    { tone: 'warning' },
  );
}
async function record() {
  if (!ready.value || !stream || mode.value !== 'preview') return;
  mode.value = 'requesting';
  try {
    microphone = await navigator.mediaDevices.getUserMedia({ audio: true });
    if (closed || !stream) return releaseRecording();
    const input = new MediaStream([...stream.getVideoTracks(), ...microphone.getAudioTracks()]);
    const capture = new MediaRecorder(input, { videoBitsPerSecond: 2_000_000 });
    recorder = capture;
    const chunks: Blob[] = [];
    let size = 0;
    capture.onerror = recordingFailed;
    capture.ondataavailable = ({ data }) => {
      if (!data.size) return;
      chunks.push(data);
      size += data.size;
      // Leave space for the final encoder flush below the 50 MiB draft limit.
      if (size >= 48 * 1024 * 1024) stopRecording();
    };
    capture.onstop = () => {
      if (closed) return;
      if (mode.value !== 'finishing' || !chunks.length) return recordingFailed();
      const mime = (capture.mimeType || chunks[0].type).split(';')[0];
      const ext = mime === 'video/mp4' ? 'mp4' : 'webm';
      release();
      emit('capture', new File(chunks, `video-${Date.now()}.${ext}`, { type: mime }));
    };
    capture.start(500);
    mode.value = 'recording';
    elapsed.value = 0;
    const started = performance.now();
    clock = window.setInterval(() => {
      elapsed.value = Math.floor((performance.now() - started) / 1000);
      if (elapsed.value >= 120) stopRecording();
    }, 250);
  } catch {
    recordingFailed();
  }
}
function takePhoto() {
  const frame = video.value;
  if (!frame || !ready.value) return;
  ready.value = false;
  const canvas = document.createElement('canvas');
  canvas.width = frame.videoWidth;
  canvas.height = frame.videoHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) return failed();
  ctx.drawImage(frame, 0, 0);
  canvas.toBlob(
    (blob) => {
      if (closed) return;
      if (!blob) return failed();
      release();
      emit('capture', new File([blob], `photo-${Date.now()}.jpg`, { type: blob.type }));
    },
    'image/jpeg',
    0.94,
  );
}
</script>
<template>
  <Modal open :title="tr('相机', 'Camera')" @close="close">
    <video ref="video" class="camera-preview" muted playsinline @loadeddata="ready = true" @error="failed" />
    <template #footer>
      <template v-if="mode === 'preview'">
        <button v-if="supportsVideo" type="button" class="btn camera-record" :disabled="!ready" @click="record">
          <Icon name="video" />{{ tr('录像', 'Record video') }}
        </button>
        <button type="button" class="btn primary camera-photo" :disabled="!ready" @click="takePhoto">
          <Icon name="camera" />{{ tr('拍照', 'Take photo') }}
        </button>
      </template>
      <template v-else-if="mode === 'recording'">
        <span class="camera-time"
          >{{ Math.floor(elapsed / 60) }}:{{ String(elapsed % 60).padStart(2, '0') }} / 2:00</span
        >
        <button type="button" class="btn danger solid camera-stop" @click="stopRecording">
          <Icon name="square" />{{ tr('结束录像', 'Stop recording') }}
        </button>
      </template>
      <span v-else role="status">{{
        mode === 'requesting' ? tr('等待麦克风…', 'Waiting for microphone…') : tr('正在准备视频…', 'Preparing video…')
      }}</span>
    </template>
  </Modal>
</template>
<style scoped>
.camera-time {
  margin-right: auto;
  font-variant-numeric: tabular-nums;
  color: var(--fg-muted);
}
.camera-time::before {
  content: '';
  display: inline-block;
  width: 8px;
  height: 8px;
  margin-right: 8px;
  border-radius: 50%;
  background: var(--danger);
}
.camera-preview {
  display: block;
  width: 100%;
  max-height: 60dvh;
  border-radius: var(--radius);
  background: var(--bg-sunken);
}
</style>
