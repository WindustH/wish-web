import { inject, type InjectionKey } from 'vue';

// Only stable addresses are saved with the tab strip; never cache the entry body,
// command, transcript or task output in workspace storage.
export type ContextTarget = {
  panel: 'context';
  generation: number;
  position?: number; // -1: tool definitions; absent: generation configuration
  entryId?: number;
  title: string;
};
export type PanelDetail =
  ContextTarget | { panel: 'subagents'; childId: string; title: string } | { panel: 'background'; taskId: string };
export const detailTabKey: InjectionKey<(target: PanelDetail) => void> = Symbol('detailTab');
export function useDetailTab() {
  const open = inject(detailTabKey, null);
  return (event: MouseEvent, target: PanelDetail) => {
    if (!open || event.button !== 1) return;
    event.preventDefault();
    open(target);
  };
}
export function detailId(target: PanelDetail) {
  switch (target.panel) {
    case 'background':
      return `task:${target.taskId}`;
    case 'subagents':
      return `child:${target.childId}`;
    case 'context':
      return `context:${target.generation}:${target.entryId ?? 'tools'}`;
  }
}
