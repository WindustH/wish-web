import { computed, shallowRef, watch } from 'vue';

// A visit is local to one showing of a surface. Only explicit, successful user
// navigation records a step; loading/restoring the workspace never creates one.
type Position = readonly unknown[];
const same = (a: Position, b: Position) => a.length === b.length && a.every((part, i) => part === b[i]);
export function useVisitHistory(scope: () => string | false, position: () => Position) {
  const steps = shallowRef<{ at: Position; restore: () => void }[]>([]);
  const reset = () => {
    steps.value = [];
  };
  watch(scope, reset, { flush: 'sync' });
  function prune() {
    // An explicit exit (e.g. cancelling selection), or a removed folder/task,
    // may already have returned past a step without invoking history.back().
    const at = position();
    let n = steps.value.length;
    while (n && !same(steps.value[n - 1].at, at)) n--;
    if (n !== steps.value.length) steps.value = steps.value.slice(0, n);
  }
  watch(position, prune);
  function go(change: () => void, restore: () => void) {
    if (!scope()) return change();
    prune();
    const before = position();
    change();
    const at = position();
    if (!same(at, before)) steps.value = [...steps.value, { at, restore }];
  }
  function back() {
    prune();
    const step = steps.value.at(-1);
    if (!step) return false;
    steps.value = steps.value.slice(0, -1);
    step.restore();
    return true;
  }
  return { go, back, reset, canBack: computed(() => steps.value.length > 0) };
}
