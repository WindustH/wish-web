import type { Conversation } from '../../core/api/types.ts';

export type SessionRow = Extract<Conversation, { kind: 'session' }>;
type SearchRow = Pick<SessionRow, 'id' | 'name' | 'provider' | 'model' | 'metadata' | 'updated_at'>;
type Span = [start: number, end: number];

const charCount = (text: string) => [...text].length;

function coveredChars(title: string, spans: Span[]) {
  let covered = 0;
  let end = 0;
  // Count each term's first occurrence only; overlapping terms share title characters.
  for (const [from, to] of spans.sort((a, b) => a[0] - b[0])) {
    if (to <= end) continue;
    covered += charCount(title.slice(Math.max(from, end), to));
    end = to;
  }
  return covered;
}

export function rankQuickSwitchSessions<T extends SearchRow>(
  rows: readonly T[],
  query: string,
  visits: Readonly<Record<string, number>>,
  folderPath: (row: T) => string,
): T[] {
  const compareRecent = (a: T, b: T) =>
    (visits[b.id] ?? 0) - (visits[a.id] ?? 0) || b.updated_at - a.updated_at || a.id.localeCompare(b.id);
  const text = query.trim().toLocaleLowerCase();
  if (!text) return [...rows].sort(compareRecent);
  const words = [...new Set(text.split(/\s+/))];
  const phraseLength = charCount(text);
  const matches: { row: T; exact: number; titleHits: number; phrase: number; coverage: number }[] = [];
  catalog: for (const row of rows) {
    const title = (row.name ?? '').trim().toLocaleLowerCase();
    const spans: Span[] = [];
    let otherFields: string | undefined;
    for (const word of words) {
      const start = title.indexOf(word);
      if (start >= 0) {
        spans.push([start, start + word.length]);
        continue;
      }
      // All words must match, but non-title fields only affect eligibility, never rank.
      if (otherFields === undefined) {
        const tags = Array.isArray(row.metadata?.tags) ? row.metadata.tags.join(' ') : '';
        otherFields = `${row.id} ${row.provider} ${row.model} ${tags} ${folderPath(row)}`.toLocaleLowerCase();
      }
      if (!otherFields.includes(word)) continue catalog;
    }
    const titleHits = spans.length;
    const phrase = Number(title.includes(text));
    const coverage = titleHits ? (phrase ? phraseLength : coveredChars(title, spans)) / charCount(title) : 0;
    matches.push({ row, exact: Number(title === text), titleHits, phrase, coverage });
  }
  return matches
    .sort(
      (a, b) =>
        b.exact - a.exact ||
        b.titleHits - a.titleHits ||
        b.phrase - a.phrase ||
        b.coverage - a.coverage ||
        compareRecent(a.row, b.row),
    )
    .map(({ row }) => row);
}
