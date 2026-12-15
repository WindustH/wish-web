<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { sessionNotice, type SessionNotice } from '../../domain/chat/sessionNotice.ts';
import { i18n } from '../../core/i18n/index.ts';
import { tr } from '../../core/i18n/tr.ts';
import SelectField from '../../ui/components/SelectField.vue';
import BadgedIcon from '../../ui/components/BadgedIcon.vue';
import NotificationCenter from '../../ui/components/NotificationCenter.vue';
import Icon from '../../ui/components/Icon.vue';
import ToastCard from '../../ui/components/ToastCard.vue';
import ToastStack from '../../ui/components/ToastStack.vue';
import type { RecentNotice, ToastItem } from '../../ui/toast.ts';

const props = defineProps<{ placement: 'mobile' | 'desktop' }>();
type Kind = SessionNotice['kind'] | 'update' | 'download';
const selected = ref<Kind>('retry');
const samples = computed(
  () =>
    ({
      retry: { kind: 'retry', operation: 'web_search', attempt: 2, max: 5, detail: 'HTTP 503' },
      failed: { kind: 'failed', detail: tr('连接超时。', 'The connection timed out.') },
      recovery: { kind: 'recovery', attempt: 1 },
      question: { kind: 'question', detail: tr('使用哪个目录？', 'Which directory should I use?') },
      idle: { kind: 'idle' },
      'subagents-done': { kind: 'subagents-done', count: 3 },
    }) satisfies Record<SessionNotice['kind'], SessionNotice>,
);
const labels = computed(() => ({
  retry: tr('上游重试', 'Upstream retry'),
  recovery: tr('恢复生成', 'Stream recovery'),
  failed: tr('会话错误', 'Session error'),
  question: tr('等待回答', 'Waiting for an answer'),
  idle: tr('工作已完成', 'Work completed'),
  'subagents-done': i18n.t('tasks.subagents'),
  update: tr('版本更新', 'App update'),
  download: tr('下载进度', 'Download progress'),
}));
const options = computed(() => Object.entries(labels.value).map(([value, label]) => ({ value, label })));
function select(value: string) {
  if (Object.hasOwn(labels.value, value)) selected.value = value as Kind;
}
const download = computed<ToastItem>(() => ({
  id: 0,
  text: tr('湖畔旅行.mp4', 'Lakeside trip.mp4'),
  detail: tr('正在下载', 'Downloading') + ' · 20.0 MiB / 32.0 MiB',
  icon: 'download',
  progress: 62,
}));
const card = computed(() => {
  if (selected.value === 'download') return download.value;
  if (selected.value === 'update')
    return { text: i18n.t('pwa.updateAvailable'), detail: i18n.t('pwa.reloadHint'), icon: 'sparkles' };
  return sessionNotice(tr('月球地图', 'Lunar maps'), samples.value[selected.value]);
});
const playing = ref<{ id: number; card: typeof card.value; kind: Kind } | null>(null);
let sequence = 0;
function play() {
  playing.value = { id: ++sequence, card: card.value, kind: selected.value };
}
watch(() => props.placement, play);

// Preview gestures and consumption stay local, including when a live transfer is in progress.
const open = ref(false);
const recent = ref<RecentNotice[]>([]);
function previewCenter() {
  playing.value = null;
  recent.value = [samples.value.question, samples.value.idle, samples.value.failed].map((sample, id) => ({
    ...sessionNotice(
      [tr('行程规划', 'Trip planner'), tr('文献整理', 'Research notes'), tr('月球地图', 'Lunar maps')][id]!,
      sample,
    ),
    at: Date.now() - id * 60_000,
    id: id + 1,
    sessionId: 'sample',
  }));
  open.value = true;
}
function clear(id?: number) {
  recent.value = id === undefined ? [] : recent.value.filter((item) => item.id !== id);
}
</script>
<template>
  <div class="notice-preview-controls">
    <SelectField
      :model-value="selected"
      :options="options"
      :aria-label="tr('通知类型', 'Notification type')"
      @update:model-value="select"
    />
    <button class="btn notice-play" type="button" @click="play">
      <Icon name="play" :size="15" />{{ tr('播放通知', 'Play notification') }}
    </button>
  </div>
  <div class="badge-examples">
    <template v-for="name in ['bell', 'queue'] as const" :key="name">
      <span>{{ name === 'bell' ? tr('通知', 'Notifications') : tr('消息队列', 'Queue') }}</span>
      <span v-for="count in [0, 1, 8, 24]" :key="count"
        ><BadgedIcon :name="name" :count="count" :dot="name === 'bell'"
      /></span>
    </template>
  </div>
  <button type="button" class="btn notice-center-play" @click="previewCenter">
    {{ tr('预览通知中心', 'Preview notification center') }}
  </button>
  <NotificationCenter
    :open="open"
    :recent="recent"
    :ongoing="[download]"
    preview
    @close="open = false"
    @clear="clear"
  />
  <ToastStack :placement="placement">
    <ToastCard
      v-if="playing"
      :key="playing.id"
      v-bind="playing.card"
      :persistent="playing.kind === 'update'"
      :action-label="
        playing.kind === 'update'
          ? undefined
          : playing.kind === 'download'
            ? tr('查看下载进度', 'View download progress')
            : tr('打开会话', 'Open session')
      "
      :forward="playing.kind !== 'update' && playing.kind !== 'download'"
      @activate="playing.kind === 'download' ? previewCenter() : (playing = null)"
      @dismiss="playing = null"
    >
      <template v-if="playing.kind === 'update'" #default>
        <button class="btn primary" type="button" @click="playing = null">{{ i18n.t('pwa.reload') }}</button>
      </template>
    </ToastCard>
  </ToastStack>
</template>
<style scoped>
.notice-preview-controls {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}
.notice-preview-controls :deep(.control-select) {
  width: auto;
  flex: 1 1 auto;
}
.notice-preview-controls > :deep(button) {
  min-height: 36px;
  height: auto;
  max-width: 100%;
}
.badge-examples {
  display: grid;
  grid-template-columns: minmax(68px, 1.8fr) repeat(4, 1fr);
  align-items: center;
  padding: 12px 10px 12px 0;
  gap: 1px;
  color: var(--fg-muted);
  font-size: 12px;
}
.badge-examples > span {
  display: flex;
  align-items: center;
  height: 40px;
}
.badge-examples > span:not(:nth-child(5n + 1)) {
  justify-content: center;
}
.notice-center-play {
  width: 100%;
}
</style>
