<script setup lang="ts">
import { isIosDevice } from '../../platform/native.ts';
import { scrimSurface } from '../androidScrim.ts';
import { inject, provide, computed, nextTick, onMounted, onBeforeUnmount, ref, watch } from 'vue';
import { usePageActivity } from '../composables/usePageActivity.ts';
// Responsive confirm/content modal on Reka primitives (title/description
// wired for a11y). While `dismissable` is false no path closes it — Esc,
// overlay, close button are all suppressed; the owner resolves the busy work.
import { DialogRoot, DialogPortal, DialogOverlay, DialogContent, DialogTitle, DialogDescription } from 'reka-ui';

import { settingsPagesKey } from '../composables/settingsPages.ts';
import Icon from './Icon.vue';
import DraftActions from './DraftActions.vue';
import BubbleSurface from './BubbleSurface.vue';
import { i18n } from '../../core/i18n/index.ts';
import { closeForNavigationKey, useDialogNesting } from '../composables/useDialogNesting.ts';
import { useDialogLayer } from '../composables/useDialogLayer.ts';
import { sidebarImage, IMAGE_VIEWER_LAYER } from '../imageSidebar.ts';
import { useDialogLifecycle } from '../composables/useDialogLifecycle.ts';
import { useDialogFocus } from '../composables/useDialogFocus.ts';
import { useSheetDrag } from '../composables/useSheetDrag.ts';
import { useBackLayer } from '../composables/useBackLayer.ts';
import { touchButton } from '../touchButton.ts';
import {
  consumeSkipGestureExit,
  gestureReveal,
  lastGestureCommit,
  type GestureRevealTarget,
} from '../gestureReveal.ts';
// An editor opened inside a real dialog stays above that dialog.
provide(settingsPagesKey, null);
const focus = useDialogFocus();
const backTouch = touchButton();
const pageActive = usePageActivity();

