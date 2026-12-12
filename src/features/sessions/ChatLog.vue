<script setup lang="ts">
import type { TranscriptRow } from '../../domain/chat/transcript.ts';
import RunFailureCard from '../../domain/chat/RunFailureCard.vue';
import Icon from '../../ui/components/Icon.vue';
import Hint from '../../ui/components/Hint.vue';
import { useMedia } from '../../ui/composables/useMedia.ts';
import { useRailProximity } from './useRailProximity.ts';
import { computed, inject, nextTick, onUnmounted, provide, ref, watch } from 'vue';
import { replyContextKey } from '../../domain/references/context.ts';
import { defaultRangeExtractor, useVirtualizer } from '@tanstack/vue-virtual';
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
import Markdown from '../../domain/references/ReferenceMarkdown.vue';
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
import { fileCardsHeight } from './fileChanges.ts';
import { rowBlobMentions } from './rowBlobMentions.ts';
import { measureChatElement, observeChatRect, refreshChatViewport } from '../../domain/chat/virtualMeasurements.ts';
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

// A session owns its activity windows; virtual rows never own modal lifetimes.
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
            preview: noticeText(chip.entry),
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
// Pure scroll ticks do not replace the measurement snapshot. Only row origins, never
// node identities or offsets within a row, follow real height corrections.
const measuredRows = computed(() => {
  const v = virtualizer.value;
  v.getTotalSize();
  return v.measurementsCache;
});
const railRows = computed<RailRow[]>(() => {
  const cache = measuredRows.value;
  return railPlans.value.flatMap((plan, i) => (plan && cache[i] ? [{ plan, top: cache[i]!.start }] : []));
});
const railTotal = computed(() => Math.max(36, virtualizer.value.getTotalSize()));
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
const liveTextEl = ref<HTMLElement | null>(null);
const handoffMeasure = ref<{ key: string; height: number }>();
// operation_finished, the committed text and the last_run projection travel
// separately. Keep one status slot across that gap; a stale completed status
// must not create a second footer below a still-visible streaming answer.
const tailStatus = computed(() => (workIndicator.value === 'run' ? workStatus.value : footerStatus.value));
const settlingText = computed(
  () =>
    !!streamText.value ||
    (!!handoffMeasure.value && groups.value.at(-1)?.key === handoffMeasure.value.key && !runFailure.value),
);
function estimateChatRow(row: ChatRow, width: number, measure = handoffMeasure.value) {
  if (row.type === 'entry' && row.entry.kind === 'assistant_message' && measure?.key === row.key) {
    const mentions = rowBlobMentions(row);
    const extra = fileCardsHeight(row) + (mentions.length ? 18 + mentions.length * 58 : 0) + (row.usage ? 24 : 0);
    return measure.height + 20 + extra;
  }
  return estimateRow(row, width, compactImages.value);
}

// Rows that just arrived slide in. A reply's text is excluded: it was already
// on screen while it streamed, and must not appear a second time.
const fresh = useFreshRows(
  groups,
  computed(() => props.sessionId),
  () => !chat.loadingInitial.value,
  (row) => !(row.type === 'entry' && row.entry.kind === 'assistant_message'),
);

const pinnedOlderKey = ref<string>();
const virtualizer = useVirtualizer(
  computed(() => {
    const items = groups.value;
    const session = props.sessionId;
    const width = columnWidth.value || innerEl.value?.clientWidth || 736;
    const measure = handoffMeasure.value;
    const pinned = pinnedOlderKey.value ? items.findIndex((row) => row.key === pinnedOlderKey.value) : -1;
    return {
      count: items.length,
      enabled: pageActive.value,
      getScrollElement: () => scrollEl.value,
      observeElementRect: observeChatRect,
      measureElement: measureChatElement,
      // Row measurements can change the sizer and mounted range. Apply observer
      // results on the next frame rather than re-entering layout delivery itself.
      useAnimationFrameWithResizeObserver: true,
      estimateSize: (i: number) =>
        Math.max(railPlans.value[i]?.minHeight ?? 0, estimateChatRow(items[i]!, width, measure)),
      overscan: 6,
      rangeExtractor:
        pinned < 0
          ? defaultRangeExtractor
          : (range: Parameters<typeof defaultRangeExtractor>[0]) => {
              const visible = defaultRangeExtractor(range);
              if (!visible.includes(pinned)) visible.push(pinned);
              return visible.sort((a, b) => a - b);
            },
      getItemKey: (i: number) => `${session}:${items[i]!.key}`,
      // Older pages are anchored after Vue commits the new sizer. The
      // virtualizer's end anchor writes before that commit and gets clamped
      // to the old scroll range, jumping to unrelated earlier messages.
      anchorTo: 'start',
      followOnAppend: false,
    };
  }),
);

