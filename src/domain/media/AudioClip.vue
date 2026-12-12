<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import Icon from '../../ui/components/Icon.vue';
import { usePageActivity } from '../../ui/composables/usePageActivity.ts';
import { tr } from '../../core/i18n/tr.ts';
import { grantUrl } from '../../core/api/client.ts';
import { mediaPlayback } from './requests.ts';
import { toast } from '../../ui/toast.ts';

const props = defineProps<{ name: string; local?: string; reference?: string }>();
const player = ref<HTMLAudioElement>();
const active = usePageActivity();
const playing = ref(false),
  loading = ref(false),
  seconds = ref(0),
  duration = ref(0);
const time = computed(() => {
  const n = Math.floor(playing.value || seconds.value ? seconds.value : duration.value);
  return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`;
});
let request: AbortController | undefined;
function pause() {
  request?.abort();
  loading.value = false;
  player.value?.pause();
}
watch(active, (value) => {
  if (!value) pause();
});
onBeforeUnmount(pause);
async function toggle() {
  const audio = player.value;
  if (!audio || !active.value) return;
  if (loading.value || !audio.paused) return pause();
  const controller = (request = new AbortController());
  loading.value = true;
  try {
    if (!props.local && (!audio.src || audio.error)) {
      const [session, id] = props.reference!.split('/');
      const grant = await mediaPlayback(session, id, { signal: controller.signal });
      if (controller.signal.aborted) return;
      audio.src = grantUrl(grant.path);
    }
    await audio.play();
  } catch {
    if (!controller.signal.aborted)
      toast(tr('音频无法播放，可下载原文件', 'Cannot play audio. Try downloading the original.'), { tone: 'warning' });
  } finally {
    if (!controller.signal.aborted) loading.value = false;
  }
}
function update() {
  const el = player.value;
  if (!el) return;
  duration.value = Number.isFinite(el.duration) ? el.duration : 0;
  seconds.value = el.currentTime;
}
</script>
<template>
  <div class="audio-clip">
    <audio
      ref="player"
      :src="local"
      :preload="local ? 'metadata' : 'none'"
      @loadedmetadata="update"
      @durationchange="update"
      @timeupdate="update"
      @play="playing = true"
      @pause="playing = false"
      @ended="seconds = 0"
    />
    <button
      type="button"
      class="clip-play"
      :aria-label="`${playing ? tr('暂停', 'Pause') : tr('播放', 'Play')} ${name}`"
      @click="toggle"
    >
      <Icon :name="loading ? 'loader-circle' : playing ? 'pause' : 'play'" :class="{ spin: loading }" :size="17" />
    </button>
    <input
      type="range"
      min="0"
      :max="duration || 1"
      step="0.01"
      :disabled="!duration"
      :value="seconds"
      :aria-label="tr('播放进度', 'Playback position')"
      @input="player && (player.currentTime = Number(($event.target as HTMLInputElement).value))"
    />
    <span>{{ duration ? time : '–:––' }}</span>
  </div>
</template>
<style scoped>
.audio-clip {
  display: flex;
  align-items: center;
  gap: 9px;
  min-width: 0;
  color: var(--fg-muted);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}
.clip-play {
  display: grid;
  place-items: center;
  flex: none;
  width: 32px;
  height: 32px;
  border-radius: 50%;
  border: none;
  padding: 0;
  cursor: pointer;
  background: var(--accent);
  color: var(--accent-fg);
}
input {
  flex: 1;
  min-width: 0;
  width: 100%;
  margin: 0;
  accent-color: var(--accent);
  cursor: pointer;
}
input:disabled {
  opacity: 0.5;
  cursor: default;
}
</style>