// Short prompts and decisions stay centered. Content panels opt into a sheet
// at their mobile breakpoint; pages and anchored popovers keep their own layout.
const props = withDefaults(
  defineProps<{
    open: boolean;
    title: string;
    beforeClose?: () => boolean | Promise<boolean>;
    layer?: number;
    wide?: boolean;
    page?: boolean;
    sheet?: boolean;
    back?: () => void;
    contentClass?: string;
    bodyScroll?: 'auto' | 'content';
    dismissable?: boolean;
    compact?: boolean;
    backLayer?: boolean;
    restoreFocus?: boolean;
    gestureTarget?: GestureRevealTarget;
    anchor?: () => HTMLElement | null;
    ignoreOutside?: (target: Element) => boolean;
  }>(),
  { dismissable: true, backLayer: true, restoreFocus: true },
);
const emit = defineEmits<{ close: [] }>();
const { mounted, contentOpen, requestClose, finishClose } = useDialogLifecycle({
  open: () => props.open,
  active: () => pageActive.value,
  dismissable: () => props.dismissable,
  beforeClose: () => props.beforeClose?.(),
  // A retracted gesture already performed the exit. A normal dismissal still fades in reduce mode.
  skipExit: () => props.gestureTarget !== undefined && consumeSkipGestureExit(props.gestureTarget),
  closed: () => emit('close'),
});
const closeParent = inject(closeForNavigationKey, undefined);
provide(closeForNavigationKey, () => {
  void requestClose();
  closeParent?.();
});
const hasChildDialog = useDialogNesting(() => mounted.value);
const layer = useDialogLayer(() => props.layer ?? 60);
// Presentation does not determine navigation ownership: local pickers/editors can also
// fill the screen. Routed panels opt out explicitly with backLayer=false.
const reveal = computed(() =>
  props.gestureTarget && gestureReveal.value?.target === props.gestureTarget ? gestureReveal.value : null,
);
// The gesture owns the entrance for this entire showing, including after its spring settles.
const openedByGesture = ref(false);
watch(
  [mounted, reveal],
  ([isMounted, state]) => {
    if (!isMounted) openedByGesture.value = false;
    else if (state) openedByGesture.value = true;
  },
  { immediate: true, flush: 'sync' },
);
// A committed iOS swipe has already consumed this dialog's history item.
// Don't re-register it just to play its CSS exit.
const ownsBack = isIosDevice() ? contentOpen : mounted;
useBackLayer(
  () => props.backLayer && ownsBack.value && !reveal.value,
  () => {
    if (props.dismissable) return props.page && props.back ? props.back() : requestClose();
  },
  () => layer.value,
);
// Anchored presentation is explicitly selected by the caller.
const bubble = computed(() => !props.page && !!props.anchor);
const bottomSheet = computed(() => !props.page && !bubble.value && props.sheet);
// Short decisions have a text-only heading. Content windows keep the same
// rhythm, with a small action row that remains reachable while scrolling.
const compactCard = computed(() => props.compact && !props.page);
// Counts the card's showings: it is put on the page a moment after `open`, and again when its page
// comes back, and what holds it - the sheet's drag - looks for it then.
const shown = ref(0);
const revealOverlayStyle = computed(() =>
  reveal.value ? { opacity: String(Math.min(1, Math.max(0, reveal.value.progress))) } : {},
);
const revealCardStyle = computed(() => {
  const state = reveal.value;
  if (!state) return {};
  const p = Math.max(0, state.progress);
  const sign = state.direction === 'down' ? -1 : 1;
  const offset = sign * (1 - p) * 64;
  const scale = 0.93 + Math.min(1.02, p) * 0.07;
  const opacity = Math.min(1, p * 1.4);
  return {
    translate: `0 ${offset.toFixed(2)}px`,
    scale: scale.toFixed(4),
    opacity: opacity.toFixed(3),
  };
});
watch(lastGestureCommit, async (commit) => {
  if (!commit || commit.target !== props.gestureTarget || !props.open || !pageActive.value) return;
  await nextTick();
  const el = document.querySelector<HTMLElement>(`[data-modal="${mark}"] [data-initial-focus]`);
  el?.focus({ preventScroll: true });
});
function opened(event: Event) {
  shown.value++;
  if (bubble.value || reveal.value) event.preventDefault();
  else focus.opened(event);
}
// A drag that selects text inside a field must stay owned by that field.
// Without pointer capture the browser hands the selection to the document the
// moment the pointer crosses the window edge, and with nothing selectable
// under it (the overlay) the whole selection silently collapses — the user's
// drag-select just vanishes. Capturing keeps the drag (and the selection)
// inside the field, clamped at its bounds; dropping text between fields uses
// the drag-and-drop channel, which pointer capture does not touch.
function ownFieldDrag(event: Event) {
  const target = event.target as HTMLElement | null;
  if (
    (event as PointerEvent).pointerType === 'mouse' &&
    target?.matches?.(
      'textarea, input:not([type]), input[type=text], input[type=search], input[type=password], input[type=email], input[type=url], input[type=tel]',
    ) &&
    target.isConnected
  ) {
    try {
      target.setPointerCapture((event as PointerEvent).pointerId);
    } catch {
      /* already gone */
    }
  }
}
// A picture opened from this window belongs to it: pressing outside or Escape closes the picture,
// not the window it was opened from. The viewer is a sibling of the window on the body, so without
// this the window reads every click on it as a click outside.
function looking() {
  return !!sidebarImage.value && layer.value < IMAGE_VIEWER_LAYER;
}
function outside(event: Event) {
  const target = (event as CustomEvent).detail?.originalEvent?.target as Node | undefined;
  if (
    hasChildDialog.value ||
    looking() ||
    (target instanceof Element && target.closest('.toast-region')) ||
    !props.dismissable ||
    (target instanceof Element && props.ignoreOutside?.(target))
  )
    event.preventDefault();
}
watch([pageActive, bubble], async ([active]) => {
  if (active) {
    await nextTick();
    positionBubble();
  }
});
const anchorStyle = ref<Record<string, string>>({});
// A sheet is pulled down to put it away, as a phone's own are. The card is found by a mark of its
// own: the content component's root is not the card.
const mark = `m${Math.random().toString(36).slice(2, 9)}`;
useSheetDrag(
  () =>
    bottomSheet.value && props.open && pageActive.value && shown.value
      ? document.querySelector<HTMLElement>(`[data-modal="${mark}"]`)
      : null,
  () => bottomSheet.value && props.dismissable !== false,
  () => void requestClose(),
);
function positionBubble() {
  if (!bubble.value) return;
  const button = props.anchor?.();
  if (!button) return;
  const rect = button.getBoundingClientRect();
  const top = rect.bottom + 10;
  anchorStyle.value = {
    right: `${Math.max(16, innerWidth - rect.right - 8)}px`,
    top: `${top}px`,
    maxHeight: `calc(100dvh - ${top + 16}px)`,
  };
}
const trackBubblePosition = () => {
  positionBubble();
  window.addEventListener('resize', positionBubble);
  window.addEventListener('scroll', positionBubble, true);
};
const untrackBubblePosition = () => {
  window.removeEventListener('resize', positionBubble);
  window.removeEventListener('scroll', positionBubble, true);
};
// Only bubble-mode modals follow the window. Detail modals mount inside
// every virtualized row; unconditional per-row window scroll/resize
// listeners (capture phase) turned each scroll into a rows-sized fan-out.
watch(bubble, (value) => {
  value ? trackBubblePosition() : untrackBubblePosition();
});
onMounted(() => {
  positionBubble();
  if (bubble.value) trackBubblePosition();
});
onBeforeUnmount(untrackBubblePosition);
function onCloseAnimationEnd(event: AnimationEvent) {
  if (
    event.target === event.currentTarget &&
    ['popup-fade-out', 'page-out', 'sheet-out', 'anchored-modal-out', 'session-panel-out'].includes(event.animationName)
  )
    finishClose();
}
defineExpose({ close: requestClose });
</script>

