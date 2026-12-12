import { reactive } from 'vue';
import { absUrl, apiFetch, getConnectionScope } from '../../core/api/client.ts';
import { uploadSessionBlob } from '../../core/api/endpoints.ts';
import { bus } from '../../core/bus.ts';
import { describeError } from '../../core/i18n/errorMessages.ts';
import { tr } from '../../core/i18n/tr.ts';
import { randomUuid } from '../../platform/uuid.ts';
import { readAskResponse } from './readAskResponse.ts';
import { streamingText } from '../../ui/streamingText.ts';
import { sideChatDocument, type Exchange } from './sideChatDocument.ts';
export interface BtwTurn extends Exchange {
  error: string;
  busy: boolean;
  saving: boolean;
  saved: boolean;
  saveError: string;
}
export interface BtwSession {
  id: string;
  scope: string;
  previous?: string;
  quote: string;
  draft: string;
  turns: BtwTurn[];
  busy: boolean;
}
// Closing a tab never aborts a question or transfers a draft to a different account.
const sessions = new Map<string, BtwSession>();
const controllers = new WeakMap<BtwSession, AbortController>();
const saves = new WeakMap<BtwSession, Promise<void>>();
function fresh(): BtwSession {
  return { id: randomUuid(), scope: getConnectionScope(), turns: [], quote: '', draft: '', busy: false };
}
export function btwSession(id: string): BtwSession {
  const key = JSON.stringify([getConnectionScope(), id]);
  let state = sessions.get(key);
  if (!state) {
    state = reactive(fresh());
    sessions.set(key, state);
  }
  for (const [other, candidate] of sessions) {
    if (sessions.size <= 16) break;
    if (
      other !== key &&
      !candidate.busy &&
      !candidate.quote &&
      !candidate.draft &&
      candidate.turns.every((t) => t.saved || t.error)
    )
      sessions.delete(other);
  }
  return state;
}
export function stopBtw(id: string) {
  controllers.get(btwSession(id))?.abort();
}
export function clearBtw(id: string) {
  const state = btwSession(id);
  if (!state.busy && !state.turns.some((t) => t.saving || t.saveError))
    Object.assign(state, fresh(), { previous: undefined });
}
function questionText(turn: Pick<Exchange, 'question' | 'quote'>) {
  return turn.quote ? `${turn.quote.replace(/^/gm, '> ')}\n\n${turn.question}` : turn.question;
}
export async function saveBtw(owner: string, turn: BtwTurn, state = btwSession(owner)) {
  if (turn.saving || turn.saved || turn.busy || turn.error || !turn.answer.trim()) return;
  turn.saving = true;
  turn.saveError = '';
  // A later response can finish before the previous upload. Serialize revisions and
  // retry the full latest snapshot so an earlier failure cannot roll back the thread.
  const write = async () => {
    try {
      if (turn.saved) return;
      if (state.scope !== getConnectionScope()) throw new Error(tr('账户已切换', 'Account changed'));
      const turns = state.turns.filter((t) => !t.busy && !t.error && t.answer.trim());
      const title = [...turns[0].question.replace(/[\\/:*?"<>|\s]+/g, ' ').trim()].slice(0, 48).join('');
      const saved = await uploadSessionBlob(owner, sideChatDocument(state.id, turns), {
        query: {
          name: `${title || tr('临时对话', 'Side chat')}.wishchat`,
          ...(state.previous ? { previous_chat: state.previous } : {}),
        },
      });
      state.previous = saved.sha256;
      for (const t of turns) {
        t.saved = true;
        t.saveError = '';
      }
      if (state.scope === getConnectionScope()) bus.emit('library.files.changed', { session: owner });
    } catch (error) {
      turn.saveError = describeError(error).message;
    } finally {
      turn.saving = false;
    }
  };
  const pending = (saves.get(state) ?? Promise.resolve()).then(write);
  saves.set(state, pending);
  await pending;
}
export function askBtw(id: string, question: string, quote?: string): boolean {
  const state = btwSession(id);
  question = question.trim();
  if (!question || state.busy) return false;
  const history = state.turns
    .filter((t) => !t.busy && !t.error && t.answer.trim())
    .slice(-32)
    .map((t) => ({ question: questionText(t), answer: t.answer }));
  const encoder = new TextEncoder();
  while (history.length && encoder.encode(JSON.stringify(history)).length > 120_000) history.shift();
  const turn = reactive<BtwTurn>({
    id: randomUuid(),
    created: new Date().toISOString(),
    question,
    quote,
    answer: '',
    error: '',
    busy: true,
    saving: false,
    saved: false,
    saveError: '',
  });
  state.turns.push(turn);
  state.busy = true;
  const controller = new AbortController();
  controllers.set(state, controller);
  void (async () => {
    let timedOut = false;
    const timeout = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, 600_000);
    let answer = '';
    const display = streamingText((value) => {
      turn.answer = value;
    });
    try {
      const response = await apiFetch(absUrl(`/sessions/${encodeURIComponent(id)}/ask`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: questionText(turn), stream: true, history }),
        signal: controller.signal,
      });
      await readAskResponse(response, (delta) => {
        answer += delta;
        display.write(answer);
      });
    } catch (error) {
      turn.error = timedOut
        ? tr('回答超时', 'Answer timed out')
        : controller.signal.aborted
          ? tr('已停止回答', 'Answer stopped')
          : describeError(error).message;
    } finally {
      display.flush();
      clearTimeout(timeout);
      controllers.delete(state);
      turn.busy = false;
      state.busy = false;
      await saveBtw(id, turn, state);
    }
  })();
  return true;
}
if (import.meta.hot)
  import.meta.hot.dispose(() => {
    for (const state of sessions.values()) controllers.get(state)?.abort();
  });