// During a prepend, the size changes that matter are those before the same
// visible row, including the previous row's part inside the viewport.
let prependAnchor: { key: string; index: number; valid: () => boolean; width: number } | undefined;
function committedRowInView(view: HTMLElement, inner: HTMLElement) {
  const viewport = view.getBoundingClientRect();
  const column = inner.getBoundingClientRect();
  function rowAt(node: Node | null, offset: number) {
    if (!(node instanceof Text) || offset < 0 || !node.length) return;
    const parent = node.parentElement;
    const row = parent?.closest<HTMLElement>('.chat-virtual-row[data-index]');
    if (
      !row ||
      !inner.contains(row) ||
      !parent?.closest('.entry-anchor[data-seq]') ||
      !parent.closest('.markdown, [data-selectable-text]') ||
      parent.closest('button, [aria-hidden=true]')
    )
      return;
    const range = document.createRange();
    range.setStart(node, Math.min(offset, node.length - 1));
    range.setEnd(node, Math.min(offset + 1, node.length));
    const char = range.getBoundingClientRect();
    if (char.height > 0 && char.bottom > viewport.top && char.top < viewport.bottom) return row;
  }
  const selection = document.getSelection();
  if (selection && !selection.isCollapsed) {
    const selected = rowAt(selection.anchorNode, selection.anchorOffset);
    if (selected) return selected;
  }
  for (const y of [0.46, 0.25, 0.65, 0.08, 0.84])
    for (const x of [0.35, 0.5, 0.67, 0.2, 0.82]) {
      const left = column.left + column.width * x;
      const top = viewport.top + viewport.height * y;
      const hit = document.caretPositionFromPoint?.(left, top);
      const range = hit ? null : document.caretRangeFromPoint?.(left, top);
      const row = rowAt(hit?.offsetNode ?? range?.startContainer ?? null, hit?.offset ?? range?.startOffset ?? 0);
      if (row) return row;
    }
  // Image-only viewport: preserve a visible committed message, never a rail
  // host or the live tail. If none survives there is nothing to restore.
  return [...inner.querySelectorAll<HTMLElement>('.chat-virtual-row[data-index]')].find((candidate) => {
    const box = candidate.getBoundingClientRect();
    return (
      box.height > 0 &&
      box.bottom > viewport.top + 2 &&
      box.top < viewport.bottom &&
      !!candidate.querySelector('.entry-anchor[data-seq]')
    );
  });
}
function captureOlderAnchor(valid: () => boolean) {
  const el = scrollEl.value;
  const inner = innerEl.value;
  if (!el || !inner) return;
  const row = committedRowInView(el, inner);
  if (!row) return;
  const index = Number(row.dataset.index);
  const item = virtualizer.value.measurementsCache[index];
  const key = groups.value[index]?.key;
  if (!item || !key) return;
  const top = el.scrollTop;
  const start = item.start;
  const anchor = { key: String(item.key), index, valid, width: inner.clientWidth };
  pinnedOlderKey.value = key; // One surviving virtual row; preserve its DOM and active selection during the splice.
  return {
    restore() {
      if (!anchor.valid() || el !== scrollEl.value || inner !== innerEl.value || anchor.width !== inner.clientWidth)
        return;
      const instance = virtualizer.value;
      instance.getTotalSize();
      const next = instance.measurementsCache.find((entry) => entry.key === anchor.key);
      if (!next) return;
      anchor.index = next.index;
      prependAnchor = anchor;
      // Only content strictly before the same keyed message can contribute.
      // Difference coordinates share one virtual origin (no viewport padding).
      el.scrollTop = top + next.start - start;
      // Unpinning recalculates the window before the native scroll event. Give
      // it the offset the browser accepted, or the old window unmounts the
      // selected text and remounts it one frame later at the same coordinates.
      instance.scrollOffset = el.scrollTop;
    },
    release() {
      if (pinnedOlderKey.value === key) pinnedOlderKey.value = undefined;
    },
  };
}

