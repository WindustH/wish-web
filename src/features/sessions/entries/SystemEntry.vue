<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { tr } from '../../../core/i18n/tr.ts';
import { fmtDateTime } from '../../../core/util/fmt.ts';
import Modal from '../../../ui/components/Modal.vue';
import CopyButton from '../../../ui/components/CopyButton.vue';
import ProcessDetail from './ProcessDetail.vue';
import Icon from '../../../ui/components/Icon.vue';
import { useIsMobile } from '../../../ui/composables/useMedia.ts';
import { noticeFailed, noticeIconName, noticeLabel, noticeTone, noticeText } from './railMeta.ts';

const props = defineProps<{ item: any; forced?: boolean; variant?: 'chip' | 'node' | 'ghost'; openTick?: number }>();
const emit = defineEmits<{ close: [] }>();
const open = ref(false);
watch(open, (value) => {
  if (!value) emit('close');
});

// A search that found something in the notice opens it; so does the rail's list picking it.
watch(
  () => props.forced,
  (forced) => {
    if (forced) open.value = true;
  },
  { immediate: true },
);
watch(
  () => props.openTick,
  (tick) => {
    if (tick) open.value = true;
  },
  { immediate: true },
);
const isMobile = useIsMobile();
// The notice's faces live in railMeta.ts, shared with the rail that gathers it, so the two can
// never disagree on what a notice is called or how it is drawn.
const background = computed(() => !!props.item.entry.payload?.background);
const failed = computed(() => background.value && noticeFailed(props.item.entry));
const tone = computed(() => noticeTone(props.item.entry));
const iconName = computed(() => noticeIconName(props.item.entry));
const label = computed(() => noticeLabel(props.item.entry));
const nodeFailed = computed(() => failed.value || tone.value === 'error');
const nodeWarn = computed(() => tone.value === 'warn' && !nodeFailed.value);
const delivery = computed(() => {
  const meta = props.item.entry.payload?.metadata;
  return meta?.source === 'event_delivery' ? meta : undefined;
});
const text = computed(() => {
  const raw = noticeText(props.item.entry);
  const kind = delivery.value?.event_type;
  if (kind !== 'external.received' && kind !== 'custom.emitted') return raw;
  // The title already identifies the source. Strip only the generated tag (including
  // older deliveries), preserving any inline instruction and the message itself.
  return raw.replace(
    /^((?:Subscription instruction: [\s\S]*?\n)?)\[(?:context · )?(?:external|custom|untrusted)\] /,
    '$1',
  );
});
</script>

<template>
  <!-- A notice shares the assistant's activity rail; its detail stays in the existing window. -->
  <span class="history-chip-host" :data-seq="item.entry.seq">
    <template v-if="variant === 'node'">
      <!-- One notice is one thing done: its node opens its window, that single layer alone. -->
      <button
        type="button"
        class="history-rail-node"
        :class="{ failed: nodeFailed, warn: nodeWarn }"
        :aria-label="label"
        aria-haspopup="dialog"
        @click="open = true"
      >
        <Icon :name="iconName" /><span class="history-rail-tip" aria-hidden="true">{{ label }}</span>
      </button>
    </template>
    <!-- A ghost hosts the window with no node: the rail's gathered node opens it instead. -->
    <template v-else-if="variant !== 'ghost'">
      <button
        v-if="background"
        type="button"
        class="history-chip"
        :class="{ error: failed }"
        :aria-label="label"
        aria-haspopup="dialog"
        @click="open = true"
      >
        <Icon name="tasks" /><span class="history-chip-text">{{ label }}</span>
      </button>
      <button
        v-else
        type="button"
        class="history-chip"
        :class="tone"
        :aria-label="label"
        aria-haspopup="dialog"
        @click="open = true"
      >
        <Icon :name="iconName" /><span class="history-chip-text">{{ label }}</span>
      </button>
    </template>
    <ProcessDetail
      v-if="open && item.entry.payload?.background"
      :step="{ kind: 'entry', entry: item.entry }"
      @close="open = false"
    />
    <!-- On a phone it slides up as a run's card does, with the same head; elsewhere a small window. -->
    <Modal v-else :open="open" :sheet="isMobile" :title="label" content-class="system-detail" @close="open = false">
      <template #actions><CopyButton :text="text" /></template>
      <div v-if="delivery" class="event-meta">
        <Icon :name="iconName" :size="16" />
        <code>{{ delivery.event_type }}</code>
        <time v-if="item.entry.created_at">{{ fmtDateTime(item.entry.created_at) }}</time>
      </div>
      <pre class="detail-pre">{{ text }}</pre>
      <details v-if="delivery?.event" class="full-event">
        <summary>{{ tr('完整事件', 'Full event') }}</summary>
        <pre class="detail-pre">{{ JSON.stringify(delivery.event, null, 2) }}</pre>
      </details>
    </Modal>
  </span>
</template>

<style scoped>
.full-event summary {
  cursor: pointer;
  color: var(--fg-muted);
  font-size: 13px;
  padding-block: 12px;
}
.event-meta {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  padding-bottom: 10px;
  color: var(--fg-subtle);
  font-size: 12px;
  overflow-wrap: anywhere;
}
.event-meta time {
  margin-inline-start: auto;
}

:global(.modal-card.system-detail:not(.modal-page):not(.modal-sheet)) {
  width: max-content;
  max-width: min(94vw, 42.5rem);
}
:global(.system-detail > .modal-body) {
  min-width: min(270px, calc(100vw - 48px));
}
</style>
