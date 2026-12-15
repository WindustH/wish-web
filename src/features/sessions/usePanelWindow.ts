import { computed, ref } from 'vue';
import { observeElementOffset, useVirtualizer } from '@tanstack/vue-virtual';
import { measureChatElement, observeChatRect } from '../../domain/chat/virtualMeasurements.ts';

// The delayed scroll-end read can run after v-show hides the panel. The DOM
// reports zero then, but restores its real offset without a scroll event.
const observePanelOffset: typeof observeElementOffset<HTMLElement> = (instance, notify) =>
  observeElementOffset(instance, (offset, scrolling) => {
    if (offset === 0 && !instance.scrollElement?.clientHeight) notify(instance.scrollOffset ?? 0, false);
    else notify(offset, scrolling);
  });

// Render a measured slice with flow spacers, so lists keep native scrolling,
// action buttons and list semantics even when row heights change on resize.
export function usePanelWindow(count: () => number, key: (index: number) => string | number) {
  const scroll = ref<HTMLElement>();
  const virtual = useVirtualizer(
    computed(() => ({
      count: count(),
      getScrollElement: () => scroll.value ?? null,
      getItemKey: key,
      estimateSize: () => 70,
      overscan: 4,
      measureElement: measureChatElement,
      observeElementRect: observeChatRect,
      observeElementOffset: observePanelOffset,
      useAnimationFrameWithResizeObserver: true,
    })),
  );
  const windowRows = computed(() => virtual.value.getVirtualItems());
  const space = computed(() => ({
    paddingTop: `${windowRows.value[0]?.start ?? 0}px`,
    paddingBottom: `${Math.max(0, virtual.value.getTotalSize() - (windowRows.value.at(-1)?.end ?? 0))}px`,
  }));
  function measure(element: unknown) {
    if (element) virtual.value.measureElement(element as HTMLElement);
  }
  function reset() {
    if (scroll.value) scroll.value.scrollTop = 0;
    virtual.value.measure();
  }
  function setScroll(el: unknown) {
    scroll.value = el instanceof HTMLElement ? el : undefined;
  }
  return { scroll, setScroll, windowRows, space, measure, reset };
}
