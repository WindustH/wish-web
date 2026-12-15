import { markdownSelection, markdownSelectionPieces } from '../../ui/markdownSelection.ts';

// Native ranges are always in document order, even when dragged backwards.
// Clip before mapping so the first and last sources keep their exact UTF-16
// boundaries. Never include a message's header, buttons or usage in a quote.
function intersect(range: Range, element: Element) {
  const part = element.ownerDocument.createRange();
  part.selectNodeContents(element);
  if (range.compareBoundaryPoints(Range.START_TO_START, part) > 0)
    part.setStart(range.startContainer, range.startOffset);
  if (range.compareBoundaryPoints(Range.END_TO_END, part) < 0) part.setEnd(range.endContainer, range.endOffset);
  return part;
}

type Excerpt = { seq: number; block: number; start: number; end: number; text: string };
export function messageSelection(range: Range, root: Element, fallback: string) {
  const scope = root.contains(range.commonAncestorContainer) ? root : root.closest('[data-selection-group]');
  if (!scope?.contains(range.commonAncestorContainer)) return { text: fallback, excerpts: [] };
  const excerpts: Excerpt[] = [];
  const texts: string[] = [];
  for (const host of scope.querySelectorAll<HTMLElement>('[data-selection-host]')) {
    if (!range.intersectsNode(host)) continue;
    const plain = host.querySelector('[data-reply-plain]');
    const body = plain ?? host.querySelector('.markdown');
    if (!body || !range.intersectsNode(body)) continue;
    const part = intersect(range, body);
    if (part.collapsed || !part.toString()) continue;
    const seq = Number(host.dataset.replySeq),
      block = Number(host.dataset.replyBlock);
    let start: number, text: string;
    if (plain) {
      const prefix = part.cloneRange();
      prefix.selectNodeContents(plain);
      prefix.setEnd(part.startContainer, part.startOffset);
      start = prefix.toString().length;
      text = part.toString();
    } else {
      const [piece] = markdownSelectionPieces(part, body);
      if (!piece) return { text: fallback, excerpts: [] };
      start = piece.start;
      text = piece.source.slice(start, piece.end);
    }
    if (!text) continue;
    texts.push(text);
    if (Number.isSafeInteger(seq) && seq >= 0 && Number.isSafeInteger(block) && block >= 0)
      excerpts.push({ seq, block, start, end: start + text.length, text });
  }
  // Uncommitted streaming text is copyable but not yet addressable. Do not
  // silently quote only the persisted subset of a mixed selection.
  return {
    text: texts.length ? texts.join('\n\n') : markdownSelection(range, root, fallback),
    excerpts: excerpts.length === texts.length ? excerpts : [],
  };
}

export function copyMessageSelection(event: ClipboardEvent) {
  if (event.defaultPrevented || !event.clipboardData) return;
  if ((event.target as Element)?.closest('input, textarea, [contenteditable="true"]')) return;
  const root = event.currentTarget as HTMLElement;
  const selection = root.ownerDocument.getSelection();
  if (!selection?.rangeCount || selection.isCollapsed) return;
  const range = selection.getRangeAt(0);
  if (!root.contains(range.commonAncestorContainer)) return;
  const { text } = messageSelection(range, root, selection.toString());
  event.clipboardData.setData('text/plain', text);
  event.preventDefault();
}
