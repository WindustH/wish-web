<script lang="ts">
// Every open menu's closer, so a gesture that takes over from a press - a drag - can close the menu
// that press opened.
const closers = new Set<() => void>();
export function closeMenus() {
  for (const close of closers) close();
}
</script>

<script setup lang="ts">
// Every menu in the app. It opens from a button (the `trigger` slot, or an icon button around the
// default slot), or - with `context` - by a right click, a long press or the context-menu key on
// what the default slot renders. Either way it is the same menu: the same items, the same look,
// and the same ways to close. A clear backdrop (MenuBackdrop) takes any touch, click or wheel
// outside it, so that press closes the menu and does nothing else. A context menu is anchored at
// the point that was pressed within the element pressed, so it moves with that element when the
// page scrolls, and closes once that point is out of sight - its list scrolled or laid out anew
// under it, or the element gone as the list re-renders - rather than float off and leave the
// backdrop over a page that shows no menu; so does any menu of a page that is left. With `within`,
// only a press on
// the part it selects opens the menu; a press anywhere else in the element opens none, not even the
// browser's. With `selectsText`, a finger held on the text itself selects it (see TouchSelection),
// and only one held on the blank around it opens the menu. With `selectionItems`, a right click or a
// long press on text already selected opens those items instead, for what was selected.
import { keepComposerFocus } from '../composerFocus.ts';
import { observeLayout } from '../observeLayout.ts';
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue';
import {
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuPortal,
  DropdownMenuRoot,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  DropdownMenuSub,
  DropdownMenuSubTrigger,
  DropdownMenuSubContent,
  Primitive,
} from 'reka-ui';
import Icon from './Icon.vue';
import MenuItems from './MenuItems.vue';
import { MOBILE_QUERY } from '../composables/useMedia.ts';
import MenuBackdrop from './MenuBackdrop.vue';
import { usePageActivity } from '../composables/usePageActivity.ts';
import { covers, glyphAt, selectionCovers, SELECTABLE_TEXT } from '../textAtPoint.ts';
import { noteSwallowedClick } from '../interactionSignals.ts';
import type { SelectionActionRequest } from '../selectionActions.ts';

// `checked` marks the current choice of a menu that picks one of several.
import type { MenuItem } from '../menuTypes.ts';

const props = withDefaults(
  defineProps<{
    items: MenuItem[];
    label?: string;
    heading?: string;
    context?: boolean;
    disabled?: boolean;
    side?: 'top' | 'bottom' | 'left' | 'right';
    align?: 'start' | 'center' | 'end';
    contentClass?: string;
    portalTarget?: HTMLElement;
    within?: string;
    keepComposer?: boolean;
    selectsText?: boolean;
    selectionItems?: MenuItem[];
    selectionText?: (range: Range, root: Element, fallback: string) => string;
  }>(),
  { side: 'bottom', align: 'end' },
);
// How long a finger rests on the element before its context menu opens.
const LONG_PRESS_MS = 500;
// `selection` is the selected text a menu of `selectionItems` was opened for.
const emit = defineEmits<{ select: [key: string, selection?: string]; openChange: [open: boolean] }>();
const pageActive = usePageActivity();
const open = ref(false);
function setOpen(value: boolean) {
  open.value = value;
  emit('openChange', value);
}
const close = () => {
  cancelPress();
  cancelSelection();
  setOpen(false);
};
// No Back stop of its own. A menu is almost always dismissed *by* choosing something in it, and
// that choice is a navigation: the local entry the menu had pushed would be left behind - one
// Back press that closes nothing on the way out of the page it chose. Tapping outside, Esc and
// choosing an item all close it; a Back that leaves the page takes the menu with it.
closers.add(close);

