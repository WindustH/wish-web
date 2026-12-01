import { computed, ref, useTemplateRef, watch, type Ref } from 'vue';

const PAGE_SIZE = 60;

export function useQuickSwitchList<T>(query: Ref<string>, matches: Readonly<Ref<T[]>>, choose: (item: T) => void) {
  const results = useTemplateRef<HTMLElement>('results');
  const active = ref(0);
  const limit = ref(PAGE_SIZE);
  const visible = computed(() => matches.value.slice(0, limit.value));

  function reset() {
    active.value = 0;
    limit.value = PAGE_SIZE;
    results.value?.scrollTo(0, 0);
  }
  function showMore() {
    limit.value += PAGE_SIZE;
  }
  watch(query, reset);
  watch(
    () => visible.value.length,
    (count) => {
      active.value = Math.min(active.value, Math.max(0, count - 1));
    },
  );
  watch(
    active,
    () => {
      results.value?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
    },
    { flush: 'post' },
  );

  function keyboard(event: KeyboardEvent) {
    if (event.isComposing || event.keyCode === 229) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const next = active.value + (event.key === 'ArrowDown' ? 1 : -1);
      active.value = Math.max(0, Math.min(matches.value.length - 1, next));
      if (active.value >= limit.value) showMore();
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const item = visible.value[active.value];
      if (item !== undefined) choose(item);
    }
  }
  return { active, visible, reset, showMore, keyboard };
}
