<script setup lang="ts">
import type { InputMode, QueuedAttachment, QueuedDelivery } from '../../core/api/types.ts';
// Messages waiting for delivery, grouped by the mode selected at submission. The composer's toolbar shows how many
// wait - a clock and a count - and pressing it opens them in a bubble above, like BTW's. Rows reorder
// by dragging, edit, or go. The protocol has no in-place edit, so edit cancels the queued delivery and
// hands the original text back to the composer (cancel-first is race-free: if the loop already
// consumed it, nothing is refilled); delete is a plain cancel. Refill travels as a callback prop, not
// an emit: the emit happens after an await, and by then the row's removal (local or via the delivery
// SSE) may have unmounted this component - Vue drops emits on unmounted instances.
import { describeError } from '../../core/i18n/errorMessages.ts';
import { SESSION_PROVIDER_UNAVAILABLE } from '../../core/errors.ts';
import { getConnectionScope, isApiError } from '../../core/api/client.ts';
import { showError } from '../../ui/errorDialog.ts';
import { reportUnavailableProvider } from '../../domain/chat/providerUnavailable.ts';
const errorDetail = (error: unknown) => describeError(error).message;
import { computed, nextTick, onUnmounted, reactive, ref, watch } from 'vue';
import { PopoverArrow, PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger } from 'reka-ui';
import { i18n } from '../../core/i18n/index.ts';
import { chat as liveChat, type ChatApi } from '../../core/state/chatSlice.ts';
import { toast } from '../../ui/toast.ts';
import Hint from '../../ui/components/Hint.vue';
import Icon from '../../ui/components/Icon.vue';
import BubbleSurface from '../../ui/components/BubbleSurface.vue';
import MenuBackdrop from '../../ui/components/MenuBackdrop.vue';
import { AnimatePresence, ReorderGroup, ReorderItem, useDragControls } from 'motion-v';
import { tr } from '../../core/i18n/tr.ts';
import { prefersReducedMotion, REDUCED_FADE_MS, useReducedMotion } from '../../ui/motion/reducedMotion.ts';
import { snapReorderDrag } from '../../ui/motion/reorderMotion.ts';
import { awaitsAnswer } from '../../core/questionWatch.ts';
import { usePageActivity } from '../../ui/composables/usePageActivity.ts';
import { useBackLayer } from '../../ui/composables/useBackLayer.ts';

import { pendingUserContent, type PendingMessage } from '../../core/state/pendingMessages.ts';
const props = defineProps<{
  queue?: Pick<
    ChatApi,
    'snapshot' | 'stream' | 'sessionId' | 'retryRun' | 'retryingRun' | 'moveQueued' | 'cancelQueued'
  >;
  defaultOpen?: boolean;
  items: QueuedDelivery[];
  pending?: PendingMessage[];
  refill: (text: string, attachments: QueuedAttachment[], mode: InputMode) => void;
}>();
const chat = props.queue ?? liveChat;
const queueKey = (item: { id: string; client_request_id?: string }) => item.client_request_id ?? item.id;
const pendingRows = computed(() => {
  const delivered = new Set(props.items.map(queueKey));
  return (props.pending ?? [])
    .filter((item) => !delivered.has(item.id))
    .map((item) => ({
      id: item.id,
      mode: item.mode ?? 'steer',
      text: pendingUserContent(item.owner, item.draft)
        .flatMap((block) => (block.type === 'text' ? [block.text] : []))
        .join(' '),
      attachments: item.draft.attachments,
    }));
});
const count = computed(() => props.items.length + pendingRows.value.length);

// Attachment indicator: queued rows carry per-item references from the
// control-plane projection; the dock only consumes "has an image" (files do
// not count) and renders one image glyph — the composer picker's own icon —
// never a count.
const hasImages = (item: { attachments: { kind: string }[] }): boolean => {
  const a = item.attachments;
  return Array.isArray(a) && a.some((x) => x?.kind === 'image');
};
const refillable = (item: QueuedDelivery): boolean =>
  Boolean(item.text) || (Array.isArray(item.attachments) && item.attachments.length > 0);

