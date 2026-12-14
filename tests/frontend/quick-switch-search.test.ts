import assert from 'node:assert/strict';
import test from 'node:test';
import { rankQuickSwitchSessions } from '@wish-web/src/features/shell/quickSwitchSearch.ts';

const row = (id: string, name: string, extra: Partial<Row> = {}): Row => ({
  id,
  name,
  provider: 'local',
  model: 'test-model',
  metadata: { tags: [] },
  updated_at: 0,
  folder: '',
  ...extra,
});
type Row = {
  id: string;
  name: string;
  provider: string;
  model: string;
  metadata: { tags: string[] };
  updated_at: number;
  folder: string;
};
const order = (rows: readonly Row[], query: string, visits: Readonly<Record<string, number>> = {}) =>
  rankQuickSwitchSessions(rows, query, visits, (row) => row.folder).map((row) => row.id);

test('full title equality and title word coverage beat filters that rely on the provider', () => {
  const rows = [
    row('network', '# Network', { provider: 'openai_codex' }),
    row('notes', '# AI 笔记', { provider: 'openai_codex', model: 'ai-model', folder: '# AI' }),
    row('marked', '# AI'),
    row('plain', 'AI'),
  ];
  const visits = { network: 4, notes: 3, marked: 2, plain: 1 };
  assert.deepEqual(order(rows, ' \t# aI  ', visits), ['marked', 'notes', 'network']);
  for (const query of ['ai', 'AI'])
    assert.deepEqual(order(rows, query, visits), ['plain', 'marked', 'notes', 'network']);
});

test('a hash is ordinary text in names and queries', () => {
  const rows = [row('marked', '# AI'), row('no-space', '#AI'), row('plain', 'AI'), row('language', 'C# AI')];
  const visits = { language: 5, 'no-space': 4, marked: 3, plain: 1 };
  assert.deepEqual(order(rows, 'ai', visits), ['plain', 'no-space', 'marked', 'language']);
  assert.deepEqual(order(rows, '# AI', visits), ['marked', 'language', 'no-space']);
  assert.deepEqual(order(rows, '#ai', visits), ['no-space']);
  assert.deepEqual(order(rows, 'C#', visits), ['language']);
});

test('AND substring filters span fields; metadata-only results retain recency regardless of title length or metadata hits', () => {
  const rows = [
    row('flood', 'A much longer title', { metadata: { tags: ['red red red blue blue', 'red', 'blue'] } }),
    row('cross', 'Review', { provider: 'infra-red', model: 'blueprint', folder: 'Root / Blue' }),
    row('repeated-path', 'R', { provider: 'infra-red', folder: 'Blue / Blue / Blue' }),
    row('red-id', 'Review', { model: 'blueprint' }),
    row('partial', 'Red red red'),
  ];
  const visits = { flood: 5, 'repeated-path': 4, 'red-id': 3 };
  assert.deepEqual(order(rows, 'red blue', visits), ['flood', 'repeated-path', 'red-id', 'cross']);
  assert.deepEqual(order(rows, ' BLUE  red\tred ', visits), ['flood', 'repeated-path', 'red-id', 'cross']);
  assert.deepEqual(order(rows, 'red blue missing', visits), []);
  assert.deepEqual(order(rows, 'red+blue', visits), []);
});

test('distinct title words win first, then a continuous phrase wins over a higher proportion in a reordered title', () => {
  const rows = [
    row('repeated', 'AI AI AI', { provider: 'safety' }),
    row('reordered', 'Safety AI'),
    row('punctuated', 'AI / Safety'),
    row('phrase', 'Notes on AI safety for production'),
  ];
  const visits = { repeated: 4, reordered: 3, punctuated: 2, phrase: 1 };
  assert.deepEqual(order(rows, 'ai safety', visits), ['phrase', 'reordered', 'punctuated', 'repeated']);
  assert.deepEqual(order(rows, 'ai ai safety', visits), ['reordered', 'punctuated', 'phrase', 'repeated']);
});

test('proportion compares matched title content, not simply overall title length', () => {
  const rows = [
    row('shorter', 'Go!', { provider: 'encyclopedia' }),
    row('longer', 'An Encyclopedia', { provider: 'go' }),
  ];
  assert.deepEqual(order(rows, 'go encyclopedia', { shorter: 1 }), ['longer', 'shorter']);
});

test('repetitions and overlapping title substrings do not inflate coverage', () => {
  const rows = [row('repeated', 'AI AI AI Notes'), row('concise', 'AI 笔记')];
  assert.deepEqual(order(rows, 'ai', { repeated: 5 }), ['concise', 'repeated']);
  // The two matches in the first title share characters; the second has disjoint matches.
  assert.deepEqual(order([row('overlap', 'abcd----'), row('disjoint', 'abc-bcd--')], 'abc bcd'), [
    'disjoint',
    'overlap',
  ]);
});

test('extra metadata matches cannot break a title tie', () => {
  const rows = [
    row('red-id', 'Review red', {
      provider: 'red',
      model: 'blue',
      metadata: { tags: ['red', 'blue'] },
      folder: 'blue',
    }),
    row('visited', 'Review red', { model: 'blue' }),
  ];
  assert.deepEqual(order(rows, 'red blue', { visited: 1 }), ['visited', 'red-id']);
});

test('ties use visits, update time and then ID; blank queries keep the same recency order', () => {
  const rows = [
    row('b', 'Work item', { updated_at: 2 }),
    row('c', 'Work item', { updated_at: 3 }),
    row('d', 'Work item', { updated_at: 1 }),
    row('a', 'Work item', { updated_at: 2 }),
    row('e', 'Unrelated', { updated_at: 9 }),
    row('f', 'Work item', { updated_at: 4 }),
  ];
  const visits = { d: 9, f: 8 };
  assert.deepEqual(order(rows, 'work', visits), ['d', 'f', 'c', 'a', 'b']);
  for (const query of ['', ' \t\n']) assert.deepEqual(order(rows, query, visits), ['d', 'f', 'e', 'c', 'a', 'b']);
  assert.deepEqual(
    rows.map(({ id }) => id),
    ['b', 'c', 'd', 'a', 'e', 'f'],
    'catalog is not mutated',
  );
});
