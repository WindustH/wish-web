// A poll is only a wait once its result confirms that nothing was returned and the same task is still running.
export function quietPoll(name: string | undefined, args: any, result: any): string | undefined {
  const op =
    name === 'task' && args?.action === 'execute' && args.operation?.operation === 'poll'
      ? args.operation
      : name === 'shell_poll'
        ? args
        : null;
  if (!op || typeof op.execution_id !== 'string' || !op.execution_id || result?.status !== 'success') return;
  const out = result.output;
  if (
    out?.execution_id === op.execution_id &&
    out.process?.status === 'running' &&
    out.text === '' &&
    out.start_offset === out.next_offset &&
    !out.eof &&
    !out.error &&
    !out.process.error &&
    !out.process.initial_input_error
  )
    return op.execution_id;
}

// Only neighbours in one transcript row coalesce. Keep every original event for inspection and search.
export function foldWaits<T extends { waitFor?: string }>(events: T[]): (T & { polls?: T[] })[] {
  const rows: (T & { polls?: T[] })[] = [];
  for (let i = 0; i < events.length;) {
    const first = events[i++]!;
    const start = i - 1;
    if (first.waitFor) while (i < events.length && events[i]!.waitFor === first.waitFor) i++;
    rows.push(i - start > 1 ? { ...first, polls: events.slice(start, i) } : first);
  }
  return rows;
}
export function waitLabel(count: number, zh: boolean) {
  return zh ? `等待任务 · ${count} 次轮询` : `Waiting for task · ${count} polls`;
}
