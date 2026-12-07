import { computed, watch } from 'vue';
import type { ChildCounts } from '../../core/api/projections.ts';
import { tr } from '../../core/i18n/tr.ts';
import { i18n } from '../../core/i18n/index.ts';
import { useWorkspaceState } from '../../ui/composables/useWorkspaceState.ts';

// Subview selection persists independently of the top-level sidebar.
export function useTaskViews(owner: () => string, children: () => ChildCounts | undefined, running: () => number) {
  const saved = useWorkspaceState('tasks', owner, { selected: '', tab: 'background', hadChildren: false });
  watch(
    [owner, () => children()?.total],
    ([, n]) => {
      if (n) saved.value.hadChildren = true;
    },
    { immediate: true },
  );
  const choices = computed(() => {
    const counts = children();
    const defs = [
      {
        key: 'background',
        title: tr('后台任务', 'Background tasks'),
        icon: 'briefcase',
        running: running(),
        attention: 0,
      },
      { key: 'terminal', title: tr('终端', 'Terminal'), icon: 'terminal', running: 0, attention: 0 },
    ];
    if (counts?.total || saved.value.hadChildren || saved.value.tab === 'subagents')
      defs.push({
        key: 'subagents',
        title: i18n.t('tasks.subagents'),
        icon: 'subagent',
        running: counts?.running ?? 0,
        attention: counts?.attention ?? 0,
      });
    return defs.map((d) => ({
      ...d,
      shortTitle: d.key === 'background' ? tr('后台', 'Background') : undefined,
      label: [
        d.title,
        d.running && tr(`${d.running} 个运行中`, `${d.running} running`),
        d.attention &&
          tr(`${d.attention} 个需关注`, `${d.attention} ${d.attention === 1 ? 'needs' : 'need'} attention`),
      ]
        .filter(Boolean)
        .join(' · '),
    }));
  });
  const current = computed(() => choices.value.find((c) => c.key === saved.value.tab) ?? choices.value[0]!);
  return { saved, choices, current };
}
