<script setup lang="ts">
import type { TranscriptRow } from '../../domain/chat/transcript.ts';
import RunFailureCard from '../../domain/chat/RunFailureCard.vue';
import Icon from '../../ui/components/Icon.vue';
import Hint from '../../ui/components/Hint.vue';
import { useMedia } from '../../ui/composables/useMedia.ts';
import { useRailProximity } from './useRailProximity.ts';
import { computed, inject, nextTick, onUnmounted, provide, ref, watch } from 'vue';
import { copyMessageSelection } from '../../domain/chat/messageSelection.ts';
import { replyContextKey } from '../../domain/references/context.ts';
import { useConversationDocument } from './useConversationDocument.ts';
import { useTranscriptChat } from './transcriptChat.ts';
import { isUnavailableProvider } from '../../core/errors.ts';
import { pendingUserContent } from '../../core/state/pendingMessages.ts';
import { userInputRequestId, type ContentBlock } from '../../core/api/userContent.ts';
import UserEntry from '../../domain/chat/entries/UserEntry.vue';
import WorkStatus from './WorkStatus.vue';
import { workActivity, type WorkActivity } from './workActivity.ts';
import { runAttention } from '../../core/state/runAttention.ts';
import { sessionStatusLabel } from './sessionWorkStatus.ts';
import { chatWorkIndicator } from './phaseIndicator.ts';
import { i18n } from '../../core/i18n/index.ts';
import { tr } from '../../core/i18n/tr.ts';
import { announce } from '../../ui/live.ts';
import {
  groupEntries,
  inlineChips,
  type ChipItem,
  type ChipsItem,
  type GroupItem,
  type TextItem,
} from '../../domain/chat/grouping.ts';
import { imageAlbums, type ImageAlbumItem, type ImageStripItem } from '../../domain/chat/imageAlbums.ts';
import ActivityRail from './ActivityRail.vue';
import ActivityDialogs from './ActivityDialogs.vue';
import { openActivityKey, type ActivityRequest } from './activityDialogs.ts';
import { planRailRow, type RailEvent, type RailRow } from './railLayout.ts';
import {
  chipEvents,
  noticeFailed,
  noticeIconName,
  noticeLabel,
  noticeText,
  noticeTone,
  resultLookup,
} from './entries/railMeta.ts';
import type { EntryView } from '../../core/api/projections.ts';
import HistoryItem from './HistoryItem.vue';
import ThinkingViewport from './ThinkingViewport.vue';
import RetryRunButton from './RetryRunButton.vue';
import RetryStatus from './RetryStatus.vue';
import { usePageActivity } from '../../ui/composables/usePageActivity.ts';
import { useLiveMarkdown } from './useLiveMarkdown.ts';
import { useChatScroll } from './useChatScroll.ts';
import { useReadingHandoff } from './useReadingHandoff.ts';
import { useSearchLocate } from './useSearchLocate.ts';
import { useRailSwipe } from './useRailSwipe.ts';
import { estimateRow } from './rowEstimate.ts';
import { useFreshRows } from './useFreshRows.ts';
import { awaitsAnswer } from '../../core/questionWatch.ts';
import { withoutQuietPolls } from './entries/quietPolls.ts';
import { toolResultsKey } from './entries/processDetails.ts';

const props = defineProps<{ sessionId: string }>();

const { chat } = useTranscriptChat();
const pageActive = usePageActivity();
let epoch = 0;
const owns = (gen: number) => gen === epoch;
const getEpoch = () => epoch;
watch(
  () => props.sessionId,
  () => {
    epoch++;
  },
  { flush: 'sync' },
);
onUnmounted(() => {
  epoch++;
});

