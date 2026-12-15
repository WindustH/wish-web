import { computed, nextTick, onBeforeUnmount, ref, useTemplateRef, watch, type Ref } from 'vue';
import { animateTabFrame, prefersReducedMotion } from './sidebarTabAnimations.ts';
import './tabSwitcher.css';
import { filterTabs, type TabSearchItem } from './sidebarTabs.ts';

type Origin = 'tab' | 'add-row' | 'reset';

export function useTabSwitcher(
  mobile: () => boolean,
  activeId: Readonly<Ref<string>>,
  items: Readonly<Ref<TabSearchItem[]>>,
  activate: (id: string) => void,
) {
  const switcherOpen = ref(false);
  const morphing = ref<'to-switcher' | 'from-switcher' | null>(null);
  const frameRef = useTemplateRef<HTMLElement>('frameRef');
  const switcherRef = useTemplateRef<HTMLElement>('switcherRef');
  const switcherListRef = ref<HTMLElement>();
  const tabQuery = ref('');
  const filtering = computed(() => !!tabQuery.value.trim());
  const mobileTabs = computed(() => filterTabs(items.value, tabQuery.value));
  watch(switcherOpen, (shown) => {
    if (!shown) tabQuery.value = '';
  });
  watch(tabQuery, () => {
    switcherListRef.value?.scrollTo(0, 0);
  });
  function submitSearch(event: KeyboardEvent) {
    if (!filtering.value || event.isComposing || event.keyCode === 229) return;
    const first = mobileTabs.value[0];
    if (first) void closeSwitcherTo(first.id);
  }
  // Keep the old highlight while the tapped row expands, even for an inactive tab.
  const previous = ref('');
  const creating = ref(false);
  const switcherActive = computed(() => (morphing.value === 'from-switcher' ? previous.value : activeId.value));
  let seq = 0;
  let animations: Animation[] = [];
  function resetMorph() {
    seq++;
    for (const a of animations) a.cancel();
    animations = [];
    morphing.value = null;
    creating.value = false;
  }
  onBeforeUnmount(resetMorph);

  async function transition(opening: boolean, id?: string, origin: Origin = 'tab') {
    if (morphing.value && animations.length && origin === 'tab' && (!id || id === activeId.value)) {
      const next = opening ? 'to-switcher' : 'from-switcher';
      if (morphing.value !== next) {
        morphing.value = next;
        for (const a of animations) a.reverse();
      }
      return;
    }
    resetMorph();
    const version = seq;
    if (origin === 'add-row') tabQuery.value = '';
    previous.value = origin === 'add-row' && id ? id : activeId.value;
    if (id && id !== activeId.value) activate(id);
    if (!mobile() || prefersReducedMotion() || !frameRef.value || (!opening && !switcherOpen.value)) {
      switcherOpen.value = opening;
      if (!opening) return;
    } else {
      // Replace the dashed action with the real new row in the same render.
      // Keep that slot occupied through the entire expansion, including reversals.
      creating.value = origin === 'add-row';
      switcherOpen.value = true;
      morphing.value = opening ? 'to-switcher' : 'from-switcher';
    }
    await nextTick();
    if (version !== seq) return;
    const list = switcherListRef.value;
    const card =
      origin === 'reset'
        ? undefined
        : Array.from(list?.querySelectorAll<HTMLElement>('[data-tab-id]') ?? []).find(
            (el) => el.dataset.tabId === activeId.value,
          );
    // Only scroll the switcher, never the surrounding sheet or preview dialog.
    if (opening && list && card) {
      const top = card.offsetTop,
        bottom = top + card.offsetHeight;
      if (top < list.scrollTop) list.scrollTop = top;
      else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight;
    }
    if (!morphing.value) return;
    if (frameRef.value && switcherRef.value) {
      animations = animateTabFrame(frameRef.value, switcherRef.value, card, opening);
      await Promise.allSettled(animations.map((a) => a.finished));
    }
    if (version !== seq) return;
    switcherOpen.value = morphing.value === 'to-switcher';
    resetMorph();
  }
  function toggleSwitcher() {
    if (mobile()) void transition(!switcherOpen.value || morphing.value === 'from-switcher');
  }
  function closeSwitcherTo(id?: string, origin: Origin = 'tab') {
    return transition(false, id, origin);
  }
  return {
    switcherListRef,
    tabQuery,
    filtering,
    mobileTabs,
    submitSearch,
    switcherOpen,
    switcherActive,
    creating,
    morphing,
    resetMorph,
    toggleSwitcher,
    closeSwitcherTo,
  };
}
