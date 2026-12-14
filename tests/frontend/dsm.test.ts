import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { adjacency, analyze, cycles, moduleEdges, scan } from '../dsm.mjs';
import { responsibility } from '../dsm-roles.mjs';
import { boundaryFailures } from './check-boundaries.mjs';

test('DSM resolves TS and both SFC blocks, retaining edge kind and original positions', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'wish-dsm-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  function write(file: string, text: string) {
    const target = join(root, file);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, text);
  }
  write(
    'tsconfig.json',
    JSON.stringify({
      compilerOptions: { moduleResolution: 'Bundler', verbatimModuleSyntax: true, paths: { '@/*': ['./src/*'] } },
    }),
  );
  write('src/other/index.ts', 'export type T = string; export const value = 1;');
  write('src/lazy/keep.ts', 'export const keep = 1;');
  write('src/lazy/skip.ts', 'export const skip = 1;');
  write('src/theme.css', '');
  write('src/accent.d.ts', "import { T } from './other'; export type Accent = T;");
  write(
    'src/Main.vue',
    [
      '<script lang="ts">',
      "export type { T } from '@/other';",
      '</script>',
      '<script setup lang="ts">import { value, type T } from \'./other\';',
      "const f = () => import('./other/index.ts');",
      "const m = import.meta.glob(['./lazy/*.ts', '!./lazy/skip.ts']);",
      "type Local = typeof import('./other/index.ts');",
      "import './theme.css';",
      "import './absent.ts';",
      "import { type T as Inline } from './other';",
      '</script>',
    ].join('\n'),
  );
  const parsed = scan(root);
  const sites = parsed.refs.map(({ from, line, column, kind, status, to }) => [from, line, column, kind, status, to]);
  assert.deepEqual(sites, [
    ['src/Main.vue', 2, 24, 'type', 'module', 'src/other/index.ts'],
    ['src/Main.vue', 4, 55, 'type', 'module', 'src/other/index.ts'],
    ['src/Main.vue', 4, 55, 'value', 'module', 'src/other/index.ts'],
    ['src/Main.vue', 5, 24, 'lazy', 'module', 'src/other/index.ts'],
    ['src/Main.vue', 6, 28, 'lazy', 'module', 'src/lazy/keep.ts'],
    ['src/Main.vue', 7, 28, 'type', 'module', 'src/other/index.ts'],
    ['src/Main.vue', 8, 8, 'value', 'asset', 'src/theme.css'],
    ['src/Main.vue', 9, 8, 'value', 'unresolved', null],
    ['src/Main.vue', 10, 34, 'type', 'module', 'src/other/index.ts'],
    ['src/Main.vue', 10, 34, 'value', 'module', 'src/other/index.ts'],
    ['src/accent.d.ts', 1, 19, 'type', 'module', 'src/other/index.ts'],
  ]);
  const { summaries, groups } = analyze(parsed, { one: () => 'one' });
  assert.equal(summaries.eager.filePairs, 1);
  assert.equal(summaries.runtime.filePairs, 2);
  assert.equal(summaries.all.filePairs, 3);
  assert.deepEqual(groups.one.cells, [{ from: 'one', to: 'one', value: 1, type: 2, lazy: 2 }]);
});

test('DSM does not mistake a quotient cycle for a file cycle', () => {
  const files = ['a/one', 'a/two', 'b/one'];
  const refs = [
    { from: 'a/one', to: 'b/one', kind: 'value', status: 'module' },
    { from: 'b/one', to: 'a/two', kind: 'value', status: 'module' },
    { from: 'a/two', to: 'a/one', kind: 'type', status: 'module' },
  ];
  const { summaries, groups } = analyze({ files, refs }, { folder: (file: string) => file.split('/')[0] });
  assert.deepEqual(summaries.eager.components, []);
  assert.deepEqual(groups.folder.components.eager, [
    { members: ['a', 'b'], classification: 'aggregation-only', fileSccs: [] },
  ]);
  assert.deepEqual(summaries.all.components, [{ members: files, witness: refs }]);
  assert.deepEqual(groups.folder.components.all, [
    { members: ['a', 'b'], classification: 'contains-cross-role-file-scc', fileSccs: [files] },
  ]);
});

const leaf = 'src/core/sessionExecutionTypes.ts';
const executionBoundary = new Set([
  leaf,
  'src/core/configTypes.ts',
  'src/core/api/projections.ts',
  'src/core/api/types.ts',
]);

test('session execution types stay a dependency-free leaf without a cycle through API/config types', () => {
  const parsed = scan();
  assert.deepEqual(
    cycles(adjacency(parsed.files, moduleEdges(parsed))).filter((members) =>
      members.some((file: string) => executionBoundary.has(file)),
    ),
    [],
  );
  assert.ok(parsed.files.includes(leaf), 'session execution options must have their own module');
  assert.deepEqual(
    parsed.refs.filter(({ from }) => from === leaf),
    [],
    'the shared options import nothing',
  );
  assert.deepEqual(
    parsed.refs.filter(({ to, kind }) => to === leaf && kind !== 'type' && kind !== 'lazy'),
    [],
    'do not statically load the type module at runtime',
  );
});

test('detailed DSM registration covers even unreferenced modules; other trees and assets are not in scope', () => {
  const files = [
    'src/core/unknown.ts',
    'src/core/api/pairing.ts',
    'src/core/metadata.json',
    'src/features/sessions/Unknown.vue',
    'src/features/sessions/ReadOnlyTranscript.vue',
    'src/features/sessions/entries/Example.vue',
    'src/features/sessions/decoration.css',
    'src/features/sessions-common/Other.vue',
    'src/generated/unknown.ts',
  ];
  assert.deepEqual(boundaryFailures({ files, refs: [] }), [
    'src/core/unknown.ts: missing DSM responsibility assignment',
    'src/features/sessions/Unknown.vue: missing DSM responsibility assignment',
  ]);
  assert.equal(responsibility(files[4]!), 'sessions/transcript-preview');
  assert.equal(responsibility(files[5]!), 'sessions/transcript-entries');
});

test('new UI edges to core API and state are forbidden by resolved file pair', () => {
  const client = 'src/core/api/client.ts';
  const state = 'src/core/state/syncSlice.ts';
  const refs = [
    { from: 'src/ui/pwa.ts', to: state, kind: 'value' }, // Existing pair.
    { from: 'src/ui/pwa.ts', to: client, kind: 'value' }, // Same consumer, new target.
    { from: 'src/ui/New.vue', to: state, kind: 'lazy' }, // Same target, new consumer.
    { from: 'src/ui/New.vue', to: client, kind: 'type' }, // Type edges are in scope too.
    { from: 'src/ui/New.vue', to: 'src/core/util/fmt.ts', kind: 'value' }, // Other core layers unchanged.
    { from: 'src/domain/New.vue', to: client, kind: 'value' },
  ].map((edge, index) => ({ ...edge, status: 'module', line: index + 1 }));
  assert.deepEqual(boundaryFailures({ files: [], refs }), [
    `src/ui/pwa.ts:2 -value-> ${client}`,
    `src/ui/New.vue:3 -lazy-> ${state}`,
    `src/ui/New.vue:4 -type-> ${client}`,
  ]);
});