const scrollEl = ref<HTMLElement | null>(null);
const scrollContentEl = ref<HTMLElement | null>(null);
const streamState = computed(() => chat.stream.value);
const retries = computed(() => Object.values(streamState.value.retries));
const running = computed(() => streamState.value?.active);
const runFailure = computed(() => {
  if (running.value) return null;
  const last = chat.entries.value.findLast((entry) => entry.kind !== 'history_event');
  if (last?.kind === 'run_error') return null;
  const failure = streamState.value?.error || chat.snapshot.value?.last_error;
  return isUnavailableProvider(failure) ? null : failure;
});
// Keep status cards inside the measured list so its size matches the scroll
// container's actual content height.
// History rows, then a closing row for a failed run.
type ChatRow =
  | GroupItem<EntryView>
  | TextItem<EntryView>
  | ChipsItem<EntryView>
  | ImageAlbumItem<EntryView>
  | ImageStripItem<EntryView>
  | { type: 'pending_message'; key: string; blocks: ContentBlock[] }
  | { type: 'status_run_error'; key: string };
const groups = computed(() => {
  const shown = new Set<string>();
  const items: ChatRow[] = imageAlbums(
    inlineChips(
      withoutQuietPolls(
        groupEntries(
          chat.entries.value.filter((e) => e.kind !== 'run_error' || !isUnavailableProvider(e.payload.failure)),
        ),
      ),
    ).map((row) => {
      if (row.type !== 'entry' || row.entry.kind !== 'user_message') return row;
      const id = userInputRequestId(row.entry.payload.metadata);
      if (!id) return row;
      shown.add(id);
      return { ...row, key: `user-input:${id}` };
    }),
    (row) => row.key.startsWith('user-input:'),
  );
  if (runFailure.value) items.push({ type: 'status_run_error', key: `run-error:${props.sessionId}` });
  for (const message of chat.pendingMessages.value) {
    if (message.owner === props.sessionId && !message.queued && message.state !== 'failed' && !shown.has(message.id))
      items.push({
        type: 'pending_message',
        key: `user-input:${message.id}`,
        blocks: pendingUserContent(message.owner, message.draft),
      });
  }
  return items;
});
const transcriptAt = (index: number): TranscriptRow<EntryView> | undefined => {
  const row = groups.value[index];
  return row && row.type !== 'status_run_error' && row.type !== 'pending_message' ? row : undefined;
};
function userMessageAt(index: number) {
  const row = groups.value[index];
  if (row?.type === 'pending_message') return { content: row.blocks };
  if (row?.type === 'entry' && row.entry.kind === 'user_message' && row.key.startsWith('user-input:'))
    return { content: row.entry.payload.content, seq: row.entry.seq };
}

// A call's result may come in a later run than the call, past a question or a notice.
const toolResults = computed(
  () =>
    new Map(
      chat.entries.value
        .filter((entry) => entry.kind === 'tool_result' && entry.payload?.tool_call_id)
        .map((entry) => [String(entry.payload!.tool_call_id), { kind: 'entry', entry, key: `r${entry.seq}` }]),
    ),
);
provide(toolResultsKey, toolResults);

// A session owns its activity windows; document chunks never own modal lifetimes.
const activityRequest = ref<ActivityRequest | null>(null);
let activityRequestId = 0;
function openActivity(request: Omit<ActivityRequest, 'requestId'>) {
  activityRequest.value = { ...request, requestId: ++activityRequestId };
}
provide(openActivityKey, openActivity);
watch(
  () => props.sessionId,
  () => {
    activityRequest.value = null;
  },
  { flush: 'sync' },
);

function rowActivities(row: ChatRow): ChipItem<EntryView>[] {
  if (row.type === 'chips') return row.chips;
  if (row.type === 'process') return [row];
  if (row.type === 'image_album' || row.type === 'image_strip') return row.items.flatMap((item) => item.before ?? []);
  if (row.type === 'entry') return (row as TextItem<EntryView>).before ?? [];
  return [];
}
const activityChips = computed(() => groups.value.flatMap(rowActivities));
const rowEvents = (row: ChatRow): RailEvent[] => {
  const chips = rowActivities(row);
  return chips.flatMap((chip: any): RailEvent[] =>
    chip.type === 'process'
      ? chipEvents(chip, resultLookup(chip, toolResults.value)).map((event) => ({
          chipKey: chip.key,
          stepKey: event.key,
          icon: event.icon,
          failed: event.failed,
          warn: false,
          tip: event.title,
          seq: event.seq,
          step: event.step,
          preview: event.preview,
        }))
      : [
          {
            chipKey: chip.key,
            stepKey: null,
            icon: noticeIconName(chip.entry),
            failed: noticeFailed(chip.entry) || noticeTone(chip.entry) === 'error',
            warn: noticeTone(chip.entry) === 'warn',
            tip: noticeLabel(chip.entry),
            seq: chip.entry?.seq,
            step: { kind: 'entry', entry: chip.entry, key: chip.key },
            // Never preview untrusted event bodies in the gathered activity list.
            preview: chip.entry.payload?.metadata?.source === 'event_delivery' ? undefined : noticeText(chip.entry),
          },
        ],
  );
};
const railEvents = computed(() => groups.value.map(rowEvents));

