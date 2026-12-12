import { tr } from '../../core/i18n/tr.ts';

import { sideChatMime } from '../media/fileKind.ts';
export { sideChatMime };
export const sideChatLimit = 8 * 1024 * 1024;
const format = 'wish.side-chat/1';
export interface Exchange {
  id: string;
  created: string;
  question: string;
  answer: string;
  quote?: string;
}
export function sideChatDocument(id: string, turns: Exchange[]) {
  // Keep the discriminator first: the library sniffs this UTF-8 prefix, not the filename.
  const data = JSON.stringify({
    format,
    id,
    turns: turns.map(({ id, created, question, answer, quote }) => ({ id, created, question, answer, quote })),
  });
  const blob = new Blob([data], { type: sideChatMime });
  if (blob.size > sideChatLimit) throw new Error(tr('临时对话超过 8 MiB', 'Side chat exceeds 8 MiB'));
  return blob;
}
export function readSideChat(text: string): Exchange[] {
  const data = JSON.parse(text);
  const ids = new Set<string>();
  if (data?.format !== format || typeof data.id !== 'string' || !Array.isArray(data.turns) || !data.turns.length)
    throw new Error(tr('临时对话格式无效', 'Invalid side chat'));
  return data.turns.map((turn: Exchange) => {
    if (
      !turn ||
      typeof turn.id !== 'string' ||
      ids.has(turn.id) ||
      typeof turn.created !== 'string' ||
      typeof turn.question !== 'string' ||
      typeof turn.answer !== 'string' ||
      (turn.quote !== undefined && typeof turn.quote !== 'string')
    )
      throw new Error(tr('临时对话记录无效', 'Invalid side chat entry'));
    ids.add(turn.id);
    const { id, created, question, answer, quote } = turn;
    return { id, created, question, answer, quote };
  });
}
