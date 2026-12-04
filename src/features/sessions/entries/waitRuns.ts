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

// Keep each task's wait at its first loaded poll. Empty rows still belong to the virtual
// transcript; all other activities stay in their own rows and original order.
export function foldWaitRows<T extends { waitFor?: string }>(
  rows: readonly T[][],
  placement?: { anchors: Map<string, string>; key: (event: T) => string },
): (T & { polls?: T[] })[][] {
  const waits = new Map<string, T[]>();
  for (const row of rows)
    for (const event of row) {
      if (!event.waitFor) continue;
      const group = waits.get(event.waitFor);
      if (group) group.push(event);
      else waits.set(event.waitFor, [event]);
    }
  // Once displayed, keep the representative call even when an older page prepends more polls.
  // Cancelled/replaced windows discard anchors that no longer exist.
  const representatives = new Map<string, T>();
  if (placement) {
    for (const id of placement.anchors.keys()) if (!waits.has(id)) placement.anchors.delete(id);
    for (const [id, polls] of waits) {
      const previous = placement.anchors.get(id);
      const keep = (previous !== undefined && polls.find((e) => placement.key(e) === previous)) || polls[0]!;
      placement.anchors.set(id, placement.key(keep));
      representatives.set(id, keep);
    }
  }
  return rows.map((row) =>
    row.flatMap((event) => {
      const polls = event.waitFor ? waits.get(event.waitFor) : undefined;
      if (!polls || polls.length === 1) return [event];
      return (representatives.get(event.waitFor!) ?? polls[0]) === event ? [{ ...event, polls }] : [];
    }),
  );
}
export function waitLabel(count: number, zh: boolean) {
  return zh ? `等待任务 · ${count} 次轮询` : `Waiting for task · ${count} polls`;
}
