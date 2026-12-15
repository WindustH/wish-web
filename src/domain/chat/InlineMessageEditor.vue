<script setup lang="ts">
import '../../styles/inlineAttachmentToken.css';
import { tr } from '../../core/i18n/tr.ts';
import { keyBinding, navigationAction } from '../../core/shortcuts.ts';
import { onMounted, ref, watch } from 'vue';
import { handledShortcut } from '../../ui/shortcutEvents.ts';
import { shortcuts } from '../../core/state/shortcutsSlice.ts';
import { ExitSequence } from './exitSequence.ts';
import { shortcutDeletion } from './editorShortcuts.ts';
import { useAttachmentTokenDrag } from './useAttachmentTokenDrag.ts';
import { editorParts } from './editorTokens.ts';
import type { AttachmentInput } from '../../core/attachments.ts';
const props = defineProps<{
  text: string;
  attachments: AttachmentInput[];
  placeholder: string;
  label: string;
  scope: string;
  navigation?: boolean;
}>();
const emit = defineEmits<{
  'update:text': [text: string];
  keydown: [event: KeyboardEvent];
  paste: [event: ClipboardEvent];
  activate: [token: string, anchor: HTMLElement];
}>();
const el = ref<HTMLDivElement | null>(null);
const composing = ref(false);
let value = props.text;
type Selection = { start: number; end: number };
let lastSelection: Selection = { start: value.length, end: value.length };
let history = [{ text: value, selection: { ...lastSelection } }],
  historyIndex = 0;