<template>
  <DialogRoot
    :modal="!bubble"
    :open="contentOpen"
    @update:open="
      (v: boolean) => {
        if (!v) requestClose();
      }
    "
  >
    <!-- Once our close finishes, unmount the owned layer even if a browser stalls its CSS exit. -->
    <DialogPortal v-if="mounted">
      <DialogOverlay
        :as="scrimSurface"
        :data-surface="page ? 'page' : bottomSheet ? 'sheet' : undefined"
        v-if="!bubble"
        class="modal-overlay"
        :class="{ 'gesture-driven': !!reveal, 'gesture-opened': openedByGesture }"
        :style="{ zIndex: layer, ...revealOverlayStyle }"
      />
      <!-- The scrim isolates pointer input; keep the modal focus trap without locking cached pages. -->
      <DialogContent
        :disable-outside-pointer-events="false"
        data-keyboard-boundary
        :data-modal="mark"
        @pointerdown.capture="ownFieldDrag"
        @animationend="onCloseAnimationEnd"
        @open-auto-focus="opened"
        @close-auto-focus="(e: Event) => (restoreFocus ? focus.closed(e) : e.preventDefault())"
        class="modal-card window-surface"
        :class="[
          {
            wide,
            'modal-page': page,
            'modal-sheet': bottomSheet,
            'anchored-modal': bubble,
            'popup-palette': bubble,
            compact: compactCard,
            'content-window': !compactCard && !page && !bubble,
            'has-footer': !!$slots.footer,
            'gesture-driven': !!reveal,
            'gesture-opened': openedByGesture,
            'gesture-inactive': Boolean(reveal && (reveal.dragging || reveal.settling === 'cancel')),
          },
          contentClass,
        ]"
        :style="{ ...(bubble ? anchorStyle : {}), ...revealCardStyle, zIndex: layer + 1 }"
        :aria-describedby="undefined"
        @escape-key-down="
          (e: KeyboardEvent) => {
            if (looking()) e.preventDefault();
            else if (dismissable === false) e.preventDefault();
            else if (page && back) {
              e.preventDefault();
              back();
            }
          }
        "
        @interact-outside="outside"
        @pointer-down-outside="outside"
      >
        <BubbleSurface v-if="bubble" class="anchored-modal-surface" side="top" :tail-x="24" align-end />
        <DialogTitle v-if="bubble" class="visually-hidden">{{ title }}</DialogTitle>
        <div v-else-if="!compactCard" class="modal-head" :class="{ 'dialog-topline': !page }">
          <button
            v-if="page || back"
            type="button"
            class="btn ghost icon-only"
            :disabled="dismissable === false"
            :aria-label="i18n.t('chatbar.back')"
            @click="backTouch.acceptsClick($event) && (back ? back() : requestClose())"
            @touchstart.passive="backTouch.start"
            @touchmove.passive="backTouch.move"
            @touchend="backTouch.end"
            @touchcancel="backTouch.cancel"
          >
            <Icon name="arrow-left" />
          </button>
          <DialogTitle class="modal-title" :title="title">{{ title }}</DialogTitle>
          <div class="modal-head-actions" :class="{ 'dialog-toolbar': !page }">
            <slot name="actions" />
            <button
              v-if="!page"
              type="button"
              class="btn ghost icon-only"
              :disabled="dismissable === false"
              :aria-label="i18n.t('common.close')"
              :data-hint="i18n.t('common.close')"
              @click="requestClose"
            >
              <Icon name="x" />
            </button>
          </div>
        </div>
        <div class="modal-body" :class="{ 'content-scroll': bodyScroll === 'content' }">
          <template v-if="compactCard">
            <DialogTitle :class="$slots['compact-heading'] ? 'visually-hidden' : 'modal-flow-title'">{{
              title
            }}</DialogTitle>
            <slot name="compact-heading" />
          </template>
          <slot />
        </div>
        <div v-if="$slots.footer" :class="compactCard ? 'modal-actions' : 'modal-foot'">
          <DialogDescription v-if="$slots.description" as="div" class="visually-hidden"
            ><slot name="description"
          /></DialogDescription>
          <slot name="footer" />
        </div>
        <DraftActions v-else-if="page" />
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>