// The rail follows the transcript's available width, independent of the shell breakpoint.
const wrapEl = ref<HTMLElement | null>(null);
const innerEl = ref<HTMLElement | null>(null);
const paneWidth = ref(0),
  columnWidth = ref(0);
const coarse = useMedia('(any-pointer: coarse)');
const compactImages = useMedia('(max-width: 599px)');
const touchLayout = computed(() => coarse.value || navigator.maxTouchPoints > 0);
const permanentTouchRail = computed(() => touchLayout.value && paneWidth.value >= 600);
const railPlans = computed(() => {
  const width = columnWidth.value || 736;
  return railEvents.value.map((events, index) =>
    events.length ? planRailRow(events, estimateRow(groups.value[index]!, width, compactImages.value)) : undefined,
  );
});
const railDrawer = computed(() =>
  touchLayout.value ? !permanentTouchRail.value : paneWidth.value > 0 && (paneWidth.value - columnWidth.value) / 2 < 64,
);
const railSwipe = useRailSwipe({ wrap: wrapEl, scroll: scrollEl, content: scrollContentEl, enabled: railDrawer });
const railToggleLabel = computed(() =>
  railSwipe.open.value ? tr('收起时间线', 'Hide timeline') : tr('展开时间线', 'Show timeline'),
);
const railToggle = ref<HTMLElement>();
useRailProximity(
  railToggle,
  computed(() => railDrawer.value && !touchLayout.value),
  true,
);

const workIndicator = computed(() =>
  chatWorkIndicator({
    running: running.value,
    phase: chat.snapshot.value?.phase,
    queue: chat.snapshot.value?.queue,
  }),
);
const footerStatus = computed<WorkActivity | null>(() => {
  const snapshot = chat.snapshot.value;
  if (chat.sessionId.value !== props.sessionId || snapshot?.id !== props.sessionId) return null;
  if (workIndicator.value === 'compacting') return { glyph: 'compact', label: i18n.t('chat.compacting') };
  if (running.value || snapshot.running || snapshot.phase === 'queued' || retries.value.length) return null;
  const outcome = runAttention.status(props.sessionId).last_run?.outcome;
  const hasSteer = chat.deliveries.value.some((item) => (item.mode ?? 'steer') === 'steer');
  const detail =
    workIndicator.value === 'stoppedResume'
      ? i18n.t(hasSteer ? 'chat.resumeHint' : 'chat.queueRetained', { n: snapshot.queue })
      : undefined;
  if (outcome === 'interrupted') return { glyph: 'stopped', label: sessionStatusLabel('stopped'), detail };
  if (detail) return { glyph: 'paused', label: sessionStatusLabel('paused'), detail };
  if (outcome === 'completed') return { glyph: 'completed', label: sessionStatusLabel('completed') };
  return null; // Failure already has a distinct transcript card; idle needs no footer.
});
const streamText = computed(() => streamState.value?.text || '');
const streamReasoning = computed(() => streamState.value?.reasoning || '');
const workStatus = computed(() => workActivity(streamState.value, awaitsAnswer(chat.snapshot.value)));
const standbyPreparing = computed(() => {
  return chat.stream.value?.standbyPreparing || chat.snapshot.value?.standby_preparing;
});