// Decide against the geometry *before* the change. An overscan row can grow
// past the old viewport by thousands of pixels; that does not make it the row
// we were reading. Conversely, a row already spanning the top keeps its origin.
let retryAfterLayout = false;
watch(
  virtualizer,
  (instance) => {
    instance.shouldAdjustScrollPositionOnItemSizeChange = (item, delta, current) => {
      const view = current.scrollElement;
      const inner = innerEl.value;
      if (!view || !inner || scrollbarHeld.value) return false;
      const offset = current.scrollOffset ?? view.scrollTop;
      let beforeReader: boolean | undefined;
      if (prependAnchor) {
        const anchor = prependAnchor;
        if (anchor.valid() && anchor.width === inner.clientWidth) {
          if (current.measurementsCache[anchor.index]?.key !== anchor.key)
            anchor.index = current.measurementsCache.findIndex((entry) => entry.key === anchor.key);
          if (anchor.index >= 0) beforeReader = item.index < anchor.index;
        }
        if (beforeReader === undefined) prependAnchor = undefined;
      }
      if (beforeReader === undefined) {
        // offsetTop is relative to .chatlog-content and misses the scrollport's padding.
        const origin = inner.getBoundingClientRect().top - view.getBoundingClientRect().top + view.scrollTop;
        beforeReader = origin + item.end <= offset + 0.5;
      }
      if (beforeReader && delta > 0 && offset + delta > view.scrollHeight - view.clientHeight + 0.5)
        retryAfterLayout = true;
      return beforeReader;
    };
  },
  { immediate: true },
);
// The adapter runs _willUpdate when options change, but not after a pure
// measurement. Let the virtualizer retry its own clamped correction once the
// larger sizer exists, before paint. Never queue our own stale scroll target.
watch(
  virtualizer,
  (instance) => {
    if (!retryAfterLayout) return;
    retryAfterLayout = false;
    if (pageActive.value && !scrollbarHeld.value) instance._willUpdate();
  },
  { flush: 'post' },
);

function navigate(direction: -1 | 1, message = false) {
  const el = scrollEl.value;
  if (!el) return;
  scrollIntent(direction < 0 ? 'history' : 'latest');
  stick.value = false;
  if (!message) {
    el.scrollBy({ top: direction * 96, behavior: 'auto' });
    return;
  }
  // Navigate by user turns, using every virtual row rather than only mounted DOM nodes.
  const entries = virtualizer.value.measurementsCache.filter((row) => {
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
  if (target) virtualizer.value.scrollToIndex(target.index, { align: 'start' });
  else if (direction < 0 || chat.hasMoreAfter.value)
    el.scrollTo({ top: direction > 0 ? el.scrollHeight : 0, behavior: 'auto' });
}
// Save only the passage being read on the originating history entry. Virtual row
// estimates above it may change while this conversation is not mounted.
function captureReading() {
  const el = scrollEl.value;
  if (!el || stick.value) return null;
  const top = el.getBoundingClientRect().top;
  const node = Array.from(el.querySelectorAll<HTMLElement>('.chat-virtual-row')).find(
    (row) => row.getBoundingClientRect().bottom > top && row.offsetHeight > 0,
  );
  const row = groups.value[Number(node?.dataset.index)];
  return {
    key: row?.key ?? '',
    seq: Number(node?.querySelector('[data-seq]')?.getAttribute('data-seq')) || 0,
    inset: node ? node.getBoundingClientRect().top - top : 0,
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
  if (mark.seq && !groups.value.some((r) => r.key === mark.key)) await chat.locate(props.sessionId, mark.seq, false);
  await nextTick();
  if (!owns(own)) return;
  el.scrollTop = mark.top;
  const index = groups.value.findIndex((r) => r.key === mark.key);
  if (index < 0) return;
  const interrupted = new AbortController();
  const cancel = () => interrupted.abort();
  for (const event of ['pointerdown', 'wheel', 'keydown'])
    el.addEventListener(event, cancel, { passive: true, signal: interrupted.signal });
  try {
    // Measurements settle over several frames after a virtual window is replaced.
    for (let n = 0; n < 6; n++) {
      await new Promise(requestAnimationFrame);
      if (!owns(own) || stick.value || interrupted.signal.aborted) return;
      const row = el.querySelector<HTMLElement>(`.chat-virtual-row[data-index="${index}"]`);
      if (!row) {
        const item = virtualizer.value.measurementsCache[index];
        if (item) el.scrollTop = item.start - mark.inset;
        continue;
      }
      const delta = row.getBoundingClientRect().top - el.getBoundingClientRect().top - mark.inset;
      if (Math.abs(delta) > 1) el.scrollTop += delta;
    }
  } finally {
    cancel();
  }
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
  const initial = anchor ? virtualizer.value.measurementsCache[Number(anchor.dataset.index)] : undefined;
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
        if (stick.value && el!.scrollHeight - el!.clientHeight - el!.scrollTop > 2) el!.scrollTop = el!.scrollHeight;
        return;
      }
      if (key === undefined) return;
      const v = virtualizer.value;
      v.getTotalSize();
      const item = v.measurementsCache.find((x) => x.key === key);
      if (item && Math.abs(el!.scrollTop - (item.start + offset)) > 2) el!.scrollTop = item.start + offset;
    }
    align();
    void nextTick(() => requestAnimationFrame(align));
  };
}
defineExpose({ navigate, captureReading, restoreReading, holdSheetReading });

