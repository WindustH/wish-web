import { computed, nextTick, onBeforeUnmount, ref, useTemplateRef, type Ref } from 'vue';
import { animateTabFrame, prefersReducedMotion } from './sidebarTabAnimations.ts';
import './tabSwitcher.css';

export function useTabSwitcher(mobile: () => boolean, activeId: Readonly<Ref<string>>, activate: (id: string) => void) {
  const switcherOpen = ref(false);
  const morphing = ref<'to-switcher' | 'from-switcher' | null>(null);
  const frameRef = useTemplateRef<HTMLElement>('frameRef');
  const switcherRef = useTemplateRef<HTMLElement>('switcherRef');
  const switcherListRef = ref<HTMLElement>();
  // Keep the old highlight while the tapped row expands, even for an inactive tab.
  const previous = ref('');
  const switcherActive = computed(() => (morphing.value === 'from-switcher' ? previous.value : activeId.value));
  let seq = 0;
  let animations: Animation[] = [];
  function resetMorph() {
    seq++;
    for (const a of animations) a.cancel();
    animations = [];
    morphing.value = null;
  }
  onBeforeUnmount(resetMorph);

  async function transition(opening: boolean, id?: string, fresh = false) {
    if (morphing.value && animations.length && !fresh && (!id || id === activeId.value)) {
      const next = opening ? 'to-switcher' : 'from-switcher';
      if (morphing.value !== next) {
        morphing.value = next;
        for (const a of animations) a.reverse();
      }
      return;
    }
    resetMorph();
    const version = seq;
    previous.value = activeId.value;
    if (id && id !== activeId.value) activate(id);
    if (!mobile() || prefersReducedMotion() || !frameRef.value || (!opening && !switcherOpen.value)) {
      switcherOpen.value = opening;
      if (!opening) return;
    } else {
      switcherOpen.value = true;
      morphing.value = opening ? 'to-switcher' : 'from-switcher';
    }
    await nextTick();
    if (version !== seq) return;
    const list = switcherListRef.value;
    const card = fresh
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
  function closeSwitcherTo(id?: string, fresh = false) {
    return transition(false, id, fresh);
  }
  return {
    switcherListRef,
    switcherOpen,
    switcherActive,
    morphing,
    resetMorph,
    toggleSwitcher,
    closeSwitcherTo,
  };
}