// The live and saved answer share one Markdown document and typography.
const { liveMarkdown } = useLiveMarkdown(streamText);
// A live answer already occupies its final place in the flow. Bind its key
// only when a unique new segment matches; never borrow an older reply's DOM.
const streamKey = ref('');
let serial = 0;
const identities = new Map<string, string>();
const committedKey = ref('');
const tailStatus = computed(() => (workIndicator.value === 'run' ? workStatus.value : footerStatus.value));
const settlingText = computed(
  () =>
    !!streamKey.value || (!!committedKey.value && groups.value.at(-1)?.key === committedKey.value && !runFailure.value),
);
const documentRows = computed(() => {
  const result: { key: string; live?: boolean }[] = groups.value.map((row) => ({
    key: identities.get(row.key) ?? row.key,
  }));
  if (streamKey.value) result.push({ key: streamKey.value, live: true });
  return result;
});
const liveItem = computed(() => ({
  type: 'stream' as const,
  key: streamKey.value,
  blocks: [{ type: 'text' as const, text: liveMarkdown.value }],
}));

// Rows that just arrived slide in. A reply's text is excluded: it was already
// on screen while it streamed, and must not appear a second time.
const fresh = useFreshRows(
  groups,
  computed(() => props.sessionId),
  () => !chat.loadingInitial.value,
  (row) => !(row.type === 'entry' && row.entry.kind === 'assistant_message'),
);

const {
  stick,
  scrollbarHeld,
  lastScrollIntent,
  showJump,
  measureScroll,
  preserveReadingOnShrink,
  ensureHistoryScrollable,
  scrollIntent,
  onWheel,
  onTouchStart,
  onTouchMove,
  onTouchEnd,
  onKeydown,
  onPointerDown,
  onScroll,
  jumpLatest,
} = useChatScroll({
  history: chat,
  scrollEl,
  groups,
  sessionId: computed(() => props.sessionId),
  pageActive,
  running,
  streamState,
  owns,
  getEpoch,
  localOlder: () => flow.pageBack(),
  localNewer: () => flow.pageForward(),
  hasLocalTail: () => flow.hasLocalTail.value,
  latest: () => flow.latest(),
  write: (top) => flow.write(top),
});
const flow = useConversationDocument({
  rows: documentRows,
  view: scrollEl,
  inner: innerEl,
  active: pageActive,
  session: computed(() => props.sessionId),
  following: stick,
  held: scrollbarHeld,
  intent: lastScrollIntent,
  locating: () => chat.pendingSeq.value != null,
  changed: () => {
    measureScroll();
    void ensureHistoryScrollable();
  },
});
const { tiles, positions, hasLocalTail } = flow;
const railRows = computed<RailRow[]>(() => {
  const cache = positions.value;
  return railPlans.value.flatMap((plan, i) => (plan && cache[i] ? [{ plan, top: cache[i].start }] : []));
});
const railTotal = computed(() => Math.max(36, flow.total.value));
function navigate(direction: -1 | 1, message = false) {
  const el = scrollEl.value;
  if (!el) return;
  scrollIntent(direction < 0 ? 'history' : 'latest');
  stick.value = false;
  if (!message) {
    flow.write(el.scrollTop + direction * 96);
    return;
  }
  // Navigate by user turns, including measured chunks outside the DOM.
  const entries = positions.value.filter((row) => {
    const group = groups.value[row.index];
    return (
      (group?.type === 'entry' && group.entry.kind === 'user_message') ||
      (group?.type === 'image_strip' && group.items[0]?.entry.kind === 'user_message')
    );
  });
  const target =
    direction > 0
      ? entries.find((row) => row.start > el.scrollTop + 4)
      : entries.findLast((row) => row.start < el.scrollTop - 4);
  if (target) void flow.reveal(target.index);
  else if (direction < 0 || chat.hasMoreAfter.value || hasLocalTail.value)
    flow.write(direction > 0 ? el.scrollHeight : 0);
}
// Restore the passage, not the old pixel coordinate, when returning to a session.
function captureReading() {
  const el = scrollEl.value;
  if (!el || stick.value) return null;
  const top = innerEl.value?.getBoundingClientRect().top ?? el.getBoundingClientRect().top;
  const edge = el.getBoundingClientRect().top;
  const node = Array.from(el.querySelectorAll<HTMLElement>('.chat-virtual-row')).find(
    (row) => row.getBoundingClientRect().bottom > edge && row.offsetHeight > 0,
  );
  const row = groups.value[Number(node?.dataset.index)];
  return {
    key: row?.key ?? '',
    seq: Number(node?.querySelector('[data-seq]')?.getAttribute('data-seq')) || 0,
    inset: node ? node.getBoundingClientRect().top - top - el.scrollTop : 0,
    top: el.scrollTop,
  };
}
async function restoreReading(value: unknown) {
  const mark = value as ReturnType<typeof captureReading>;
  const el = scrollEl.value;
  if (!mark || typeof mark.key !== 'string' || !Number.isFinite(mark.inset) || !Number.isFinite(mark.top) || !el)
    return;
  const own = epoch;
  scrollIntent('history');
  const intent = lastScrollIntent.value;
  if (mark.seq && !groups.value.some((r) => r.key === mark.key)) await chat.locate(props.sessionId, mark.seq, false);
  await nextTick();
  if (!owns(own) || intent !== lastScrollIntent.value) return;

  const index = groups.value.findIndex((r) => r.key === mark.key);
  if (index < 0) flow.write(mark.top);
  else await flow.reveal(index, 'start', mark.inset);
  measureScroll();
}
// The underlying log stays mounted during a mobile sheet visit. Preserve its visible row,
// not the absolute pixel captured by WebView's history/focus machinery. Never fetch history
// to restore a sheet: an explicit bookmark, session change, or new gesture takes precedence.
function holdSheetReading() {
  const el = scrollEl.value;
  if (!el || !el.clientHeight || !pageActive.value) return;
  const gen = epoch,
    intent = lastScrollIntent.value;
  const following = stick.value && el.scrollHeight - el.clientHeight - el.scrollTop <= 3;
  const row = !following && el.querySelectorAll<HTMLElement>('.chat-virtual-row[data-index]');
  const anchor =
    row && [...row].find((e) => e.offsetHeight && e.getBoundingClientRect().bottom > el.getBoundingClientRect().top);
  const initial = anchor ? positions.value[Number(anchor.dataset.index)] : undefined;
  const key = initial?.key,
    offset = el.scrollTop - (initial?.start ?? 0);
  return () => {
    function align() {
      if (
        !owns(gen) ||
        el !== scrollEl.value ||
        !pageActive.value ||
        !el!.isConnected ||
        lastScrollIntent.value !== intent ||
        chat.pendingSeq.value != null
      )
        return;
      if (following) {
        if (stick.value && el!.scrollHeight - el!.clientHeight - el!.scrollTop > 2) flow.write(el!.scrollHeight);
        return;
      }
      if (key === undefined) return;
      const item = positions.value.find((x) => x?.key === key);
      if (item) flow.write(item.start + offset);
    }
    align();
    void nextTick(() => requestAnimationFrame(align));
  };
}
defineExpose({ navigate, captureReading, restoreReading, holdSheetReading });