const measureElement = (el: unknown) => {
  if (el) virtualizer.value.measureElement(el as HTMLElement);
};

// During scrolling TanStack defers mount measurements to ResizeObserver. A
// large underestimate can paint through the next several rows before then.
// Measure only newly mounted rows above the visible range, once the entire
// Vue patch is in the DOM but before paint. Leave later changes to the observer.
function mountAboveViewport(index: number, node: unknown) {
  const v = virtualizer.value;
  if (!v.isScrolling || !v.range || index >= v.range.startIndex || pinnedOlderKey.value) return;
  if (!(node instanceof HTMLElement) || !node.isConnected || !pageActive.value) return;
  const item = v.measurementsCache[index];
  if (!item || v.elementsCache.get(item.key) !== node) return;
  v.resizeItem(index, measureChatElement(node, undefined, v));
}

// Reactive scroll & pagination management
const {
  stick,
  scrollbarHeld,
  lastScrollIntent,
  showJump,
  measureScroll,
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
  captureOlderAnchor,
});

// Search locate & virtual item expansion
const replies = inject(replyContextKey, undefined);
const { targetSeq, forcedOpen } = useSearchLocate(
  chat,
  groups,
  virtualizer,
  owns,
  getEpoch,
  (toward) => {
    scrollIntent(toward);
    measureScroll();
  },
  () => replies?.focus?.value?.seq,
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
  live: liveTextEl,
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
      handoffMeasure.value = undefined;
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
      const height = liveTextEl.value?.offsetHeight;
      if (committed && height) handoffMeasure.value = { key: committed.key, height };
      reading.begin(committed?.entry.seq);
    }
  },
  { flush: 'sync' },
);
watch(
  () => props.sessionId,
  () => {
    beforeStream = null;
    handoffMeasure.value = undefined;
  },
  { flush: 'sync' },
);
// Measurement updates driven by the virtualizer change row transforms even
// without resizing the anchored row; reconcile after that DOM commit as well.
watch(virtualizer, reading.reconcile, { flush: 'post', deep: false });

// Stream end → one polite announcement
watch(running, (now, was) => {
  if (was && !now) announce(i18n.t('a11y.runDone'));
});

function refreshVirtualMeasurements(reset = false) {
  if (!pageActive.value) return;
  refreshChatViewport(virtualizer.value, reset);
}

// A cached page can reappear with the same DOM and no new model output. Restore its viewport
// and discard hidden/previous-session row sizes now, rather than waiting for a new response.
watch(
  [pageActive, () => props.sessionId],
  async (_, __, cleanup) => {
    let cancelled = false;
    cleanup(() => {
      cancelled = true;
    });
    const gen = epoch;
    await nextTick();
    if (!cancelled && owns(gen)) refreshVirtualMeasurements(true);
  },
  { immediate: true, flush: 'post' },
);

// After every layout change (measure, groups, stream) re-derive scroll state
watch([() => groups.value.length, () => virtualizer.value.getVirtualItems().length], async () => {
  const gen = epoch;
  await nextTick();
  if (owns(gen)) measureScroll();
});

