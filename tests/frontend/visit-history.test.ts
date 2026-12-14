import { test } from 'node:test';
import assert from 'node:assert/strict';
import { effectScope, nextTick, ref } from 'vue';
import { useVisitHistory } from '@wish-web/src/ui/composables/useVisitHistory.ts';

test('visit Back retraces actual jumps and skips no-op or unrecorded positions', async () => {
  const scope = effectScope();
  try {
    const panel = ref('library'),
      place = ref('/direct/file');
    const visit = scope.run(() =>
      useVisitHistory(
        () => panel.value || false,
        () => [place.value],
      ),
    )!;
    function go(next: string) {
      const previous = place.value;
      visit.go(
        () => {
          place.value = next;
        },
        () => {
          place.value = previous;
        },
      );
    }
    assert.equal(visit.back(), false);
    go('/');
    go('/');
    go('/other');
    go('/');
    for (const previous of ['/other', '/', '/direct/file']) {
      assert.equal(visit.back(), true);
      assert.equal(place.value, previous);
    }
    assert.equal(visit.back(), false);
    go('/folder');
    go('/selection');
    place.value = '/folder'; // Exit selection with its own close button.
    await nextTick();
    assert.equal(visit.back(), true);
    assert.equal(place.value, '/direct/file');
    go('/new');
    panel.value = '';
    panel.value = 'library';
    assert.equal(visit.canBack.value, false, 'a new showing starts here, not at a logical parent');
    go('/new/deep');
    place.value = '/unrelated';
    await nextTick();
    assert.equal(visit.canBack.value, false, 'programmatic relocation discards obsolete steps');
  } finally {
    scope.stop();
  }
});