// Search and explicit navigation wake frozen chunks before querying the DOM.
const replies = inject(replyContextKey, undefined);
const { targetSeq, forcedOpen } = useSearchLocate(
  chat,
  groups,
  computed(() => ({
    scrollElement: scrollEl.value,
    scrollToOffset: flow.write,
    scrollToIndex: (i: number) => flow.reveal(i, 'center'),
  })),
  owns,
  getEpoch,
  (toward) => {
    scrollIntent(toward);
    measureScroll();
  },
  () => replies?.focus?.value?.seq,
  lastScrollIntent,
);
// Whether a row is itself the history entry a search result points at; a step or notice found
// among a reply's buttons is marked on its own (useSearchLocate).
function holdsTarget(row: ChatRow | undefined): boolean {
  const seq = targetSeq.value;
  if (seq == null || !row) return false;
  // Source-range references paint only their words; no whole-row search decoration.
  if (replies?.focus?.value?.seq === seq && replies.focus.value.start !== undefined) return false;
  if (row.type === 'entry') return row.entry.seq === seq;
  if (row.type === 'image_album' || row.type === 'image_strip') return row.items.some((item) => item.entry.seq === seq);
  if (row.type === 'question') return row.entry.seq === seq || row.result?.seq === seq;
  return false;
}