// Initial estimates can settle after the first tail landing. Follow late
// content growth only while the reader still wants the latest.
// The rail's available margin is read from the frame, the words' column and the window,
// so every one of them is watched: a sidebar opening, the composer growing, the window resized.
// Each change is re-read a frame later, when the new layout has settled, so the drawer follows
// the available space. The rail itself needs none of this to
// scroll: it lives in the content and rides the native scroll with no JS on the path.
watch(
  [wrapEl, innerEl, scrollContentEl, scrollEl],
  ([wrap, inner, content, scroll], _, cleanup) => {
    const elements = [wrap, inner, content, scroll].filter((element): element is HTMLElement => !!element);
    if (!elements.length) return;
    let frame = 0;
    let layoutChanged = false;
    let contentChanged = false;
    const schedule = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const measureLayout = layoutChanged;
        const followContent = contentChanged;
        layoutChanged = contentChanged = false;
        if (measureLayout) {
          refreshVirtualMeasurements();
          paneWidth.value = scroll?.clientWidth ?? 0;
          columnWidth.value = inner?.offsetWidth ?? 0;
        }
        void ensureHistoryScrollable();
        if (followContent && pageActive.value && stick.value && !scrollbarHeld.value) {
          const scroll = scrollEl.value;
          if (scroll) scroll.scrollTop = scroll.scrollHeight;
        }
      });
    };
    const observer = new ResizeObserver((entries) => {
      layoutChanged ||= entries.some(
        (entry) => entry.target === wrap || entry.target === inner || entry.target === scroll,
      );
      contentChanged ||= entries.some((entry) => entry.target === content);
      schedule();
    });
    const resized = () => {
      layoutChanged = true;
      schedule();
    };
    for (const element of elements) observer.observe(element);
    window.addEventListener('resize', resized);
    cleanup(() => {
      observer.disconnect();
      window.removeEventListener('resize', resized);
      cancelAnimationFrame(frame);
    });
  },
  { immediate: true },
);
</script>

<template>
  <div
    ref="wrapEl"
    class="chatlog-wrap"
    :class="{ 'rail-drawer': railDrawer, 'rail-touch-lane': permanentTouchRail }"
    @wheel.passive="onWheel"
    @touchstart.passive="onTouchStart"
    @touchmove.passive="onTouchMove"
    @touchend.passive="onTouchEnd"
    @touchcancel.passive="onTouchEnd"
  >
    <div v-if="chat.loadingOlder.value" class="history-loading" role="status" :aria-label="i18n.t('sessions.loading')">
      <span class="chat-skeleton older-skeleton" aria-hidden="true" />
    </div>
    <div
      ref="scrollEl"
      data-selection-viewport
      class="chatlog"
      data-scroll-preserve
      :data-following="stick"
      tabindex="0"
      @keydown="onKeydown"
      @pointerdown="onPointerDown"
      :data-scrollbar-held="scrollbarHeld"
      @scroll.passive="onScroll"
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
          <div
            ref="innerEl"
            class="chatlog-inner"
            :style="{ height: `${virtualizer.getTotalSize()}px`, position: 'relative', width: '100%' }"
          >
            <div
              v-for="v in virtualizer.getVirtualItems()"
              :key="String(v.key)"
              class="chat-virtual-row"
              :ref="measureElement"
              @vue:mounted="mountAboveViewport(v.index, $event.el)"
              :data-index="v.index"
              :class="{
                'history-target': holdsTarget(groups[v.index]),
                'row-enter': fresh.has(groups[v.index]?.key ?? ''),
              }"
              :style="{
                position: 'absolute',
                top: 0,
                left: 0,
                width: '100%',
                minHeight: railPlans[v.index]?.minHeight ? `${railPlans[v.index]!.minHeight}px` : undefined,
                transform: `translateY(${v.start}px)`,
              }"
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
                v-else-if="transcriptAt(v.index)"
                :item="transcriptAt(v.index)!"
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
          </div>
          <div
            v-if="streamText || (workIndicator === 'run' && streamReasoning)"
            :key="`live:${sessionId}`"
            class="live-row"
          >
            <div v-if="streamText" ref="liveTextEl" class="live-text">
              <Markdown data-selectable-text :text="liveMarkdown" streaming />
            </div>
            <ThinkingViewport
              v-else-if="workIndicator === 'run' && streamReasoning"
              :key="sessionId"
              :text="streamReasoning"
              :tool="streamState?.currentTool"
            />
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