// Where a context menu hangs: a point inside the element that was pressed. The object exists from
// the start and reads the point when asked: reka-ui forwards `reference` through its menu layers
// only if it is set on the first render, so it cannot arrive later.
const anchor = shallowRef<{ element: HTMLElement; x: number; y: number }>();
const reference = {
  get contextElement() {
    return anchor.value?.element;
  },
  getBoundingClientRect() {
    const at = anchor.value;
    if (!at) return new DOMRect();
    const box = at.element.getBoundingClientRect();
    return DOMRect.fromRect({ x: box.left + at.x, y: box.top + at.y, width: 0, height: 0 });
  },
};
// A long press opens the menu while the finger is still down; lifting it must not also act on
// what was pressed, so a click right after the menu opens goes nowhere.
let openedAt = -Infinity;
// The selected text the open menu acts on, or null for the element's own items.
const selected = ref<string | null>(null);
const shown = computed(() => (selected.value !== null && props.selectionItems ? props.selectionItems : props.items));
// Only the open menu needs a media listener, not every row of a long transcript.
const mobile = ref(false);
watch(open, (visible, _, cleanup) => {
  if (!visible) return;
  const query = matchMedia(MOBILE_QUERY);
  const update = () => {
    mobile.value = query.matches;
  };
  update();
  query.addEventListener('change', update);
  cleanup(() => query.removeEventListener('change', update));
});
const horizontal = computed(
  () =>
    mobile.value &&
    !props.heading &&
    shown.value.length <= 4 &&
    shown.value.every((item) => !item.children && !item.shortcut && !item.role && item.checked === undefined),
);
// Reka handles vertical navigation, activation and dismissal. A phone with
// a hardware keyboard can also follow the strip from left to right.
function navigateStrip(event: KeyboardEvent) {
  if (!horizontal.value || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return;
  const menu = event.currentTarget as HTMLElement;
  const items = Array.from(menu.querySelectorAll<HTMLElement>('.menu-item:not([data-disabled])'));
  const current = items.indexOf(document.activeElement as HTMLElement);
  const next = event.key === 'ArrowRight' ? current + 1 : current < 0 ? items.length - 1 : current - 1;
  event.preventDefault();
  items[next]?.focus();
}
function copySelected(event: ClipboardEvent) {
  // The floating menu owns focus after selection. Keyboard copy must use the
  // owner's original text too, rather than the browser's rendered line breaks.
  if (selected.value === null || !event.clipboardData) return;
  event.clipboardData.setData('text/plain', selected.value);
  event.preventDefault();
}
function dismissBackdrop(event: PointerEvent | MouseEvent | WheelEvent) {
  // The backdrop consumes the press, so native text selection cannot collapse
  // itself. Clear this menu's selection on an outside press, but retain it when
  // scrolling dismisses the menu so the reader can continue selecting text.
  const element = anchor.value?.element;
  if (event.type !== 'wheel' && selected.value !== null && element) {
    const selection = element.ownerDocument.getSelection();
    if (selection?.rangeCount && selection.getRangeAt(0).intersectsNode(element)) selection.removeAllRanges();
  }
  close();
}
function openAt(element: HTMLElement, x: number, y: number, selection: string | null) {
  if (props.disabled && selection === null) return;
  const box = element.getBoundingClientRect();
  anchor.value = { element, x: x - box.left, y: y - box.top };
  selected.value = selection;
  openedAt = performance.now();
  setOpen(true);
}
// The element a press opens the menu on and the menu hangs from, or null for a press outside it.
function pressed(event: Event): HTMLElement | null {
  const element = event.currentTarget as HTMLElement;
  if (!props.within) return element;
  const part = (event.target as Element | null)?.closest?.<HTMLElement>(props.within);
  return part && element.contains(part) ? part : null;
}
function onContextMenu(event: MouseEvent) {
  const closestMenu = (event.target as Element | null)?.closest('[data-context-menu]');
  if (closestMenu && closestMenu !== event.currentTarget) return;
  const held = performance.now() - pressedAt < HELD_MS;
  // A finger held on text selects it rather than open the menu.
  if (held && touchPress && !blankPress) return;
  event.preventDefault();
  const element = event.currentTarget as HTMLElement;
  // From the keyboard there is no pointer; the menu opens near the corner of what is seen of it.
  if (!event.clientX && !event.clientY) {
    const part = props.within ? (element.querySelector<HTMLElement>(props.within) ?? element) : element;
    const seen = sightOf(part, clipsOf(part));
    if (seen)
      openAt(
        part,
        seen.left + Math.min(24, seen.width / 2),
        seen.top + Math.min(24, seen.height / 2),
        selectionAt(element),
      );
    return;
  }
  // The selection as the press found it: a right click may select the word under it first.
  const selection = held ? pressSelection : selectionAt(element, event.clientX, event.clientY);
  const part = pressed(event);
  if (part) openAt(part, event.clientX, event.clientY, selection);
}
let press: { x: number; y: number; timer: ReturnType<typeof setTimeout> } | undefined;
function cancelPress() {
  if (press) clearTimeout(press.timer);
  press = undefined;
  window.removeEventListener('pointerup', cancelPress, true);
  window.removeEventListener('pointercancel', cancelPress, true);
}
// The last press, for the events the platform sends while it is held: the selection it landed on,
// and for a touch whether it held the blank rather than text. A touch on unselected text under
// `selectsText` is left to text selection.
const HELD_MS = 1500;
let pressedAt = -HELD_MS;
let touchPress = false;
let blankPress = true;
let pressSelection: string | null = null;
let selectionFrame = 0;
let selectionRelease: ((event: PointerEvent) => void) | undefined;
function cancelSelection() {
  cancelAnimationFrame(selectionFrame);
  if (selectionRelease) window.removeEventListener('pointerup', selectionRelease, true);
  window.removeEventListener('pointercancel', cancelSelection, true);
  selectionRelease = undefined;
}
function followMouseSelection(event: PointerEvent) {
  cancelSelection();
  if (event.pointerType !== 'mouse' || event.button !== 0 || !props.selectsText || !props.selectionItems?.length)
    return;
  if ((event.target as Element)?.closest('input, textarea, [contenteditable="true"]')) return;
  const root = event.currentTarget as HTMLElement;
  const part = pressed(event);
  if (!part) return;
  const previous = selectionAt(root) ?? '';
  const startX = event.clientX,
    startY = event.clientY;
  selectionRelease = (released) => {
    if (released.pointerId !== event.pointerId) return;
    cancelSelection();
    // Wait until the native selection and the release's click have settled.
    selectionFrame = requestAnimationFrame(() => {
      const text = selectionAt(root);
      if (!pageActive.value || !root.isConnected || !text?.trim()) return;
      if (text === previous && Math.hypot(released.clientX - startX, released.clientY - startY) < 3) return;
      // A drag can end several messages away. Anchor near the release, not
      // back on the first bubble, and use the same clipping/scroll policy.
      const target = released.target instanceof Element ? released.target : null;
      const group = root.closest('[data-selection-group]');
      const end =
        group && !root.contains(target) && target?.closest('[data-selection-group]') === group
          ? target.closest<HTMLElement>('[data-selection-host]')
          : null;
      const anchor = end ?? part;
      const seen = sightOf(anchor, clipsOf(anchor));
      if (!seen) return;
      openAt(
        anchor,
        Math.max(seen.left, Math.min(released.clientX, seen.right - 1)),
        Math.max(seen.top, Math.min(released.clientY, seen.bottom - 1)),
        text,
      );
    });
  };
  window.addEventListener('pointerup', selectionRelease, true);
  window.addEventListener('pointercancel', cancelSelection, true);
}
function onPointerDown(event: PointerEvent) {
  const closestMenu = (event.target as Element | null)?.closest('[data-context-menu]');
  if (closestMenu && closestMenu !== event.currentTarget) return;
  // A new press after dismissal is a new gesture, even within the long-press click guard.
  // In particular, selecting Reply must not swallow the next click on referenced text.
  if (!open.value) openedAt = -Infinity;
  if (!event.isPrimary) return;
  followMouseSelection(event);
  const element = event.currentTarget as Element;
  const x = event.clientX,
    y = event.clientY;
  pressedAt = performance.now();
  pressSelection = selectionAt(element, x, y);
  touchPress = event.pointerType === 'touch';
  if (!touchPress || (props.disabled && pressSelection === null)) return;
  cancelPress();
  // Only words that a held finger selects count as text; elsewhere a hold opens the menu.
  const words = (event.target as Element | null)?.closest?.(SELECTABLE_TEXT);
  blankPress =
    pressSelection !== null || !props.selectsText || !words || !element.contains(words) || !glyphAt(x, y, words);
  const part = pressed(event);
  if (!part || !blankPress) return;
  const selection = pressSelection;
  window.addEventListener('pointerup', cancelPress, true);
  window.addEventListener('pointercancel', cancelPress, true);
  press = {
    x,
    y,
    timer: setTimeout(() => {
      cancelPress();
      openAt(part, x, y, selection);
    }, LONG_PRESS_MS),
  };
}
// A hold that opens the menu keeps the selection as it is; the platform would otherwise select the
// word under the finger.
function onSelectStart(event: Event) {
  if (props.selectsText && touchPress && blankPress && performance.now() - pressedAt < HELD_MS) event.preventDefault();
}
// The text selected within `root` when there is some for `selectionItems` to act on, and the point,
// when given, lies on it.
function selectionAt(root: Element, x?: number, y?: number): string | null {
  const selection = document.getSelection();
  if (!props.selectionItems || !selection || selection.isCollapsed || !selection.rangeCount) return null;
  const range = selection.getRangeAt(0);
  if (!range.intersectsNode(root)) return null;
  if (x !== undefined && y !== undefined && !selectionCovers(range, x, y)) return null;
  const text = selection.toString();
  return text ? (props.selectionText?.(range, root, text) ?? text) : null;
}
function onTouchSelection(event: CustomEvent<SelectionActionRequest>) {
  if (!props.selectsText || !props.selectionItems || props.disabled || !pageActive.value) return;
  const root = event.currentTarget as Element;
  const range = event.detail.range;
  const scope = root.closest('[data-selection-group]') ?? root;
  if (!scope.contains(range.commonAncestorContainer) || range.collapsed) return;
  const text = props.selectionText?.(range, root, range.toString()) ?? range.toString();
  event.detail.actions = {
    // Capturing a selection can enable an owner's reply action on Vue's next render.
    items: () => props.selectionItems ?? [],
    select: (key) => emit('select', key, text),
  };
  event.stopPropagation();
}
function onPointerMove(event: PointerEvent) {
  if (press && Math.hypot(event.clientX - press.x, event.clientY - press.y) > 10) cancelPress();
}
function dropClickAfterPress(event: MouseEvent) {
  if (event.detail === 0 || performance.now() - openedAt > 800) return;
  event.preventDefault();
  event.stopPropagation();
  noteSwallowedClick('menu: lifting the finger that opened it');
}
watch(pageActive, (active) => {
  if (!active) close();
});
// The ancestors that clip an element, and the part of it they and the window leave in sight.
function clipsOf(element: Element): Element[] {
  const clips: Element[] = [];
  for (let node = element.parentElement; node; node = node.parentElement) {
    if (getComputedStyle(node).overflowY !== 'visible') clips.push(node);
  }
  return clips;
}
function sightOf(element: Element, clips: Element[]): DOMRect | null {
  let { left, top, right, bottom } = element.getBoundingClientRect();
  left = Math.max(left, 0);
  top = Math.max(top, 0);
  right = Math.min(right, innerWidth);
  bottom = Math.min(bottom, innerHeight);
  for (const node of clips) {
    const box = node.getBoundingClientRect();
    left = Math.max(left, box.left);
    top = Math.max(top, box.top);
    right = Math.min(right, box.right);
    bottom = Math.min(bottom, box.bottom);
  }
  return right > left && bottom > top ? new DOMRect(left, top, right - left, bottom - top) : null;
}
// Follow virtual-row layout changes and scrolling while the menu is open.
watch([open, anchor], ([isOpen, at], _, cleanup) => {
  if (!isOpen || !props.context || !at) return;
  const clips = clipsOf(at.element);
  cleanup(
    observeLayout(at.element, () => {
      const box = at.element.getBoundingClientRect();
      const seen = at.element.isConnected ? sightOf(at.element, clips) : null;
      if (!seen || !covers(seen, box.left + at.x, box.top + at.y)) close();
    }),
  );
});
onBeforeUnmount(() => {
  cancelPress();
  cancelSelection();
  closers.delete(close);
});
</script>

<template>
  <Primitive
    v-if="context"
    as-child
    data-context-menu
    :data-state="open && selected === null ? 'open' : 'closed'"
    @contextmenu="onContextMenu"
    @pointerdown="onPointerDown"
    @pointermove="onPointerMove"
    @pointerup="cancelPress"
    @pointercancel="cancelPress"
    @selectstart="onSelectStart"
    @wish-selection-actions="onTouchSelection"
    @click.capture="dropClickAfterPress"
  >
    <slot />
  </Primitive>
  <DropdownMenuRoot :open="open" :modal="false" @update:open="setOpen">
    <DropdownMenuTrigger v-if="!context" as-child :disabled="disabled">
      <slot name="trigger"
        ><button type="button" class="btn ghost icon-only" :aria-label="label || 'menu'"><slot /></button
      ></slot>
    </DropdownMenuTrigger>
    <DropdownMenuPortal v-if="pageActive" :to="portalTarget ?? 'body'">
      <DropdownMenuContent
        data-keyboard-boundary
        class="menu-pop popup-palette"
        :class="[contentClass, { 'action-strip': horizontal }]"
        as-child
        @keydown="navigateStrip"
        :reference="context ? reference : undefined"
        :side="context ? 'bottom' : side"
        :align="context ? 'start' : align"
        :side-offset="context ? 2 : 6"
        :collision-padding="8"
        @copy="copySelected"
        @open-auto-focus="keepComposer && keepComposerFocus($event)"
        @mousedown="keepComposer && keepComposerFocus($event)"
        @close-auto-focus="context ? $event.preventDefault() : keepComposer && keepComposerFocus($event)"
      >
        <div :aria-orientation="horizontal ? 'horizontal' : 'vertical'">
          <DropdownMenuLabel v-if="heading" class="menu-heading">{{ heading }}</DropdownMenuLabel>
          <MenuItems v-slot="{ item }" :items="shown" :horizontal="horizontal">
            <DropdownMenuSeparator v-if="item.separator && !horizontal" class="menu-separator" />
            <DropdownMenuSub v-if="item.children">
              <DropdownMenuSubTrigger class="menu-item" :disabled="item.disabled">
                <Icon v-if="item.icon" :name="item.icon" />
                <span class="menu-item-label">{{ item.label }}</span>
                <Icon name="chevron-right" class="menu-chevron" />
              </DropdownMenuSubTrigger>
              <DropdownMenuPortal :to="portalTarget ?? 'body'">
                <DropdownMenuSubContent
                  data-navigation-submenu
                  class="menu-pop popup-palette"
                  :side-offset="4"
                  :collision-padding="8"
                  data-keyboard-boundary
                >
                  <template v-for="child in item.children" :key="child.key">
                    <DropdownMenuSeparator v-if="child.separator" class="menu-separator" />
                    <DropdownMenuItem
                      class="menu-item"
                      :class="{ 'menu-danger': child.danger }"
                      :role="child.role ?? 'menuitem'"
                      :aria-checked="child.role ? child.checked : undefined"
                      :disabled="child.disabled"
                      @select="emit('select', child.key, selected ?? undefined)"
                    >
                      <Icon v-if="child.icon" :name="child.icon" />
                      <span class="menu-item-label">{{ child.label }}</span>
                      <Icon v-if="child.checked" name="check" class="menu-check" />
                    </DropdownMenuItem>
                  </template>
                </DropdownMenuSubContent>
              </DropdownMenuPortal>
            </DropdownMenuSub>
            <DropdownMenuItem
              v-else
              class="menu-item"
              :class="{ 'menu-danger': item.danger }"
              :role="item.role ?? 'menuitem'"
              :aria-checked="item.role ? item.checked : undefined"
              :disabled="item.disabled"
              @select="emit('select', item.key, selected ?? undefined)"
            >
              <Icon v-if="item.icon" :name="item.icon" /><span class="menu-item-label"
                ><slot name="label" :item="item">{{ item.label }}</slot></span
              ><kbd v-if="item.shortcut" class="menu-shortcut">{{ item.shortcut }}</kbd
              ><Icon v-if="item.checked" name="check" class="menu-check" />
            </DropdownMenuItem>
          </MenuItems>
        </div>
      </DropdownMenuContent>
    </DropdownMenuPortal>
  </DropdownMenuRoot>
  <MenuBackdrop :open="open" :portal-target="portalTarget" @close="dismissBackdrop" />
</template>