// Only an entry added during this live preview is eligible for the handoff.
// Use its whole text and reject ambiguity: earlier messages can have the same
// introduction (or even the same complete text) as the current reply.
const reading = useReadingHandoff({
  viewport: scrollEl,
  write: flow.write,
  content: scrollContentEl,
  following: stick,
  active: pageActive,
  intent: lastScrollIntent,
  session: computed(() => props.sessionId),
});
let beforeStream: number | null = null;
const sameText = (text: string) => text.replace(/\r\n/g, '\n').trim();
watch(
  streamText,
  (now, before) => {
    if (now && !before) {
      beforeStream = chat.entries.value.at(-1)?.seq ?? -1;
      streamKey.value = `stream:${++serial}`;
      committedKey.value = '';
      reading.cancel();
    } else if (!now && before && beforeStream !== null && chat.sessionId.value === props.sessionId) {
      const watermark = beforeStream;
      beforeStream = null;
      const matches = groups.value.filter(
        (row): row is TextItem<EntryView> =>
          row.type === 'entry' &&
          row.entry.kind === 'assistant_message' &&
          row.entry.seq > watermark &&
          sameText(
            row.blocks
              .filter((block) => block.type === 'text')
              .map((block) => block.text ?? '')
              .join('\n\n'),
          ) === sameText(before),
      );
      const committed = matches.length === 1 ? matches[0] : undefined;
      if (committed) {
        identities.set(committed.key, streamKey.value);
        committedKey.value = committed.key;
      }
      reading.begin(committed?.entry.seq);
      streamKey.value = '';
    } else if (!now) {
      streamKey.value = '';
      beforeStream = null;
    }
  },
  { flush: 'sync', immediate: true },
);
watch(
  () => props.sessionId,
  () => {
    beforeStream = null;
    identities.clear();
    streamKey.value = '';
    committedKey.value = '';
  },
  { flush: 'sync' },
);
watch(positions, reading.reconcile, { flush: 'post' });
// Stream end → one polite announcement
watch(running, (now, was) => {
  if (was && !now) announce(i18n.t('a11y.runDone'));
});

// Report pane geometry for responsive controls; never set a list height.
watch(
  [wrapEl, innerEl, scrollEl, scrollContentEl, pageActive],
  ([wrap, inner, scroll, content, active], _, cleanup) => {
    if (!wrap || !inner || !scroll || !content || !active) return;
    let layoutFrame = 0;
    let lastBox: DOMRectReadOnly | undefined;
    const observer = new ResizeObserver((entries) => {
      if (!scroll.clientWidth || !scroll.clientHeight) return;
      // Updating responsive rail classes can itself change the column width.
      // Only defer that write, never a reading correction or a tail landing.
      if (!layoutFrame && (paneWidth.value !== scroll.clientWidth || columnWidth.value !== inner.clientWidth)) {
        layoutFrame = requestAnimationFrame(() => {
          layoutFrame = 0;
          paneWidth.value = scroll.clientWidth;
          columnWidth.value = inner.clientWidth;
        });
      }
      const box = entries.find((entry) => entry.target === scroll)?.contentRect;
      if (box) {
        // The content box excludes the floating composer's bottom padding, so
        // this also catches its focus expansion just before the keyboard rises.
        if (
          lastBox &&
          box.width === lastBox.width &&
          box.height < lastBox.height &&
          scroll.closest('.chat-pane')?.querySelector(':scope > .composer.mobile') &&
          (document.documentElement.classList.contains('ime-resized') ||
            document.activeElement?.matches('input, textarea, [contenteditable=true]'))
        ) {
          preserveReadingOnShrink();
        }
        lastBox = box;
        flow.measure();
      }
      if (
        stick.value &&
        !scrollbarHeld.value &&
        chat.pendingSeq.value == null &&
        entries.some((entry) => entry.target === content || entry.target === scroll)
      )
        flow.write(scroll.scrollHeight);
      measureScroll();
      void ensureHistoryScrollable();
    });
    for (const node of [wrap, inner, scroll, content]) observer.observe(node);
    cleanup(() => {
      observer.disconnect();
      cancelAnimationFrame(layoutFrame);
    });
  },
  { flush: 'post', immediate: true },
);
</script>