// The run waits on an ask_user form; what is queued goes in once the form is answered.
const awaitingAnswer = computed(() => awaitsAnswer(chat.snapshot.value));
// A scheduled run can fail before it consumes a durable input. Resume the
// existing queue explicitly; don’t submit another copy of the message.
const canContinue = computed(() => {
  const session = chat.snapshot.value;
  return (
    props.items.some((item) => item.mode !== 'queue') &&
    session &&
    !session.running &&
    !chat.stream.value.active &&
    !awaitingAnswer.value
  );
});
async function continueQueue() {
  const id = chat.sessionId.value;
  if (!id || !canContinue.value || chat.retryingRun.value) return;
  try {
    await chat.retryRun(id);
  } catch (error) {
    if (chat.sessionId.value !== id) return;
    if (isApiError(error, SESSION_PROVIDER_UNAVAILABLE, 409)) reportUnavailableProvider('run');
    else showError({ title: tr('无法继续队列', 'Could not continue the queue'), error });
  }
}

const open = ref(!!props.defaultOpen);
useBackLayer(
  () => open.value,
  () => {
    open.value = false;
  },
  () => 75,
);
// A page left with the queue open would leave its backdrop over the next one.
watch(usePageActivity(), (active) => {
  if (!active) open.value = false;
});
// The last queued message can disappear while the bubble is open. Let it close
// before the toolbar's leave transition removes its trigger.
watch(count, (count) => {
  if (!count) open.value = false;
});
const label = computed(() => tr(`待发送消息（${count.value} 条）`, `Queued messages (${count.value})`));
function closedFocus(event: Event) {
  if (count.value) return;
  // The trigger is about to leave the toolbar; do not return keyboard focus
  // to a button that no longer exists. Leave focus elsewhere untouched.
  event.preventDefault();
  const active = document.activeElement;
  if (active === trigger.value || active?.closest('.queue-bubble'))
    trigger.value?.closest('.composer')?.querySelector<HTMLElement>('.composer-input')?.focus({ preventScroll: true });
}
// A message joining the queue while the bubble is shut nudges the button.
const trigger = ref<HTMLElement>();
let arrivalAnimation: Animation | undefined;
onUnmounted(() => arrivalAnimation?.cancel());
async function signalArrival() {
  await nextTick();
  if (open.value || !trigger.value) return;
  arrivalAnimation?.cancel();
  const reduced = prefersReducedMotion();
  arrivalAnimation = trigger.value.animate(
    reduced
      ? [{ color: 'var(--fg-subtle)' }, { color: 'var(--accent)', offset: 0.4 }, { color: 'var(--fg-subtle)' }]
      : [
          { transform: 'translateY(0)', color: 'var(--fg-subtle)' },
          { transform: 'translateY(-3px)', color: 'var(--accent)', offset: 0.4 },
          { transform: 'translateY(0)', color: 'var(--fg-subtle)' },
        ],
    { duration: reduced ? REDUCED_FADE_MS : 360, easing: 'ease-out' },
  );
}
let pendingScroll = false;
async function scrollLatest() {
  await nextTick();
  if (open.value && list.value && !moving.value) {
    list.value.scrollTo({ top: list.value.scrollHeight, behavior: prefersReducedMotion() ? 'instant' : 'smooth' });
    pendingScroll = false;
  }
}
watch(
  () => [...props.items.map(queueKey), ...pendingRows.value.map((item) => item.id)],
  (ids, previous) => {
    if (previous && ids.some((id) => !previous.includes(id))) {
      pendingScroll = true;
      void scrollLatest();
      void signalArrival();
    }
  },
);
watch(open, (isOpen) => {
  if (!isOpen) {
    release();
    return;
  }
  pendingScroll = true;
  void scrollLatest();
});

