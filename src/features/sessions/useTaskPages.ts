import { computed, ref, shallowRef, watch } from 'vue';
import { backgroundPage, backgroundSummary, type BackgroundTask } from '../../core/api/tasks.ts';
import { describeError } from '../../core/i18n/errorMessages.ts';
import { usePanelWindow } from './usePanelWindow.ts';

const size = 40;
const pageOf = (index: number) => Math.floor(index / size) * size;
/** Keep only pages around the visible window. Changes invalidate offsets together;
 * an unchanged poll returns counts and a revision, not another set of commands. */
export function useTaskPages(session: () => string, active: () => boolean, refresh: () => number) {
  const filter = ref('all'),
    query = ref(''),
    term = ref('');
  const total = ref(0),
    runningCount = ref(0),
    matched = ref(0),
    matchedRunning = ref(0);
  const pages = shallowRef(new Map<number, BackgroundTask[]>());
  const loaded = ref(false),
    loading = ref(false),
    error = ref('');
  let revision = '';
  const { setScroll, windowRows, space, measure, reset } = usePanelWindow(
    () => matched.value,
    (index) => index,
  );
  const rendered = computed(() =>
    windowRows.value.map(({ index }) => ({ index, task: pages.value.get(pageOf(index))?.[index % size] })),
  );
  const first = computed(() => pageOf(windowRows.value[0]?.index ?? 0));
  const last = computed(() => pageOf(windowRows.value.at(-1)?.index ?? 0));
  watch(query, (text, _, cleanup) => {
    const timer = setTimeout(() => (term.value = text.trim()), 150);
    cleanup(() => clearTimeout(timer));
  });
  watch(session, () => {
    filter.value = 'all';
    query.value = '';
    term.value = '';
    total.value = runningCount.value = 0;
    loaded.value = false;
  });
  watch([session, filter, term], () => {
    revision = '';
    matched.value = matchedRunning.value = 0;
    pages.value = new Map();
    reset();
  });
  watch(
    [active, session, filter, term, refresh],
    ([enabled, id, status, search], _, cleanup) => {
      if (!enabled) return;
      const controller = new AbortController(),
        { signal } = controller;
      let timer: ReturnType<typeof setTimeout> | undefined;
      let pending = false,
        scheduled = false;
      function schedule() {
        if (signal.aborted) return;
        if (pending) {
          scheduled = true;
          return;
        }
        clearTimeout(timer);
        void update(false);
      }
      async function update(probe: boolean) {
        pending = true;
        try {
          let cache = pages.value;
          if (probe && revision) {
            const info = await backgroundSummary(id, signal);
            if (signal.aborted) return;
            if (info.revision !== revision) cache = new Map();
          }
          const start = first.value,
            end = last.value;
          for (let offset = start; offset <= end; offset += size) {
            if (cache.has(offset)) continue;
            loading.value = true;
            const page = await backgroundPage(id, signal, {
              start: offset,
              limit: size,
              filter: status,
              query: search || undefined,
            });
            if (signal.aborted) return;
            if (page.revision !== revision) {
              revision = page.revision;
              cache = new Map();
              if (offset !== start) scheduled = true;
            }
            total.value = page.total;
            runningCount.value = page.running;
            matched.value = page.matched;
            matchedRunning.value = page.matched_running;
            loaded.value = true;
            cache = new Map(cache);
            for (const key of cache.keys()) if (key < start - size || key > end + size) cache.delete(key);
            cache.set(offset, page.tasks);
            pages.value = cache;
            if (start !== first.value) break;
          }
          error.value = '';
        } catch (e) {
          if (!signal.aborted) error.value = describeError(e).message;
        } finally {
          if (!signal.aborted) {
            pending = false;
            loading.value = false;
            if (scheduled) {
              scheduled = false;
              schedule();
            } else timer = setTimeout(() => void update(true), 2500);
          }
        }
      }
      const stop = watch([first, last], schedule);
      cleanup(() => {
        stop();
        controller.abort();
        clearTimeout(timer);
        loading.value = false;
      });
      void update(true);
    },
    { immediate: true },
  );
  return {
    filter,
    query,
    rendered,
    setScroll,
    measure,
    space,
    total,
    runningCount,
    matched,
    matchedRunning,
    loaded,
    loading,
    error,
  };
}