<template>
  <div
    ref="wrapEl"
    class="chatlog-wrap"
    :class="{ 'rail-drawer': railDrawer, 'rail-touch-lane': permanentTouchRail }"
    @wheel.passive="onWheel"
    @touchstart.passive="
      flow.touchStart();
      onTouchStart($event);
    "
    @touchmove.passive="onTouchMove"
    @touchend.passive="
      flow.touchEnd();
      onTouchEnd();
    "
    @touchcancel.passive="
      flow.touchEnd();
      onTouchEnd();
    "
  >
    <div v-if="chat.loadingOlder.value" class="history-loading" role="status" :aria-label="i18n.t('sessions.loading')">
      <span class="chat-skeleton older-skeleton" aria-hidden="true" />
    </div>
    <div
      ref="scrollEl"
      data-selection-viewport
      data-workspace-focus
      class="chatlog"
      data-scroll-preserve
      :data-following="stick"
      tabindex="0"
      @keydown="onKeydown"
      @pointerdown="onPointerDown"
      :data-scrollbar-held="scrollbarHeld"
      @scroll.passive="
        flow.onScroll();
        onScroll();
        reading.onScroll();
      "
    >
      <div class="chatlog-stage">
        <div ref="scrollContentEl" class="chatlog-content">
          <div
            v-if="chat.loadingInitial.value && !groups.length"
            class="history-skeleton"
            role="status"
            :aria-label="i18n.t('sessions.loading')"
            aria-busy="true"
          >
            <div class="chat-skeleton skeleton-user" aria-hidden="true" />
            <div class="skeleton-reply" aria-hidden="true"><span v-for="n in 3" :key="n" class="chat-skeleton" /></div>
          </div>
          <div v-else-if="!groups.length && !running" class="chat-empty hint">{{ i18n.t('chat.empty') }}</div>
          <div ref="innerEl" class="chatlog-inner" data-selection-group @copy="copyMessageSelection">
            <template v-for="v in tiles" :key="`${sessionId}:${v.key}`">
              <div
                v-if="v.spacer != null"
                aria-hidden="true"
                class="history-spacer"
                :style="{ height: `${v.spacer}px` }"
              />
              <div
                v-else
                class="chat-virtual-row"
                :data-flow-key="v.key"
                :data-index="v.index"
                :class="{
                  'history-target': holdsTarget(groups[v.index]),
                  'row-enter': fresh.has(groups[v.index]?.key ?? ''),
                  'live-text': v.key === streamKey,
                }"
                :style="{ minHeight: railPlans[v.index]?.minHeight ? `${railPlans[v.index]!.minHeight}px` : undefined }"
              >
                <div
                  v-if="userMessageAt(v.index)"
                  class="entry-anchor"
                  :data-seq="userMessageAt(v.index)?.seq"
                  :data-pending-input="userMessageAt(v.index)?.seq == null ? '' : undefined"
                >
                  <UserEntry v-bind="userMessageAt(v.index)" transcript />
                </div>
                <HistoryItem
                  v-else-if="v.key === streamKey || transcriptAt(v.index)"
                  :item="v.key === streamKey ? liveItem : transcriptAt(v.index)!"
                  :forced-keys="forcedOpen"
                  :session="sessionId"
                  :locate-seq="chat.pendingSeq.value ?? undefined"
                />
                <RunFailureCard
                  v-else-if="groups[v.index]?.type === 'status_run_error' && runFailure"
                  :failure="runFailure"
                >
                  <RetryRunButton :session="sessionId" />
                </RunFailureCard>
              </div>
            </template>
          </div>
          <template v-if="!hasLocalTail">
            <div v-if="!streamText && workIndicator === 'run' && streamReasoning" class="live-row">
              <ThinkingViewport :key="sessionId" :text="streamReasoning" :tool="streamState?.currentTool" />
            </div>
            <RetryStatus v-if="retries.length" class="live-row" :retries="retries" />
            <div v-else-if="tailStatus || settlingText" :key="`status:${sessionId}`" class="live-row tail-status">
              <Transition name="live-work">
                <WorkStatus
                  v-if="tailStatus"
                  :activity="tailStatus"
                  :note="workIndicator === 'run' && standbyPreparing ? i18n.t('chat.standbyPreparing') : undefined"
                />
              </Transition>
            </div>
          </template>
          <!-- Font-instance warmup: instantiates variable font styles once to prevent frame drops -->
          <div class="font-warmup" aria-hidden="true">
            <b>永</b><i>永</i><b><i>永</i></b
            ><span class="warm-display">标题</span><code>code</code>
          </div>
        </div>
        <!-- The rail lives in the scrolling content itself: it rides the log's native scroll with no
           JS on the path, so it can never run a frame behind the messages it annotates. -->
        <ActivityRail
          :key="sessionId"
          :rows="railRows"
          :total="railTotal"
          :visible="!railDrawer || railSwipe.open.value"
          :drawer="railDrawer"
          :permanent="permanentTouchRail"
          :session="sessionId"
          @open="openActivity"
        />
      </div>
    </div>

    <Hint v-if="!touchLayout && railDrawer && railRows.length" :text="railToggleLabel">
      <button
        ref="railToggle"
        type="button"
        class="rail-drawer-toggle btn ghost icon-only"
        :aria-label="railToggleLabel"
        :aria-expanded="railSwipe.open.value"
        @click="railSwipe.toggle"
      >
        <Icon :name="railSwipe.open.value ? 'chevron-left' : 'chevron-right'" :size="16" />
      </button>
    </Hint>

    <ActivityDialogs
      :key="sessionId"
      :chips="activityChips"
      :request="activityRequest"
      :session="sessionId"
      @dismiss="
        (requestId) => {
          if (activityRequest?.requestId === requestId) activityRequest = null;
        }
      "
      :forced-keys="forcedOpen"
      :locate-seq="chat.pendingSeq.value ?? undefined"
    />
    <Hint :text="i18n.t('chat.jumpLatest')" v-if="showJump"
      ><button type="button" class="jump-latest" :aria-label="i18n.t('chat.jumpLatest')" @click="jumpLatest">
        <Icon name="arrow-down" :size="20" aria-hidden="true" /></button
    ></Hint>
  </div>