// Reordering is Motion's Reorder: it moves the order while a row is dragged, slides the others
// out of the way, scrolls the list at its edges and settles the row into its slot on release.
// A mouse drags a row straight away; a finger holds it a moment first, so a swipe still scrolls.
const list = ref<HTMLElement>();
const modes = ['steer', 'queue'] as const;
const modeOf = (item: QueuedDelivery): InputMode => item.mode ?? 'steer';
const order = reactive<Record<InputMode, string[]>>({ steer: [], queue: [] });
const forMode = (mode: InputMode) => props.items.filter((item) => modeOf(item) === mode);
const groups = computed(() =>
  modes.flatMap((mode) => {
    const ordered = order[mode].flatMap((id) => props.items.find((item) => item.id === id) ?? []);
    const pending = pendingRows.value.filter((item) => item.mode === mode);
    return ordered.length || pending.length
      ? [
          {
            mode,
            ordered,
            pending,
            title:
              mode === 'steer' ? tr('加入当前运行', 'Join current run') : tr('当前运行结束后', 'After current run'),
          },
        ]
      : [];
  }),
);
const moving = ref<string | null>(null);
const busy = ref(false);
const reduced = useReducedMotion();
watch(reduced, () => arrivalAnimation?.cancel());
const controls = new Map<string, ReturnType<typeof useDragControls>>();
const controlsOf = (id: string) => controls.get(id) ?? controls.set(id, useDragControls()).get(id)!;
let before: string[] = [];
let pressed: { x: number; y: number } | undefined;
let holdTimer: ReturnType<typeof setTimeout> | undefined;
watch(
  () => props.items,
  (items) => {
    const ids = items.map((item) => item.id);
    for (const id of controls.keys()) if (!ids.includes(id)) controls.delete(id);
    for (const mode of modes) {
      const current = forMode(mode).map((item) => item.id);
      order[mode] =
        moving.value || busy.value
          ? [...order[mode].filter((id) => current.includes(id)), ...current.filter((id) => !order[mode].includes(id))]
          : current;
    }
  },
  { immediate: true },
);
function press(event: PointerEvent, item: QueuedDelivery) {
  if (
    (event.target as HTMLElement).closest('button') ||
    busy.value ||
    event.button !== 0 ||
    order[modeOf(item)].length < 2
  )
    return;
  if (event.pointerType !== 'touch') {
    controlsOf(item.id).start(event);
    return;
  }
  release();
  pressed = { x: event.clientX, y: event.clientY };
  holdTimer = setTimeout(() => {
    if (pressed) controlsOf(item.id).start(event);
  }, 220);
}
function release() {
  clearTimeout(holdTimer);
  pressed = undefined;
}
function slide(event: PointerEvent) {
  if (pressed && Math.hypot(event.clientX - pressed.x, event.clientY - pressed.y) > 6) release();
}
// Once a finger has picked a row up, the list must not scroll under it.
function holdStill(event: TouchEvent) {
  if (moving.value) event.preventDefault();
}
onUnmounted(release);
function dragStart(item: QueuedDelivery) {
  release();
  before = [...order[modeOf(item)]];
  moving.value = item.id;
}
async function dragEnd(item: QueuedDelivery) {
  moving.value = null;
  if (before.join(',') !== order[modeOf(item)].join(',')) await saveOrder(item);
  if (pendingScroll) void scrollLatest();
}
async function saveOrder(item: QueuedDelivery) {
  const mode = modeOf(item);
  const ids = order[mode];
  const index = ids.indexOf(item.id);
  if (index < 0) return;
  let next = ids[index + 1];
  if (!next && index > 0) {
    // The wire has one shared numeric queue. To drop after a same-mode row,
    // insert at that row's next position without changing any other pair's order.
    const remaining = props.items.filter((row) => row.id !== item.id);
    const previous = remaining.findIndex((row) => row.id === ids[index - 1]);
    if (previous < 0) return;
    next = remaining[previous + 1]?.id;
  }
  busy.value = true;
  try {
    await chat.moveQueued(item.id, next ?? null);
  } catch (e: any) {
    toast(tr('队列已变化，排序未保存。', 'Queue changed; order was not saved.') + ' ' + errorDetail(e));
  } finally {
    busy.value = false;
    for (const mode of modes) order[mode] = forMode(mode).map((item) => item.id);
  }
}
async function keyboardMove(event: KeyboardEvent, item: QueuedDelivery) {
  if (
    event.target !== event.currentTarget ||
    !['ArrowUp', 'ArrowDown'].includes(event.key) ||
    busy.value ||
    moving.value
  )
    return;
  event.preventDefault();
  const mode = modeOf(item);
  const index = order[mode].indexOf(item.id),
    next = index + (event.key === 'ArrowUp' ? -1 : 1);
  if (index < 0 || next < 0 || next >= order[mode].length) return;
  const ids = [...order[mode]];
  ids.splice(index, 1);
  ids.splice(next, 0, item.id);
  order[mode] = ids;
  await saveOrder(item);
}
async function remove(item: QueuedDelivery) {
  if (busy.value || moving.value) return;
  busy.value = true;
  try {
    await chat.cancelQueued(item.id, { optimistic: true });
  } catch (e: any) {
    toast(errorDetail(e), { tone: 'error' });
  } finally {
    busy.value = false;
  }
}
async function edit(item: QueuedDelivery) {
  if (busy.value || moving.value) return;
  busy.value = true;
  try {
    const owner = chat.sessionId.value;
    const scope = getConnectionScope();
    const cancelled = await chat.cancelQueued(item.id);
    if (chat.sessionId.value !== owner || getConnectionScope() !== scope) return;
    if (cancelled) props.refill(item.text || '', item.attachments, modeOf(item));
    else toast(i18n.t('chat.queueConsumed'));
  } catch (e: any) {
    toast(errorDetail(e), { tone: 'error' });
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <PopoverRoot v-model:open="open">
    <!-- A hint through data-hint, not Hint: a tooltip's popper around the trigger would take the anchor from the popover. -->
    <PopoverTrigger as-child
      ><button ref="trigger" type="button" class="btn ghost composer-queue" :aria-label="label" :data-hint="label">
        <Icon name="queue" class="queue-glyph" />
        <span class="queue-badge">{{ count }}</span>
      </button></PopoverTrigger
    >
    <PopoverPortal>
      <PopoverContent
        class="queue-bubble popup-palette"
        :aria-label="label"
        side="top"
        align="start"
        :side-offset="10"
        :collision-padding="16"
        :aria-busy="busy"
        @open-auto-focus.prevent
        @close-auto-focus="closedFocus"
      >
        <BubbleSurface />
        <header class="queue-heading">
          <span
            >{{ tr('待发送', 'Queued') }} <small>{{ count }}</small></span
          ><span v-if="awaitingAnswer" class="queue-note">{{ tr('正在等待回答', 'Waiting for your answer') }}</span>
          <button
            v-if="canContinue"
            type="button"
            class="btn sm queue-continue"
            :disabled="chat.retryingRun.value || busy || !!moving"
            @click="continueQueue"
          >
            {{ tr('继续队列', 'Continue queue') }}
          </button>
        </header>
        <div
          ref="list"
          class="queue-scroll"
          @pointermove="slide"
          @pointerup="release"
          @pointercancel="release"
          @touchmove="holdStill"
        >
          <section
            v-for="group in groups"
            :key="group.mode"
            class="queue-mode"
            :data-mode="group.mode"
            :aria-label="group.title"
          >
            <h4 class="queue-mode-title">{{ group.title }}</h4>
            <ReorderGroup v-model:values="order[group.mode]" as="div" axis="y" class="queue-list" role="list">
              <AnimatePresence :initial="false">
                <ReorderItem
                  v-for="(item, index) in group.ordered"
                  :key="queueKey(item)"
                  :value="item.id"
                  as="div"
                  class="queue-item"
                  :class="{ dragging: moving === item.id }"
                  role="listitem"
                  tabindex="0"
                  :layout="false as unknown as undefined"
                  :drag-listener="false"
                  :drag-controls="controlsOf(item.id)"
                  :drag-momentum="!reduced"
                  :drag-transition="reduced ? snapReorderDrag : undefined"
                  :initial="item.client_request_id ? false : { opacity: 0 }"
                  :animate="{ opacity: 1 }"
                  :exit="{ opacity: 0 }"
                  :transition="{ duration: reduced ? REDUCED_FADE_MS / 1000 : 0.14, ease: 'easeOut' }"
                  @pointerdown="press($event, item)"
                  @keydown="keyboardMove($event, item)"
                  @drag-start="dragStart(item)"
                  @drag-end="dragEnd(item)"
                >
                  <span class="queue-position">{{ index + 1 }}</span>
                  <span v-if="hasImages(item)" class="queue-images" role="img" :aria-label="i18n.t('chat.hasImages')"
                    ><Icon name="image"
                  /></span>
                  <span class="queue-text" :data-hint="item.text">{{ item.text || i18n.t('chat.queueUntitled') }}</span>
                  <Hint v-if="refillable(item)" :text="i18n.t('chat.queueEdit')"
                    ><button
                      class="btn ghost icon-only"
                      :disabled="busy || !!moving"
                      :aria-label="i18n.t('chat.queueEdit')"
                      @click="edit(item)"
                    >
                      <Icon name="pencil" /></button
                  ></Hint>
                  <Hint :text="i18n.t('chat.queueRemove')"
                    ><button
                      class="btn ghost icon-only"
                      :disabled="busy || !!moving"
                      :aria-label="i18n.t('chat.queueRemove')"
                      @click="remove(item)"
                    >
                      <Icon name="x" /></button
                  ></Hint>
                </ReorderItem>
              </AnimatePresence>
              <div
                v-for="(item, index) in group.pending"
                :key="item.id"
                class="queue-item queue-pending"
                role="listitem"
              >
                <span class="queue-position">{{ group.ordered.length + index + 1 }}</span>
                <span v-if="hasImages(item)" class="queue-images" role="img" :aria-label="i18n.t('chat.hasImages')"
                  ><Icon name="image"
                /></span>
                <span class="queue-text" :data-hint="item.text">{{ item.text || i18n.t('chat.queueUntitled') }}</span>
                <span class="btn ghost icon-only" aria-hidden="true"><Icon name="pencil" /></span>
                <span class="btn ghost icon-only" aria-hidden="true"><Icon name="x" /></span>
              </div>
            </ReorderGroup>
          </section>
        </div>
        <PopoverArrow as-child :width="30" :height="9"
          ><span data-bubble-anchor class="queue-tail-anchor" aria-hidden="true"
        /></PopoverArrow>
      </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>
  <MenuBackdrop :open="open" @close="open = false" />
</template>

<style>
.queue-mode + .queue-mode {
  border-top: 1px solid var(--line);
  margin-block-start: 4px;
  padding-block-start: 4px;
}
.queue-mode-title {
  margin: 5px 8px;
  color: var(--fg-muted);
  font-size: 11px;
  font-weight: 600;
}
.queue-item.queue-pending {
  cursor: default;
  animation: fade-in 140ms ease-out;
}
.queue-pending .btn {
  visibility: hidden;
}
/* A message bubble with a count on its corner: what is waiting, and how much. */
.composer-queue {
  position: relative;
  width: 36px;
  height: 32px;
  min-height: 32px;
  padding: 0;
  flex: none;
  color: var(--fg-subtle);
}
.composer-queue .queue-glyph {
  display: block;
  width: 20px;
  height: 20px;
}
.composer-queue .queue-badge {
  position: absolute;
  top: 3px;
  right: 4px;
  min-width: 13px;
  height: 13px;
  padding: 0 3px;
  border-radius: 7px;
  background: var(--accent);
  color: var(--accent-fg);
  box-shadow: 0 0 0 1.5px var(--bg-raised);
  font: 600 8.5px/13px var(--font);
  font-variant-numeric: tabular-nums;
  text-align: center;
}
.composer-queue[data-state='open'] {
  color: var(--fg);
  background: var(--bg-hover);
}
.queue-bubble {
  --bubble-surface: var(--bg-overlay);
  z-index: 75;
  width: min(420px, calc(100vw - 32px));
  max-height: min(380px, var(--reka-popover-content-available-height));
  display: flex;
  flex-direction: column;
  border: 1px solid transparent;
  border-radius: 14px;
  background: transparent;
  color: var(--fg);
  isolation: isolate;
  transform-origin: var(--reka-popover-content-transform-origin);
}
.queue-bubble[data-state='open'] {
  animation: queue-bubble-in 210ms var(--ease-out);
}
.queue-bubble[data-state='closed'] {
  pointer-events: none;
  animation: queue-bubble-out 150ms ease-in forwards;
}
@keyframes queue-bubble-in {
  from {
    opacity: 0;
    transform: translateY(7px) scale(0.97);
  }
  to {
    opacity: 1;
    transform: translateY(0) scale(1);
  }
}
@keyframes queue-bubble-out {
  to {
    opacity: 0;
    transform: translateY(5px) scale(0.98);
  }
}
@media (prefers-reduced-motion: reduce) {
  .queue-bubble[data-state='open'] {
    animation: fade-in var(--dur-reduced) var(--ease-out);
  }
  .queue-bubble[data-state='closed'] {
    animation: popup-fade-out var(--dur-reduced) ease-in forwards;
  }
}
.queue-tail-anchor {
  display: block;
  width: 30px;
  height: 9px;
  opacity: 0;
  pointer-events: none;
}
</style>
