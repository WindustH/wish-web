// On native wake the control stream checks the existing transport first. Hold only new
// JSON reads, never a mutation or the probe itself. A slow probe can't deadlock the UI.
let gate: AbortController | undefined;
export function holdForegroundReads(ms: number) {
  gate?.abort();
  const owner = (gate = new AbortController());
  const release = () => {
    clearTimeout(timer);
    if (gate === owner) gate = undefined;
    owner.abort();
  };
  const timer = setTimeout(release, ms);
  return release;
}
export function foregroundReadDelay(signal: AbortSignal): Promise<void> | undefined {
  const held = gate?.signal;
  if (!held || held.aborted) return;
  signal.throwIfAborted();
  return new Promise((resolve) => {
    const finish = () => {
      held.removeEventListener('abort', finish);
      signal.removeEventListener('abort', finish);
      resolve();
    };
    held.addEventListener('abort', finish);
    signal.addEventListener('abort', finish);
  });
}
