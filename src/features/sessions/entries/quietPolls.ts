import type { GroupEntry, GroupItem } from '../../../domain/chat/grouping.ts';
import { toolResult } from './processDetails.ts';

function pollTarget(name: string | undefined, args: any): string | undefined {
  const op =
    name === 'task' && args?.action === 'execute' && args.operation?.operation === 'poll'
      ? args.operation
      : name === 'shell_poll'
        ? args
        : null;
  return typeof op?.execution_id === 'string' && op.execution_id ? op.execution_id : undefined;
}
function emptyRunningResult(id: string, result: any): boolean {
  if (result?.status !== 'success') return false;
  const out = result.output;
  return (
    out?.execution_id === id &&
    out.process?.status === 'running' &&
    out.text === '' &&
    out.start_offset === out.next_offset &&
    !out.eof &&
    !out.error &&
    !out.process.error &&
    !out.process.initial_input_error
  );
}

// Filter before assigning activities to message rows, so a hidden call cannot acquire a marker,
// count, empty row or detail-list entry. Keep the durable history and source block indices intact.
export function withoutQuietPolls<E extends GroupEntry>(groups: GroupItem<E>[]): GroupItem<E>[] {
  const polls = new Map<string, string>();
  const results = new Map<string, Extract<GroupItem<E>, { type: 'process' }>['steps'][number]>();
  for (const group of groups)
    if (group.type === 'process')
      for (const step of group.steps) {
        if (step.kind === 'entry') {
          const id = step.entry.payload?.tool_call_id;
          if (id) results.set(id, step);
        } else if (step.block.type === 'tool_call' && step.block.id) {
          const id = pollTarget(step.block.name, step.block.arguments);
          if (id) polls.set(step.block.id, id);
        }
      }
  const hidden = new Set<string>();
  for (const [call, id] of polls) {
    const result = results.get(call);
    // Don't flash a poll on the rail while waiting to find out whether there's anything to show.
    if (!result || emptyRunningResult(id, toolResult(result))) hidden.add(call);
  }
  if (!hidden.size) return groups;
  return groups.flatMap((group): GroupItem<E>[] => {
    if (group.type !== 'process') return [group];
    const steps = group.steps.filter(
      (s) => !hidden.has((s.kind === 'entry' ? s.entry.payload?.tool_call_id : s.block.id) ?? ''),
    );
    return steps.length === group.steps.length
      ? [group]
      : steps.length
        ? [{ ...group, key: steps[0]!.key, steps }]
        : [];
  });
}
