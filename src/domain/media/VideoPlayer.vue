<script setup lang="ts">
import { computed, inject, onBeforeUnmount, ref, shallowRef, watch } from 'vue';
import Icon from '../../ui/components/Icon.vue';
import Menu from '../../ui/components/Menu.vue';
import RegionSelection from './RegionSelection.vue';
import { replyContextKey } from '../references/context.ts';
import type { ReplyReference } from '../../core/replyReferences.ts';
import { usePageActivity } from '../../ui/composables/usePageActivity.ts';
import { tr } from '../../core/i18n/tr.ts';

const props = defineProps<{
  src: string;
  audio?: boolean;
  label: string;
  reference?: { session: string; blob: string };
  focus?: ReplyReference;
}>();
const emit = defineEmits<{
  ready: [element: HTMLMediaElement | null];
  loadedmetadata: [];
  loadeddata: [];
  playing: [];
  timeupdate: [];
  pause: [];
  seeked: [];
  error: [];
}>();
const surface = ref<HTMLElement>(),
  video = ref<HTMLMediaElement>();
const frame = computed(() => (video.value instanceof HTMLVideoElement ? video.value : undefined));
const context = inject(replyContextKey, undefined);
const active = usePageActivity();
const quoting = ref(false),
  frameReady = ref(false),
  quoteTime = ref(0);
const focused = shallowRef<ReplyReference>();
const portalTarget = shallowRef<HTMLElement>();
const canQuote = computed(
  () => !props.audio && !!props.reference && context?.session.value === props.reference.session,
);
const speeds = computed(() =>
  [0.5, 1, 1.25, 1.5, 2].map((value) => ({ key: String(value), label: `${value}×`, checked: rate.value === value })),
);
let quietUntil = 0;
function endQuote() {
  quoting.value = false;
  quietUntil = performance.now() + 400;
}
function quote() {
  if (quoting.value) {
    endQuote();
    return;
  }
  const el = video.value;
  if (!el || !frameReady.value || !canQuote.value) return;
  clearTimeout(clickTimer);
  el.pause();
  focused.value = undefined;
  quoteTime.value = Math.round(el.currentTime * 1000) / 1000;
  quoting.value = true;
}
function quoted() {
  endQuote();
  // The reference is now in the composer, which is outside the fullscreen player.
  if (document.fullscreenElement === surface.value) void document.exitFullscreen().catch(() => {});
}
function escapeQuote(event: KeyboardEvent) {
  if (event.key !== 'Escape') return;
  event.preventDefault();
  event.stopPropagation();
  endQuote();
}
watch(
  quoting,
  (value, _, cleanup) => {
    if (!value) return;
    window.addEventListener('keydown', escapeQuote, true);
    cleanup(() => window.removeEventListener('keydown', escapeQuote, true));
  },
  { flush: 'sync' },
);
watch([active, canQuote], ([visible, allowed]) => {
  if (!visible || !allowed) endQuote();
  if (!visible) video.value?.pause();
});
function restoreReference() {
  const el = video.value,
    reference = props.focus;
  if (!el || !reference || reference.time === undefined || !Number.isFinite(reference.time) || el.readyState < 1)
    return;
  endQuote();
  el.pause();
  seekTo(reference.time);
  focused.value = { ...reference };
}
watch(
  () => props.focus,
  () => {
    focused.value = undefined;
    restoreReference();
  },
  { flush: 'post' },
);
function fullscreenChanged() {
  portalTarget.value = document.fullscreenElement === surface.value ? surface.value : undefined;
}
document.addEventListener('fullscreenchange', fullscreenChanged);
const paused = ref(true),
  duration = ref(0),
  time = ref(0),
  volume = ref(1),
  muted = ref(false),
  rate = ref(1);
const draft = ref<number | null>(null),
  buffered = ref(0),
  notice = ref('');
