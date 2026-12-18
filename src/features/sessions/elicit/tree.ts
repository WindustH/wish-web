// Persist only the question, candidate set and judgments. A dormant answer can be
// recovered by revisiting its premise but must not steer the current exploration.
export type Kind = 'preference' | 'uncertain' | 'indifferent' | 'none_of_these' | 'custom';
export interface Answer {
  kind: Kind;
  selected?: string;
  note?: string;
  question?: string;
}
export interface Decision {
  id: string;
  answer: Answer | null;
}
export interface Question {
  id: string;
  question: string;
  options: string[];
  topic?: string;
  parent?: string;
  when?: string;
}
export interface DocumentFile {
  format: 'wish.elicit/1';
  id: string;
  title: string;
  revision: number;
  nodes: Question[];
  history: { revision: number; decisions: Decision[] }[];
}
export interface Row {
  node: Question;
  depth: number;
  active: boolean;
  answer?: Answer;
  parent?: Row;
  children: Row[];
}
export function tree(doc: DocumentFile, at = doc.revision) {
  const answers = new Map<string, Answer>();
  for (const h of doc.history) {
    if (h.revision > at) break;
    for (const { id, answer } of h.decisions)
      if (answer) answers.set(id, answer);
      else answers.delete(id);
  }
  const byId = new Map<string, Row>();
  const roots: Row[] = [];
  for (const node of doc.nodes) {
    const parent = node.parent ? byId.get(node.parent) : undefined;
    const a = parent?.answer;
    const active =
      !node.parent ||
      !!(
        parent?.active &&
        a &&
        (!a.question || a.question === parent.node.question) &&
        (a.selected ?? a.kind) === node.when
      );
    const row: Row = {
      node,
      parent,
      active,
      depth: parent ? parent.depth + 1 : 0,
      answer: answers.get(node.id),
      children: [],
    };
    byId.set(node.id, row);
    (parent ? parent.children : roots).push(row);
  }
  // Always descend into the selected premise first, even if the model planned
  // independent roots first or appended a deeper question much later.
  const stack = roots.reverse(),
    rows: Row[] = [];
  while (stack.length) {
    const row = stack.pop()!;
    rows.push(row);
    for (let i = row.children.length - 1; i >= 0; i--) stack.push(row.children[i]!);
  }
  const active = rows.filter((r) => r.active);
  const answered = active.filter((r) => r.answer);
  return { byId, rows, active, answered, next: active.find((r) => !r.answer) };
}
export function apply(doc: DocumentFile, decision: Decision): DocumentFile {
  const revision = doc.revision + 1;
  return { ...doc, revision, history: [...doc.history, { revision, decisions: [decision] }] };
}

export function sameAnswer(a?: Answer | null, b?: Answer | null) {
  return a?.kind === b?.kind && a?.selected === b?.selected && a?.question === b?.question && a?.note === b?.note;
}

// A revision is a concurrency token, not a user-visible version. Reconstruct
// actual changes once, keeping a multi-answer restore together as one event.
export function choiceLog(doc: DocumentFile) {
  const previous = new Map<string, Answer>();
  const events = [];
  for (const step of doc.history) {
    const changes = [];
    for (const { id, answer } of step.decisions) {
      const before = previous.get(id);
      if (sameAnswer(before, answer)) continue;
      changes.push({ id, before, answer });
      if (answer) previous.set(id, answer);
      else previous.delete(id);
    }
    if (changes.length) events.push({ revision: step.revision, changes });
  }
  return events.reverse();
}
