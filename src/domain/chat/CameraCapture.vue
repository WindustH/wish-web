<script setup lang="ts">
// Desktop browsers ignore the file input's capture hint. A live, local preview
// lets the user choose the exact frame, with no microphone or uploads.
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { tr } from '../../core/i18n/tr.ts';
import { toast } from '../../ui/toast.ts';
import Icon from '../../ui/components/Icon.vue';
import Modal from '../../ui/components/Modal.vue';

const emit = defineEmits<{ photo: [file: File]; close: [] }>();
const video = ref<HTMLVideoElement>();
const ready = ref(false);
let stream: MediaStream | undefined;
let closed = false;
function release() {
  closed = true;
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
  toast(tr('无法拍照，请检查相机和访问权限', 'Check your camera and camera permissions.'), { tone: 'warning' });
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
      emit('photo', new File([blob], `photo-${Date.now()}.jpg`, { type: blob.type }));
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
      <button type="button" class="btn primary" :disabled="!ready" @click="takePhoto">
        <Icon name="camera" />{{ tr('拍照', 'Take photo') }}
      </button>
    </template>
  </Modal>
</template>
<style scoped>
.camera-preview {
  display: block;
  width: 100%;
  max-height: 60dvh;
  border-radius: var(--radius);
  background: var(--bg-sunken);
}
</style>