</template>

<style scoped>
.rail-drawer-toggle.btn {
  position: absolute;
  top: 0;
  left: 0;
  z-index: 2;
  width: 24px;
  min-width: 24px;
  height: 28px;
  min-height: 28px;
  padding: 4px;
  color: var(--fg-subtle);
  background: transparent;
  border: 0;
  transition:
    color var(--dur-fast),
    opacity 100ms linear;
}
.rail-drawer-toggle.rail-proximity {
  opacity: var(--rail-proximity, 0);
}
.rail-drawer-toggle:focus-visible {
  opacity: 1;
  pointer-events: auto !important;
}
@media (hover: hover) {
  .rail-drawer-toggle:hover {
    color: var(--accent);
    background: transparent;
  }
}
@media (prefers-reduced-motion: reduce) {
  .rail-drawer-toggle {
    transition: none;
  }
}
.font-warmup {
  position: absolute;
  left: 0;
  top: 0;
  width: 1px;
  height: 1px;
  overflow: hidden;
  opacity: 0.01;
  pointer-events: none;
  z-index: -1;
  font: 400 1px/1 var(--prose);
}
.font-warmup .warm-display {
  font: 600 1px/1 var(--display);
}
.font-warmup code {
  font: 400 1px/1 var(--mono);
}

/* The live row keeps pre-wrap for the plain-text fallback; rendered
   markdown manages its own whitespace (pre inside code blocks). */
.live-text :deep(.markdown) {
  white-space: normal;
}

/* A single-line WorkStatus (24px glyph + 2 × 7px) plus .live-row padding. */
.tail-status {
  min-height: 58px;
}
.chat-virtual-row {
  display: flow-root;
}
/* A new row rises into place; `translate` leaves the row's positioning transform alone. */
.chat-virtual-row.row-enter > :deep(*) {
  animation: row-enter 420ms cubic-bezier(0.2, 0.8, 0.2, 1) both;
}
@keyframes row-enter {
  from {
    opacity: 0;
    translate: 0 14px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .chat-virtual-row.row-enter > :deep(*) {
    animation: fade-in var(--dur-reduced) var(--ease-out) both;
  }
}
</style>