const shownTime = computed(() => draft.value ?? time.value);
const progress = computed(() => (duration.value ? (shownTime.value / duration.value) * 100 : 0));
function clock(seconds: number) {
  const whole = Math.max(0, Math.floor(seconds || 0));
  const h = Math.floor(whole / 3600),
    m = Math.floor(whole / 60) % 60,
    s = whole % 60;
  return `${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${String(s).padStart(2, '0')}`;
}
function sync() {
  const el = video.value;
  if (!el) return;
  paused.value = el.paused;
  duration.value = Number.isFinite(el.duration) ? el.duration : 0;
  time.value = el.currentTime;
  volume.value = el.volume;
  muted.value = el.muted;
  rate.value = el.playbackRate;
  frameReady.value = el.readyState >= 2 && !el.seeking && !!frame.value?.videoWidth && !!frame.value?.videoHeight;
  buffered.value =
    duration.value && el.buffered.length ? (el.buffered.end(el.buffered.length - 1) / duration.value) * 100 : 0;
}
let clickTimer: ReturnType<typeof setTimeout> | undefined;
function activateSurface(event: MouseEvent) {
  if (quoting.value || performance.now() < quietUntil) return;
  clearTimeout(clickTimer);
  if (event.detail === 0) void toggle();
  else if (event.detail < 2) clickTimer = setTimeout(() => void toggle(), 250);
}
async function toggle() {
  if (quoting.value) return;
  clearTimeout(clickTimer);
  focused.value = undefined;
  const el = video.value;
  if (!el) return;
  notice.value = '';
  if (!el.paused) el.pause();
  else
    try {
      await el.play();
    } catch {
      notice.value = tr('无法开始播放，请重试。', 'Could not start playback. Try again.');
    }
}
function seek(event: Event) {
  focused.value = undefined;
  seekTo(Number((event.target as HTMLInputElement).value));
}
function seekTo(seconds: number) {
  const el = video.value;
  if (el && duration.value) {
    el.currentTime = Math.max(0, Math.min(duration.value, seconds));
    // The browser queues timeupdate/seeked. Publish the accepted position before
    // releasing the drag preview, otherwise one frame shows the previous time.
    time.value = el.currentTime;
  }
  draft.value = null;
}
function setVolume(event: Event) {
  if (!video.value) return;
  video.value.volume = Number((event.target as HTMLInputElement).value);
  video.value.muted = false;
}
function speed(value: string) {
  if (video.value) video.value.playbackRate = Number(value);
}
async function fullscreen() {
  if (quoting.value) return;
  clearTimeout(clickTimer);
  notice.value = '';
  const el = video.value as (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | undefined;
  try {
    if (document.fullscreenElement === surface.value) await document.exitFullscreen();
    else if (surface.value?.requestFullscreen) await surface.value.requestFullscreen();
    else if (el?.webkitEnterFullscreen) el.webkitEnterFullscreen();
    else notice.value = tr('当前浏览器不支持全屏。', 'Fullscreen is unavailable in this browser.');
  } catch {
    notice.value = tr('无法进入全屏，请重试。', 'Could not enter fullscreen. Try again.');
  }
}
function keyboard(event: KeyboardEvent) {
  if (quoting.value) return;
  if ((event.target as Element).closest('button, input, select, [role="menuitem"]')) return;
  if (event.key === ' ' || event.key === 'k') {
    event.preventDefault();
    void toggle();
  } else if (['ArrowLeft', 'ArrowRight'].includes(event.key) && video.value && duration.value) {
    event.preventDefault();
    focused.value = undefined;
    seekTo(time.value + (event.key === 'ArrowLeft' ? -5 : 5));
  } else if (!props.audio && event.key === 'f') {
    event.preventDefault();
    void fullscreen();
  }
}
watch(video, (element) => emit('ready', element ?? null), { flush: 'post' });
onBeforeUnmount(() => {
  document.removeEventListener('fullscreenchange', fullscreenChanged);
  clearTimeout(clickTimer);
  video.value?.pause();
  emit('ready', null);
});
</script>

<template>
  <div
    ref="surface"
    data-workspace-focus
    class="wish-player"
    :class="{ 'wish-video': !audio, 'wish-audio': audio, 'video-quoting': quoting }"
    tabindex="0"
    :aria-label="label"
    @keydown="keyboard"
  >
    <div v-if="audio" class="audio-heading">
      <span class="audio-art"><Icon name="audio" :size="25" /></span>
      <span class="audio-label" :title="label">{{ label }}</span>
    </div>
    <component
      :is="audio ? 'audio' : 'video'"
      ref="video"
      :src="props.src"
      crossorigin="anonymous"
      playsinline
      preload="metadata"
      :aria-label="label"
      @click="activateSurface"
      @dblclick="fullscreen"
      @loadedmetadata="
        sync();
        emit('loadedmetadata');
        restoreReference();
      "
      @loadeddata="
        sync();
        emit('loadeddata');
      "
      @playing="
        sync();
        emit('playing');
      "
      @play="sync"
      @seeking="sync"
      @pause="
        sync();
        emit('pause');
      "
      @seeked="
        sync();
        emit('seeked');
      "
      @ended="sync"
      @durationchange="sync"
      @progress="sync"
      @volumechange="sync"
      @ratechange="sync"
      @timeupdate="
        sync();
        emit('timeupdate');
      "
      @error="emit('error')"
    />
    <RegionSelection
      v-if="reference && !audio"
      :target="frame"
      :session="reference.session"
      :blob="reference.blob"
      :name="label"
      :enabled="quoting"
      :time="quoteTime"
      :focus="focused"
      :portal-target="portalTarget"
      once
      @complete="quoted"
      @cancel="endQuote"
    />
    <div class="video-controls">
      <input
        class="video-seek"
        type="range"
        min="0"
        :max="duration || 1"
        step="0.1"
        :value="shownTime"
        :disabled="!duration || quoting"
        :aria-label="tr('播放进度', 'Playback position')"
        :aria-valuetext="`${clock(shownTime)} / ${clock(duration)}`"
        :style="{ '--played': `${progress}%`, '--buffered': `${buffered}%` }"
        @input="draft = Number(($event.target as HTMLInputElement).value)"
        @change="seek"
        @pointercancel="draft = null"
        @blur="draft = null"
      />
      <div class="video-buttons">
        <button
          class="btn ghost icon-only video-play"
          :disabled="quoting"
          :aria-label="paused ? tr('播放', 'Play') : tr('暂停', 'Pause')"
          :title="paused ? tr('播放', 'Play') : tr('暂停', 'Pause')"
          @click="toggle"
        >
          <Icon :name="paused ? 'play' : 'pause'" />
        </button>
        <span class="video-time"
          >{{ clock(shownTime) }} <span>/ {{ clock(duration) }}</span></span
        >
        <div class="video-volume">
          <button
            class="btn ghost icon-only"
            :aria-label="muted ? tr('取消静音', 'Unmute') : tr('静音', 'Mute')"
            :title="muted ? tr('取消静音', 'Unmute') : tr('静音', 'Mute')"
            @click="video && (video.muted = !video.muted)"
          >
            <Icon :name="muted || !volume ? 'volume-off' : 'volume'" />
          </button>
          <input
            type="range"
            min="0"
            max="1"
            step="0.05"
            :value="muted ? 0 : volume"
            :aria-label="tr('音量', 'Volume')"
            @input="setVolume"
          />
        </div>
        <Menu :items="speeds" :portal-target="portalTarget" side="top" @select="speed">
          <template #trigger>
            <button
              class="btn ghost video-speed"
              :aria-label="tr('播放速度', 'Playback speed')"
              :title="tr('播放速度', 'Playback speed')"
            >
              {{ rate }}×<Icon name="chevron-down" :size="14" />
            </button>
          </template>
        </Menu>
        <button
          v-if="canQuote"
          class="btn ghost icon-only video-quote"
          :disabled="!frameReady && !quoting"
          :aria-pressed="quoting"
          :aria-label="quoting ? tr('取消框选', 'Cancel selection') : tr('框选引用', 'Quote region')"
          :title="quoting ? tr('取消框选', 'Cancel selection') : tr('框选引用', 'Quote region')"
          @click="quote"
        >
          <Icon :name="quoting ? 'x' : 'quote'" />
        </button>
        <button
          v-if="!audio"
          class="btn ghost icon-only"
          :disabled="quoting"
          :aria-label="tr('切换全屏', 'Toggle fullscreen')"
          :title="tr('切换全屏', 'Toggle fullscreen')"
          @click="fullscreen"
        >
          <Icon name="fullscreen" />
        </button>
      </div>
      <p v-if="quoting" class="video-notice" role="status">
        {{ tr('拖动框选画面，松开后加入输入框', 'Drag over the frame to quote a region in the input') }}
      </p>
      <p v-if="notice" class="video-notice" role="status">{{ notice }}</p>
    </div>
  </div>
</template>

<style scoped>
.wish-player {
  width: 100%;
  max-height: 100%;
  min-height: 0;
  display: flex;
  flex-direction: column;
  border: 1px solid var(--line);
  border-radius: 12px;
  overflow: hidden;
  background: var(--bg-raised);
  container-type: inline-size;
}
.wish-audio {
  max-width: 480px;
  border-radius: 16px;
  border-color: var(--line-strong);
  box-shadow: 0 5px 20px rgb(0 0 0 / 9%);
}
.wish-audio audio {
  display: none;
}
.audio-heading {
  display: flex;
  align-items: center;
  padding: 16px 16px 6px;
  gap: 12px;
}
.audio-art {
  display: grid;
  place-items: center;
  flex: none;
  width: 42px;
  height: 42px;
  border-radius: 12px;
  color: var(--accent);
  background: color-mix(in srgb, var(--accent) 12%, transparent);
}
.audio-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-weight: 500;
  font-size: 14px;
}
.wish-audio .video-controls {
  padding: 4px 16px 12px;
  border: none;
}
.wish-audio .video-play {
  margin-left: -6px;
}
.wish-video video {
  display: block;
  width: 100%;
  min-height: 0;
  flex: 1 1 auto;
  object-fit: contain;
  background: #000;
  cursor: pointer;
}
.video-quoting video {
  touch-action: none;
  cursor: crosshair;
}
.video-quote[aria-pressed='true'] {
  color: var(--accent);
  border-color: var(--accent);
}
.video-controls {
  flex: none;
  padding: 6px 10px 8px;
  border-top: 1px solid var(--line);
  color: var(--fg);
  background: var(--bg-raised);
}
.video-buttons {
  display: flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
}
.video-play {
  color: var(--accent);
}
.video-time {
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  margin-right: auto;
}
.video-time span {
  color: var(--fg-muted);
}
.video-speed {
  font-size: 12px;
  color: var(--fg-muted);
  padding-inline: 4px;
  gap: 2px;
  white-space: nowrap;
}
.video-volume {
  display: flex;
  align-items: center;
  gap: 2px;
}
.video-volume input {
  width: 64px;
  accent-color: var(--accent);
}
.video-seek {
  appearance: none;
  display: block;
  width: 100%;
  height: 20px;
  margin: 0;
  cursor: pointer;
  background: transparent;
}
.video-seek::-webkit-slider-runnable-track {
  height: 4px;
  border-radius: 4px;
  background: linear-gradient(
    to right,
    var(--accent) 0 var(--played),
    var(--fg-subtle) var(--played) var(--buffered),
    var(--line) var(--buffered) 100%
  );
}
.video-seek::-moz-range-track {
  height: 4px;
  border-radius: 4px;
  background: var(--line);
}
.video-seek::-moz-range-progress {
  height: 4px;
  border-radius: 4px;
  background: var(--accent);
}
.video-seek::-webkit-slider-thumb {
  appearance: none;
  width: 12px;
  height: 12px;
  border-radius: 50%;
  background: var(--accent);
  margin-top: -4px;
}
.video-seek::-moz-range-thumb {
  width: 12px;
  height: 12px;
  border: 0;
  border-radius: 50%;
  background: var(--accent);
}
.video-seek:focus-visible {
  border-radius: 4px;
}
.video-seek:disabled {
  cursor: default;
  opacity: 0.5;
}
.video-notice {
  font-size: 12px;
  color: var(--fg-muted);
  margin: 4px 0;
}
.wish-video:fullscreen {
  width: 100%;
  height: 100%;
  max-height: none;
  border: 0;
  border-radius: 0;
}
@container (max-width:380px) {
  .video-volume input {
    display: none;
  }
  .video-buttons {
    gap: 0;
  }
  .video-controls {
    padding-inline: 6px;
  }
}
@media (pointer: coarse) {
  .video-seek {
    height: 28px;
  }
  .video-buttons .icon-only {
    min-width: 40px;
    min-height: 40px;
  }
  .video-speed {
    min-height: 40px;
  }
}
</style>
