// Enforce dependency direction on resolved TS/Vue source edges.
import { pathToFileURL } from 'node:url';
import { adjacency, cycles, scan, uniquePairs } from '../dsm.mjs';
import { managedRole, responsibility } from '../dsm-roles.mjs';

// Migration debt, not a general layer allowance. Only these existing resolved
// source/target file pairs may reach core API or state directly; remove a pair
// when its consumer is moved to a facade or has the dependency injected.
const existingUiCoreEdges = new Set([
  'src/ui/components/AttachmentPreview.vue src/core/api/client.ts',
  'src/ui/components/DirectoryPicker.vue src/core/api/endpoints.ts',
  'src/ui/composables/useShortcutHint.ts src/core/state/shortcutsSlice.ts',
  'src/ui/composables/useWorkspaceState.ts src/core/api/client.ts',
  'src/ui/download.ts src/core/api/client.ts',
  'src/ui/download.ts src/core/api/endpoints.ts',
  'src/ui/imageFrame.ts src/core/api/client.ts',
  'src/ui/imageSizeStorage.ts src/core/api/client.ts',
  'src/ui/pwa.ts src/core/state/syncSlice.ts',
  'src/ui/tabShortcutCapture.ts src/core/state/shortcutsSlice.ts',
]);

export function boundaryFailures({ files, refs }) {
  const failures = [],
    featureEdges = [];
  for (const file of files) {
    if (managedRole(file) && responsibility(file).endsWith('/unassigned'))
      failures.push(`${file}: missing DSM responsibility assignment`);
  }
  for (const { from: file, to: target, kind, status, line } of refs) {
    if (status === 'unresolved' || status === 'outside') {
      failures.push(`${file}:${line}: ${status} dependency`);
      continue;
    }
    if (!file.startsWith('src/') || !target?.startsWith('src/')) continue;
    const from = file.slice(4).split('/'),
      to = target.slice(4).split('/');
    const adapter = from[0] === 'extensions' && from[1] !== 'shared' && from.length >= 3;
    // Registry/setting composition may consume extension manifests. Adapters may
    // only consume their own files or shared code; the existing type facade is
    // shared as well, but must remain a type edge.
    const extensionBackEdge =
      adapter &&
      to[0] === 'extensions' &&
      to[1] !== 'shared' &&
      to[1] !== from[1] &&
      !(to[1] === 'types.ts' && to.length === 2 && kind === 'type');
    // The routed workspace assembles panels; shared sidebar chrome doesn't
    // depend on the panels, and destructive actions don't manage terminal views.
    const sessionSource = from[0] === 'features' && from[1] === 'sessions' ? responsibility(file) : '';
    const sessionTarget = to[0] === 'features' && to[1] === 'sessions' ? responsibility(target) : '';
    const sessionBackEdge =
      (target === 'src/features/sessions/ChatPane.vue' && sessionSource !== '') ||
      (sessionSource === 'sessions/sidebar-chrome' && sessionTarget && sessionTarget !== sessionSource) ||
      (['sessions/session-management', 'sessions/session-list'].includes(sessionSource) &&
        sessionTarget === 'sessions/tasks-and-terminal');
    const uiCoreBackEdge =
      from[0] === 'ui' && to[0] === 'core' && ['api', 'state'].includes(to[1]) &&
      !existingUiCoreEdges.has(`${file} ${target}`);
    if (
      uiCoreBackEdge ||
      sessionBackEdge ||
      (from[0] === 'core' && ['ui', 'domain', 'features', 'extensions'].includes(to[0])) ||
      (['providers.ts', 'tasks.ts', 'browser.ts', 'terminal.ts'].includes(from[2]) &&
        from[0] === 'core' &&
        from[1] === 'api' &&
        target === 'src/core/api/endpoints.ts') ||
      (file === 'src/core/bus.ts' && kind !== 'type') ||
      (file === 'src/core/util/responseCache.ts' && to[0] === 'core' && to[1] === 'api') ||
      (['abortScope.ts', 'mapConcurrent.ts', 'cooldown.ts', 'keyedRefresh.ts'].includes(from[2]) &&
        from[0] === 'core' &&
        from[1] === 'util' &&
        (to[0] !== 'core' || to[1] !== 'util')) ||
      (from[0] === 'platform' && ['core', 'ui', 'domain', 'features', 'extensions'].includes(to[0])) ||
      (from[0] === 'ui' && ['domain', 'features', 'extensions'].includes(to[0])) ||
      (from[0] === 'ui' && from[1] !== 'components' && to[0] === 'ui' && to[1] === 'components') ||
      (from[0] === 'domain' && ['features', 'extensions'].includes(to[0])) ||
      (from[0] === 'extensions' && to[0] === 'features') ||
      (from[0] === 'extensions' && from[1] === 'shared' && to[0] === 'extensions' && to[1] !== 'shared') ||
      (from[0] === 'extensions' &&
        from[1] === 'types.ts' &&
        (to[0] !== 'extensions' || to[1] !== 'shared' || kind !== 'type')) ||
      extensionBackEdge ||
      (from[0] === 'features' && to.length === 1)
    )
      failures.push(`${file}:${line} -${kind}-> ${target}`);
    if (['features', 'domain'].includes(from[0]) && ['features', 'domain'].includes(to[0])) {
      const source = from.slice(0, 2).join('/'),
        destination = to.slice(0, 2).join('/');
      if (source !== destination) featureEdges.push({ from: source, to: destination });
    }
  }
  const nodes = [...new Set(featureEdges.flatMap(({ from, to }) => [from, to]))].sort();
  for (const component of cycles(adjacency(nodes, uniquePairs(featureEdges))))
    failures.push(`Cyclic module component: ${component.join(', ')}`);
  return failures;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const failures = boundaryFailures(scan());
  if (failures.length) {
    console.error(failures.join('\n'));
    process.exitCode = 1;
  } else console.log('Import boundaries, responsibility coverage and feature dependency graph passed.');
}
