<script setup lang="ts">
import { computed, nextTick, onMounted, onScopeDispose, provide, ref, watch } from 'vue';
import { createChat } from '../../core/state/chatSlice.ts';
import { tr } from '../../core/i18n/tr.ts';
import { i18n } from '../../core/i18n/index.ts';
import { awaitsAnswer } from '../../core/questionWatch.ts';
import { groupEntries } from '../../domain/chat/grouping.ts';
import { replyContextKey } from '../../domain/references/context.ts';
import { fileMentionKey } from '../../domain/references/useFileMention.ts';
import UserEntry from '../../domain/chat/entries/UserEntry.vue';
import AssistantEntry from './entries/AssistantEntry.vue';
import ProcessGroup from './entries/ProcessGroup.vue';
import SystemEntry from './entries/SystemEntry.vue';
import PeerMessageEntry from './entries/PeerMessageEntry.vue';
import PeerSentEntry from './entries/PeerSentEntry.vue';
import RunFailureCard from '../../domain/chat/RunFailureCard.vue';
import WorkStatus from './WorkStatus.vue';
import { workActivity } from './workActivity.ts';
import { readForm } from './askUser.ts';
import Markdown from '../../ui/components/Markdown.vue';
import { useLiveMarkdown } from './useLiveMarkdown.ts';
import Modal from '../../ui/components/Modal.vue';
import Icon from '../../ui/components/Icon.vue';
import { useDocumentVisible } from '../../ui/composables/useDocumentVisible.ts';

const props = defineProps<{ session: string; title: string }>();
defineEmits<{ close: [] }>();
// Never navigate the parent's chat store, or offer its reply/bookmark and library handlers here.
provide(replyContextKey, undefined);
provide(fileMentionKey, undefined);
const preview = createChat();
const { snapshot, entries, stream, hasMoreBefore, loadingOlder, loadingInitial, missingSessionId } = preview;
const rows = computed(() => groupEntries(entries.value));
const { liveMarkdown } = useLiveMarkdown(computed(() => stream.value.text));
const visible = useDocumentVisible();
watch(
  visible,
  (v) => {
    preview.setVisible(v);
    if (v) preview.reconnectNow();
  },
  { immediate: true },
);
onMounted(() => void preview.open(props.session));
onScopeDispose(() => preview.close(false));
const modal = ref<InstanceType<typeof Modal>>();
const viewport = ref<HTMLElement>();
const content = ref<HTMLElement>();
let follow = true;
const onScroll = () => {
  const el = viewport.value;
  if (el) follow = el.scrollHeight - el.clientHeight - el.scrollTop < 28;
};
watch(
  [viewport, content],
  ([el, body], _, cleanup) => {
    if (!el || !body) return;
    const resize = new ResizeObserver(() => {
      if (follow) el.scrollTop = el.scrollHeight;
    });
    resize.observe(body);
    resize.observe(el);
    cleanup(() => resize.disconnect());
  },
  { flush: 'post' },
);
async function earlier() {
  const el = viewport.value;
  if (!el) return;
  follow = false;
  let height = 0,
    top = 0;
  const merged = await preview.loadOlder({
    beforeMerge: () => {
      height = el.scrollHeight;
      top = el.scrollTop;
    },
  });
  await nextTick();
  if (merged && el === viewport.value) el.scrollTop = top + el.scrollHeight - height;
}
</script>
<template>
  <Modal
    ref="modal"
    open
    compact
    :title="title"
    content-class="subagent-preview"
    body-scroll="content"
    @close="$emit('close')"
  >
    <template #compact-heading
      ><button
        type="button"
        class="btn ghost icon-only preview-close"
        :aria-label="i18n.t('common.close')"
        @click="modal?.close()"
      >
        <Icon name="x" /></button
    ></template>
    <div ref="viewport" class="modal-scroll-region preview-scroll" tabindex="0" @scroll.passive="onScroll">
      <div ref="content" class="preview-transcript">
        <button v-if="hasMoreBefore" type="button" class="btn ghost sm" :disabled="loadingOlder" @click="earlier">
          {{ tr('加载更早的消息', 'Load earlier messages') }}
        </button>
        <p v-if="missingSessionId" class="hint">
          {{ tr('此会话已不存在', 'This conversation is no longer available') }}
        </p>
        <p v-else-if="loadingInitial && !snapshot" class="hint" role="status">{{ i18n.t('sessions.loading') }}</p>
        <p v-else-if="!snapshot" class="hint" role="alert">
          {{ tr('无法加载会话', 'Could not load conversation') }}
          <button class="btn ghost sm" @click="preview.reload()">{{ i18n.t('common.retry') }}</button>
        </p>
        <p v-else-if="!rows.length && !stream.active" class="hint">{{ i18n.t('chat.empty') }}</p>
        <template v-for="row in rows" :key="row.key">
          <ProcessGroup v-if="row.type === 'process'" :item="row" :session="session" />
          <div v-else-if="row.type === 'question'" class="hint">
            <p v-for="(q, i) in readForm(row.arguments)" :key="i">{{ q.question }}</p>
          </div>
          <UserEntry v-else-if="row.entry.kind === 'user_message'" :item="row" transcript />
          <AssistantEntry v-else-if="row.entry.kind === 'assistant_message'" :item="row" :session="session" />
          <PeerMessageEntry v-else-if="row.entry.kind === 'peer_message'" :item="row" />
          <PeerSentEntry v-else-if="row.entry.kind === 'peer_sent'" :item="row" />
          <RunFailureCard
            v-else-if="row.entry.kind === 'run_error' && row.entry.payload.failure"
            :failure="row.entry.payload.failure"
          />
          <SystemEntry v-else :item="row" />
        </template>
        <Markdown v-if="liveMarkdown" :text="liveMarkdown" streaming plain-file-mentions />
        <WorkStatus v-if="stream.active" :activity="workActivity(stream, awaitsAnswer(snapshot))" />
      </div>
    </div>
  </Modal>
</template>
<style>
.modal-card.subagent-preview {
  width: min(94vw, 48rem);
  height: min(78dvh, 42rem);
}
.modal-card.subagent-preview.compact .modal-body {
  padding: 0;
}
.subagent-preview .preview-close {
  position: absolute;
  inset: 6px 6px auto auto;
  z-index: 1;
  background: var(--bg);
}
.preview-scroll {
  overflow: auto;
  overscroll-behavior: contain;
}
.preview-transcript {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 12px;
  padding: 38px clamp(14px, 3vw, 30px) 20px;
}
.preview-transcript > .btn {
  align-self: center;
}
</style>