const bookmarks = new Set<Selection>();
// WebKit and Chromium skip a line-start non-editable box when moving from the previous
// line. Give that boundary an editable stop, without inserting a character.
function lineStop() {
  const stop = document.createElement('span');
  stop.className = 'editor-line-stop';
  return stop;
}
// WebKit can paint a caret at the far edge of the editing host when the
// last child is contenteditable=false. A real, non-wrapping text position
// gives it the trailing edge of the token instead of a zero-sized DOM range.
const needsTokenCaret = CSS.supports('-webkit-nbsp-mode', 'space') || CSS.supports('-webkit-touch-callout', 'none');
const caretMarker = '\u2060';
function textContent(node: Text, end = node.length) {
  const text = node.data.slice(0, end);
  // Strip only the editor-owned marker. Native typing/IME may have inserted
  // actual message text into this same node, on either side of it.
  return node.parentElement?.hasAttribute('data-token-caret') ? text.replace(caretMarker, '') : text;
}
function serialize(node: Node): string {
  if (node instanceof Text) return textContent(node);
  if (node instanceof HTMLElement && node.dataset.attachmentToken) return node.dataset.attachmentToken;
  if (node instanceof HTMLElement && node.hasAttribute('data-editor-tail')) return '';
  if (node.nodeName === 'BR') return '\n';
  return Array.from(node.childNodes).map(serialize).join('');
}
function position(node: Node, offset: number) {
  // Count the original placeholders, not labels or a partially cloned chip.
  // WebKit can put an endpoint on a descendant of contenteditable=false.
  const root = el.value!;
  let size = node instanceof Text ? textContent(node, offset).length : 0;
  if (node.nodeType !== Node.TEXT_NODE) {
    for (let i = 0; i < offset; i++) size += serialize(node.childNodes[i]!).length;
  }
  while (node !== root && node.parentNode) {
    if (node instanceof HTMLElement && node.dataset.attachmentToken)
      size = size ? node.dataset.attachmentToken.length : 0;
    for (let sibling = node.previousSibling; sibling; sibling = sibling.previousSibling)
      size += serialize(sibling).length;
    node = node.parentNode;
  }
  return size;
}
function selection(): Selection {
  const s = window.getSelection();
  if (!s?.rangeCount || !el.value?.contains(s.anchorNode) || !el.value.contains(s.focusNode)) return lastSelection;
  const r = s.getRangeAt(0);
  lastSelection = { start: position(r.startContainer, r.startOffset), end: position(r.endContainer, r.endOffset) };
  return { ...lastSelection };
}
function point(offset: number): [Node, number] {
  const root = el.value!;
  let remaining = offset;
  for (let i = 0; i < root.childNodes.length; i++) {
    const node = root.childNodes[i]!;
    const length = serialize(node).length;
    if (remaining <= length) {
      if (remaining === length) {
        const next = node.nextSibling;
        if (next instanceof HTMLElement && next.hasAttribute('data-token-caret') && next.firstChild)
          return [next.firstChild, 0];
        if (next instanceof HTMLElement && next.matches('.editor-line-stop:empty')) return [next, 0];
        if (next instanceof Text && node.nodeType !== Node.TEXT_NODE) return [next, 0];
      }
      if (node.nodeType === Node.TEXT_NODE) return [node, remaining];
      return [root, i + (remaining > 0 ? 1 : 0)];
    }
    remaining -= length;
  }
  return [root, root.childNodes.length];
}
function setSelection(start: number, end = start) {
  if (!el.value) return;
  const range = document.createRange();
  range.setStart(...point(start));
  range.setEnd(...point(end));
  const s = window.getSelection();
  s?.removeAllRanges();
  s?.addRange(range);
  lastSelection = { start, end };
}
function render(text: string, restore?: Selection) {
  if (!el.value) return;
  const fragment = document.createDocumentFragment();
  for (const part of editorParts(text, props.attachments)) {
    if (part.type === 'text') fragment.append(document.createTextNode(part.text));
    else {
      const isSkill = part.type === 'skill';
      const isImage = part.attachment?.kind === 'image';
      const isMention = !part.attachment?.reply && !!part.attachment?.stored;
      const label = isSkill
        ? part.name
        : part.attachment?.reply
          ? part.attachment.reply.label
          : isMention
            ? part.attachment!.name || (isImage ? 'Image' : 'File')
            : isImage
              ? `Image ${props.attachments.filter((a) => a.kind === 'image' && !a.stored && !a.reply).indexOf(part.attachment!) + 1}`
              : part.attachment!.name || 'File';
      const chip = document.createElement('span');
      // Chromium paints a caret at the boundary of a non-editable inline box,
      // ignoring its outside margin. Reserve space *inside* that atomic boundary.
      const token = document.createElement('span');
      token.className = 'editor-token';
      token.contentEditable = 'false';
      token.draggable = false;
      token.dataset.attachmentToken = part.text;
      chip.className = 'inline-attachment-token';
      if (isSkill) {
        chip.classList.add('skill-mention-token');
        token.dataset.skill = label;
      } else if (part.attachment?.reply) chip.classList.add('reply-reference-token');
      else if (isMention) chip.classList.add('file-mention-token');
      if (part.attachment?.pastedText) chip.classList.add('pasted-text-token');
      const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      icon.setAttribute('viewBox', '0 0 24 24');
      icon.setAttribute('fill', 'none');
      icon.setAttribute('stroke', 'currentColor');
      icon.setAttribute('stroke-width', '2');
      icon.setAttribute('stroke-linecap', 'round');
      icon.setAttribute('stroke-linejoin', 'round');
      icon.setAttribute('aria-hidden', 'true');
      icon.style.cssText = 'width:1em;height:1em;vertical-align:-.15em;margin-right:5px;pointer-events:none';
      const shapes: [string, Record<string, string>][] = isSkill
        ? [['path', { d: 'm4 18 11-11 3 3L7 21Z M12 10l3 3 M6 3v4M4 5h4M19 3v3M17.5 4.5h3M20 16v4M18 18h4' }]]
        : part.attachment?.reply
          ? [['path', { d: 'M10 11H4V5h6v8a6 6 0 0 1-6 6M20 11h-6V5h6v8a6 6 0 0 1-6 6' }]]
          : isMention
            ? [
                ['circle', { cx: '12', cy: '12', r: '4' }],
                ['path', { d: 'M16 8v6a2 2 0 0 0 4 0v-2a8 8 0 1 0-3 6.2' }],
              ]
            : isImage
              ? [
                  ['rect', { x: '3', y: '3', width: '18', height: '18', rx: '2', ry: '2' }],
                  ['circle', { cx: '9', cy: '9', r: '2' }],
                  ['path', { d: 'm21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21' }],
                ]
              : part.attachment?.pastedText
                ? [
                    ['rect', { x: '8', y: '2', width: '8', height: '4', rx: '1', ry: '1' }],
                    ['path', { d: 'M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2' }],
                  ]
                : [
                    ['path', { d: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z' }],
                    ['path', { d: 'M14 2v6h6' }],
                  ];
      for (const [tag, attributes] of shapes) {
        const shape = document.createElementNS(icon.namespaceURI, tag);
        for (const [name, value] of Object.entries(attributes)) shape.setAttribute(name, value);
        icon.append(shape);
      }
      token.tabIndex = 0;
      token.setAttribute('role', 'button');
      const remove = document.createElement('span');
      remove.dataset.tokenRemove = '';
      remove.setAttribute('role', 'button');
      remove.setAttribute('aria-label', isSkill ? tr('移除技能', 'Remove skill') : tr('移除附件', 'Remove attachment'));
      chip.append(icon, document.createTextNode(label), remove);
      if (part.attachment?.unavailable) {
        chip.classList.add('unavailable');
        chip.prepend('⚠ ');
        token.setAttribute('aria-invalid', 'true');
      }
      chip.dataset.hint = isSkill ? part.path : part.attachment?.name || label;
      token.setAttribute('aria-label', isSkill ? `Skill: ${label}` : label);
      token.append(chip);
      if (part.start && text[part.start - 1] === '\n') fragment.append(lineStop());
      fragment.append(token);
    }
  }
  if (needsTokenCaret && fragment.lastChild instanceof HTMLElement && fragment.lastChild.dataset.attachmentToken) {
    const caret = document.createElement('span');
    caret.dataset.tokenCaret = '';
    caret.textContent = caretMarker;
    fragment.append(caret);
  }
  if (text.endsWith('\n')) {
    const tail = document.createElement('br');
    tail.dataset.editorTail = '';
    fragment.append(tail);
  }
  // Rewriting the children throws away the field's scroll position: a draft longer than the box
  // jumped back to its first line on every keystroke. Put the view back where it was, and follow
  // the caret when the writer was already at the end of the draft.
  const top = el.value.scrollTop,
    left = el.value.scrollLeft;
  const atEnd = top + el.value.clientHeight >= el.value.scrollHeight - 1;
  el.value.replaceChildren(fragment);
  el.value.scrollTop = atEnd ? el.value.scrollHeight : top;
  el.value.scrollLeft = left;
  if (restore) setSelection(restore.start, restore.end);
}
function update(text: string, record = true, caret = lastSelection) {
  // Keep file-picker bookmarks at their logical position while text is edited.
  let prefix = 0,
    suffix = 0;
  while (prefix < value.length && prefix < text.length && value[prefix] === text[prefix]) prefix++;
  while (
    suffix < value.length - prefix &&
    suffix < text.length - prefix &&
    value[value.length - 1 - suffix] === text[text.length - 1 - suffix]
  )
    suffix++;
  const oldEnd = value.length - suffix,
    newEnd = text.length - suffix;
  const move = (p: number) => (p < prefix ? p : p >= oldEnd ? p + newEnd - oldEnd : newEnd);
  for (const mark of bookmarks) {
    mark.start = move(mark.start);
    mark.end = move(mark.end);
  }
  if (record && text !== value) {
    history = history.slice(0, historyIndex + 1);
    history.push({ text, selection: { ...caret } });
    if (history.length > 100) history.shift();
    historyIndex = history.length - 1;
  }
  value = text;
  emit('update:text', text);
}
function input() {
  if (composing.value || !el.value) return;
  // Deleting the last character leaves Chrome's bare <br> holding the line open. Line breaks the
  // user types come through beforeInput and end in the tail marker, so a bare one last is not text.
  const nodes = Array.from(el.value.childNodes);
  const last = nodes.at(-1);
  if (last instanceof HTMLBRElement && !last.hasAttribute('data-editor-tail')) nodes.pop();
  const text = nodes.map(serialize).join(''),
    selected = selection();
  update(text, true, selected);
  if (!text && el.value.hasChildNodes()) {
    el.value.replaceChildren();
    setSelection(0);
    return;
  }
  // Native text/IME edits already changed the correct TextNodes. Rebuild only when an
  // placeholder or skill reference must become (or cease to be) an atomic token.
  const expected = editorParts(text, props.attachments).filter((part) => part.type !== 'text');
  const actual = el.value.querySelectorAll<HTMLElement>('[data-attachment-token]');
  if (
    expected.length !== actual.length ||
    expected.some((part, index) => part.text !== actual[index]?.dataset.attachmentToken)
  ) {
    render(text, selected);
    return;
  }
  if (needsTokenCaret) {
    const anchor = el.value.querySelector('[data-token-caret]');
    const lastToken = expected.at(-1);
    const endsInToken = lastToken && lastToken.start + lastToken.text.length === text.length;
    if (endsInToken ? !anchor || anchor !== el.value.lastChild || anchor.textContent !== caretMarker : anchor)
      return render(text, selected);
  }
  if (expected.length || el.value.querySelector('.editor-line-stop')) {
    // Typing into a stop turns it into ordinary text. Normalize once after
    // composition, including native deletes that expose a new line-start chip.
    const stops = el.value.querySelectorAll('.editor-line-stop');
    let needed = 0;
    for (const [index, part] of expected.entries()) {
      if (text[part.start - 1] !== '\n') continue;
      needed++;
      if (actual[index]?.previousSibling !== stops[needed - 1]) return render(text, selected);
    }
    if (stops.length !== needed || el.value.querySelector('.editor-line-stop:not(:empty)')) render(text, selected);
  }
}
function rememberSelection() {
  history[historyIndex]!.selection = selection();
}
function replace(text: string, selected = selection()) {
  const next = value.slice(0, selected.start) + text + value.slice(selected.end);
  // A shortcut may expand its deletion range beyond the actual caret or selection.
  rememberSelection();
  const caret = { start: selected.start + text.length, end: selected.start + text.length };
  update(next, true, caret);
  render(next, caret);
}
function undo(redo = false) {
  rememberSelection();
  historyIndex = Math.max(0, Math.min(history.length - 1, historyIndex + (redo ? 1 : -1)));
  const next = history[historyIndex]!;
  update(next.text, false);
  render(next.text, next.selection);
}
function beforeInput(event: InputEvent) {
  if (event.isComposing) return;
  rememberSelection();
  if (event.inputType.startsWith('format')) {
    event.preventDefault();
    return;
  }
  if (tokenDrag.isActive()) {
    event.preventDefault();
    return;
  }
  if (event.inputType === 'historyUndo' || event.inputType === 'historyRedo') {
    event.preventDefault();
    undo(event.inputType === 'historyRedo');
    return;
  }
  if (['insertParagraph', 'insertLineBreak'].includes(event.inputType)) {
    event.preventDefault();
    replace('\n');
    return;
  }
  if (!['deleteContentBackward', 'deleteContentForward'].includes(event.inputType)) return;
  const selected = selection();
  if (selected.start !== selected.end) return;
  const token = editorParts(value, props.attachments).find(
    (p) =>
      p.type !== 'text' &&
      (event.inputType === 'deleteContentBackward'
        ? p.start + p.text.length === selected.start
        : p.start === selected.start),
  );
  if (token) {
    event.preventDefault();
    replace('', { start: token.start, end: token.start + token.text.length });
  }
}
const exitSequence = new ExitSequence();
function navigationKey(event: KeyboardEvent) {
  const nav = shortcuts.value.value.navigation;
  if (
    handledShortcut(event) ||
    !props.navigation ||
    !nav.enabled ||
    event.isComposing ||
    composing.value ||
    event.keyCode === 229 ||
    event.repeat
  ) {
    exitSequence.reset();
    return false;
  }
  const isExit = navigationAction(nav, keyBinding(event)) === 'exit';
  if (!isExit && (event.ctrlKey || event.metaKey || event.altKey)) {
    exitSequence.reset();
    return false;
  }
  const selected = selection();
  const remove = isExit
    ? 0
    : exitSequence.press(
        event.key,
        value,
        selected.start,
        selected.end,
        nav.exitSequence,
        nav.sequenceTimeout,
        performance.now(),
      );
  if (!isExit && !remove) return false;
  event.preventDefault();
  event.stopPropagation();
  if (remove) {
    const original = value.slice(0, selected.start - remove) + value.slice(selected.start);
    const beforeSequence = history.findLastIndex((step, index) => index <= historyIndex && step.text === original);
    replace('', { start: selected.start - remove, end: selected.start });
    if (beforeSequence >= 0) {
      history = history.slice(0, beforeSequence + 1);
      historyIndex = beforeSequence;
      history[historyIndex]!.selection = selection();
    }
  }
  exitSequence.reset();
  el.value?.blur();
  return true;
}
function keydown(event: KeyboardEvent) {
  if (event.target instanceof HTMLElement && event.target.dataset.attachmentToken) {
    if (event.key === 'Tab') return;
    if (['Enter', ' ', 'Delete', 'Backspace'].includes(event.key)) {
      event.preventDefault();
      if (event.key === 'Enter' || event.key === ' ') event.target.click();
      else removeToken(event.target);
      return;
    }
  }
  if (navigationKey(event)) return;
  if (!composing.value) rememberSelection();
  if (tokenDrag.isActive()) {
    event.preventDefault();
    return;
  }
  emit('keydown', event);
  if (event.defaultPrevented || event.isComposing || composing.value || event.keyCode === 229) return;
  if (event.key === 'Tab' && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey) {
    event.preventDefault();
    replace('\t');
    return;
  }
  if (event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey) {
    const selected = selection();
    const deletion = shortcutDeletion(event.key.toLowerCase(), value, selected.start, selected.end);
    if (deletion) {
      event.preventDefault();
      // Attachment placeholders are atomic even when word deletion stops inside their text.
      for (const token of editorParts(value, props.attachments)) {
        if (token.type !== 'text' && deletion.start < token.start + token.text.length && deletion.end > token.start) {
          deletion.start = Math.min(deletion.start, token.start);
          deletion.end = Math.max(deletion.end, token.start + token.text.length);
        }
      }
      replace('', deletion);
      return;
    }
  }
  if ((event.ctrlKey || event.metaKey) && ['z', 'y'].includes(event.key.toLowerCase())) {
    event.preventDefault();
    undo(event.shiftKey || event.key.toLowerCase() === 'y');
  }
}
function paste(event: ClipboardEvent) {
  tokenDrag.cancel();
  emit('paste', event);
  if (event.defaultPrevented) return;
  event.preventDefault();
  replace(event.clipboardData?.getData('text/plain') ?? '');
}
function preventTokenSelection(event: Event) {
  const target = event.target instanceof Element ? event.target : (event.target as Node)?.parentElement;
  if (target?.closest('[data-attachment-token]')) event.preventDefault();
}
function copy(event: ClipboardEvent, cut = false) {
  const selected = selection();
  event.preventDefault();
  event.clipboardData?.setData('text/plain', value.slice(selected.start, selected.end));
  if (cut) replace('', selected);
}
function tokenStart(chip: HTMLElement) {
  const parent = chip.parentNode!;
  return position(parent, Array.prototype.indexOf.call(parent.childNodes, chip));
}
function removeToken(chip: HTMLElement) {
  const start = tokenStart(chip);
  replace('', { start, end: start + chip.dataset.attachmentToken!.length });
}
function clickToken(event: MouseEvent) {
  if (!(event.target instanceof Element)) return;
  const chip = event.target.closest<HTMLElement>('[data-attachment-token]');
  if (!chip) return;
  event.preventDefault();
  if (event.detail && tokenDrag.suppressClick()) return;
  if (event.target.closest('[data-token-remove]')) removeToken(chip);
  else if (chip.hasAttribute('data-skill')) {
    const after = tokenStart(chip) + chip.dataset.attachmentToken!.length;
    el.value?.focus({ preventScroll: true });
    setSelection(after);
  } else emit('activate', chip.dataset.attachmentToken!, chip);
}
const tokenDrag = useAttachmentTokenDrag(el, (chip, node, offset) => {
  const token = chip.dataset.attachmentToken!;
  const start = tokenStart(chip),
    target = position(node, offset);
  if (target >= start && target <= start + token.length) return;
  const without = value.slice(0, start) + value.slice(start + token.length);
  const at = target > start ? target - token.length : target;
  const text = without.slice(0, at) + token + without.slice(at);
  const caret = at + token.length;
  rememberSelection();
  update(text, true, { start: caret, end: caret });
  render(text);
  if (document.activeElement === el.value) setSelection(caret);
  else lastSelection = { start: caret, end: caret };
});
function createInsertion(mode: 'replace' | 'after' = 'replace') {
  const mark = { ...selection() },
    scope = props.scope;
  // Dropping files should never erase selected draft text.
  if (mode === 'after') mark.start = mark.end;
  bookmarks.add(mark);
  return {
    insert(text: string) {
      if (scope !== props.scope || !el.value?.isConnected) return;
      const start = mark.start;
      replace(text, { ...mark });
      mark.start = mark.end = start + text.length;
    },
    dispose() {
      bookmarks.delete(mark);
    },
  };
}
watch(
  () => props.text,
  (text) => {
    if (text === value || composing.value) return;
    tokenDrag.cancel();
    value = text;
    lastSelection = { start: text.length, end: text.length };
    history = [{ text, selection: { start: text.length, end: text.length } }];
    historyIndex = 0;
    render(text, document.activeElement === el.value ? { start: text.length, end: text.length } : undefined);
  },
);
watch(
  () => props.attachments.map((a) => `${a.placeholder}:${!!a.restoring}:${!!a.unavailable}`).join('|'),
  () => {
    tokenDrag.cancel();
    if (composing.value) return;
    // A picker can leave WebKit's selection in the draft while the system
    // owns focus. Preserve it when metadata turns the placeholder into a chip.
    const ownsCaret =
      document.activeElement === el.value ||
      (needsTokenCaret && el.value?.contains(window.getSelection()?.anchorNode ?? null));
    render(value, ownsCaret ? selection() : undefined);
  },
);
watch(
  () => props.scope,
  () => {
    tokenDrag.cancel();
    exitSequence.reset();
    bookmarks.clear();
    history = [{ text: props.text, selection: { start: props.text.length, end: props.text.length } }];
    historyIndex = 0;
    value = props.text;
    render(value);
    lastSelection = { start: value.length, end: value.length };
  },
);
onMounted(() => render(value));
function atHistoryBoundary(direction: -1 | 1) {
  const selected = selection();
  if (selected.start !== selected.end || composing.value) return false;
  const nativeSelection = window.getSelection();
  if (!nativeSelection?.rangeCount || !el.value?.contains(nativeSelection.anchorNode)) return false;
  // Let the browser resolve visual lines (including wrapping and inline tokens).
  // Probe the line boundary and restore the caret synchronously; no element geometry.
  const saved = nativeSelection.getRangeAt(0).cloneRange();
  const fallback = () => (direction === -1 ? selected.start === 0 : selected.end === value.length);
  if (typeof nativeSelection.modify !== 'function') return fallback();
  try {
    nativeSelection.modify('move', direction === -1 ? 'backward' : 'forward', 'lineboundary');
    const boundary = selection();
    return direction === -1 ? boundary.start === 0 : boundary.end === value.length;
  } catch {
    return fallback();
  } finally {
    nativeSelection.removeAllRanges();
    nativeSelection.addRange(saved);
    lastSelection = selected;
  }
}
defineExpose({
  atHistoryBoundary,
  moveCaretToEnd: () => setSelection(value.length),
  focus: () => el.value?.focus(),
  focusSelection: () => {
    const saved = selection();
    el.value?.focus({ preventScroll: true });
    setSelection(saved.start, saved.end);
  },
  blur: () => el.value?.blur(),
  el,
  createInsertion,
});
</script>
<template>
  <div
    ref="el"
    class="composer-input"
    contenteditable="true"
    role="textbox"
    aria-multiline="true"
    :aria-label="label"
    :data-placeholder="placeholder"
    @input="input"
    @pointerdown.capture="exitSequence.reset()"
    @beforeinput="beforeInput"
    @keydown="keydown"
    @paste="paste"
    @copy="copy($event)"
    @cut="copy($event, true)"
    @selectstart="preventTokenSelection"
    @contextmenu="preventTokenSelection"
    @mousedown="preventTokenSelection"
    @touchstart="tokenDrag.touchStart"
    @click="clickToken"
    @touchmove="tokenDrag.touchMove"
    @dragstart.prevent
    @pointerdown="tokenDrag.down"
    @pointermove="tokenDrag.move"
    @pointerup="
      tokenDrag.up($event);
      rememberSelection();
    "
    @pointercancel="tokenDrag.cancel"
    @lostpointercapture="tokenDrag.cancel"
    @blur="
      exitSequence.reset();
      rememberSelection();
    "
    @keyup="rememberSelection"
    @compositionstart="
      exitSequence.reset();
      rememberSelection();
      composing = true;
    "
    @compositionend="
      composing = false;
      input();
    "
  />
</template>
<style scoped>
.composer-input {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  font: inherit;
  cursor: text;
}
.composer-input:empty::before {
  content: attr(data-placeholder);
  color: var(--fg-placeholder);
  pointer-events: none;
}
.composer-input :deep(.editor-token) {
  display: inline-block;
  max-width: 100%;
  padding-inline: 4px;
  box-sizing: border-box;
  vertical-align: middle;
  user-select: none;
  -webkit-user-select: none;
  -webkit-touch-callout: none;
  cursor: pointer;
  touch-action: pan-y pinch-zoom;
}
.composer-input :deep(.editor-token:has(.reply-reference-token, .file-mention-token, .skill-mention-token)) {
  max-width: min(288px, 85%);
}
.composer-input :deep(.inline-attachment-token) {
  display: block;
  margin: 0;
  position: relative;
  padding-right: 24px;
}
/* user-select:none on either box makes WebKit skip the chip as a caret
   stop. It stays atomic via contenteditable=false and the pointer handlers. */
@supports (-webkit-nbsp-mode: space) {
  .composer-input :deep(.editor-token),
  .composer-input :deep(.editor-token .inline-attachment-token) {
    -webkit-user-select: text;
    user-select: text;
  }
}
.composer-input :deep(.editor-line-stop:empty) {
  display: inline-block;
  width: 0;
  height: 1em;
  vertical-align: middle;
}
.composer-input :deep(.unavailable) {
  color: var(--warn);
}
.composer-input :deep([data-token-remove]) {
  position: absolute;
  inset: 0 0 0 auto;
  width: 22px;
  display: grid;
  place-items: center;
  color: inherit;
}
.composer-input :deep([data-token-remove]::before) {
  content: '×';
  font-size: 16px;
  line-height: 1;
}
.composer-input :deep([data-token-remove]:hover) {
  font-weight: 600;
}
.composer-input.dragging-token,
.composer-input.dragging-token :deep(.inline-attachment-token) {
  caret-color: transparent;
  cursor: text;
}
.composer-input :deep(.token-drag-source) {
  opacity: 0.4;
}
</style>

<style scoped>
.composer-input :deep(.reply-reference-token) {
  overflow: hidden;
  text-overflow: ellipsis;
  vertical-align: bottom;
  color: var(--accent);
  border-color: color-mix(in srgb, var(--accent) 45%, var(--line));
  border-left: 3px solid var(--accent);
  background: color-mix(in srgb, var(--accent) 9%, var(--bg));
}
.composer-input :deep(.skill-mention-token),
.composer-input :deep(.file-mention-token) {
  overflow: hidden;
  text-overflow: ellipsis;
  vertical-align: bottom;
  color: var(--accent);
  border-color: var(--line);
  background: var(--bg-raised);
}
</style>
