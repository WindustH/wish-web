import type { DeepReadonly } from 'vue';
import { ExitSequence, keyBinding, navigationAction, type NavigationPreferences } from '../core/shortcuts.ts';
import { handledShortcut } from './shortcutEvents.ts';

type TextField = HTMLInputElement | HTMLTextAreaElement;

const TEXT_INPUT_TYPE = /^(text|search|password|url|tel|email|number)$/;
const TEXT_ENTRY_SELECTOR = [
  'input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="button"]):not([type="submit"]):not([type="reset"]):not([type="file"]):not([type="color"]):not(:disabled):not([readonly])',
  'textarea:not(:disabled):not([readonly])',
  '[contenteditable="true"]',
].join(',');
const MODAL_OVERLAY = '[role="dialog"]:not(.island-sidebar),[role="alertdialog"],[role="menu"],[role="listbox"]';

function isVisible(el: HTMLElement): boolean {
  return el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden' && !el.closest('[inert]');
}

/**
 * Find the single unambiguous text-entry field inside a container for the `i` (focus) key.
 * Prefers an explicit `[data-focus-input]` (when unique); otherwise focuses only when the
 * container has exactly one visible editable text field that has not opted out.
 */
export function findSingleFocusInput(root: HTMLElement): HTMLElement | null {
  const explicit = [...root.querySelectorAll<HTMLElement>('[data-focus-input]:not([data-focus-input="false"])')].filter(
    (el) =>
      !el.matches(':disabled,[readonly]') &&
      isVisible(el) &&
      !el.closest('[data-navigation-ignore],[data-terminal-input]'),
  );
  if (explicit.length === 1) return explicit[0]!;
  if (explicit.length > 1) return null;

  const fields = [...root.querySelectorAll<HTMLElement>(TEXT_ENTRY_SELECTOR)].filter(
    (el) => isVisible(el) && !el.closest('[data-focus-input="false"],[data-navigation-ignore],[data-terminal-input]'),
  );
  return fields.length === 1 ? fields[0]! : null;
}

function editableField(target: EventTarget | null): TextField | undefined {
  if (
    !(target instanceof HTMLTextAreaElement) &&
    !(target instanceof HTMLInputElement && TEXT_INPUT_TYPE.test(target.type))
  )
    return;
  if (target.readOnly || target.matches(':disabled')) return;
  // Combobox palettes (command palette, quick switchers) and select dropdown search boxes
  // should close immediately on Escape instead of requiring two Escape presses.
  if (target.getAttribute('role') === 'combobox' || target.closest('[role="listbox"], .select-search')) return;
  if (target.closest('[data-terminal-input]')) return;
  if (target.closest('[data-state="closed"]')) return;
  return target;
}

/**
 * Global capture handler so native text <input> / <textarea> elements across the app support
 * exiting focus via the configured navigation exit key (default Escape) or exitSequence combo.
 */
export function installTextInputExit(navigation: () => DeepReadonly<NavigationPreferences>): () => void {
  const sequence = new ExitSequence();
  let previous: TextField | undefined;
  let composing: TextField | undefined;
  let leftOnEscape = false;

  function keydown(event: KeyboardEvent) {
    if (event.key === 'Escape') {
      // Holding the key that just blurred a field must not also dismiss its dialog/sidebar.
      if (leftOnEscape && event.repeat) {
        event.preventDefault();
        event.stopImmediatePropagation();
        return;
      }
      leftOnEscape = false;
    }
    const field = editableField(event.target);
    if (field !== previous) sequence.reset();
    previous = field;
    if (!field || !field.matches(':focus')) return;
    if (event.isComposing || event.keyCode === 229 || composing === field) {
      sequence.reset();
      // Let IME own these keys, not a local clear/submit or Reka's Escape dismissal.
      if (event.key === 'Escape' || event.key === 'Enter') event.stopImmediatePropagation();
      return;
    }
    const nav = navigation();
    if (field.closest('[data-navigation-ignore]') || handledShortcut(event) || !nav.enabled || event.repeat) {
      sequence.reset();
      return;
    }
    const exit = navigationAction(nav, keyBinding(event)) === 'exit';
    const start = field.selectionStart;
    const end = field.selectionEnd;
    let remove = 0;
    if (!exit && !event.ctrlKey && !event.metaKey && !event.altKey && start !== null && end !== null) {
      remove = sequence.press(
        event.key,
        field.value,
        start,
        end,
        nav.exitSequence,
        nav.sequenceTimeout,
        performance.now(),
      );
    } else {
      sequence.reset();
    }
    if (!exit && !remove) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    leftOnEscape = event.key === 'Escape';
    if (remove && start !== null) {
      // The last key has not reached the field. Remove only the typed prefix and update v-model.
      field.setRangeText('', start - remove, start, 'end');
      field.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'deleteContentBackward' }));
    }
    const region = !field.closest(MODAL_OVERLAY)
      ? field.closest<HTMLElement>('[data-workspace-region][tabindex]')
      : null;
    field.blur();
    region?.focus({ preventScroll: true });
  }

  function reset(event: Event) {
    if (event.type === 'pointerdown') {
      sequence.reset();
      leftOnEscape = false;
    }
    const field = editableField(event.target);
    if (!field) return;
    if (event.type === 'compositionstart') composing = field;
    else if (composing === field && (event.type === 'compositionend' || event.type === 'focusout'))
      composing = undefined;
    if (!(event instanceof InputEvent && event.inputType === 'insertText' && !event.isComposing)) sequence.reset();
  }

  const resets = ['pointerdown', 'focusout', 'compositionstart', 'compositionend', 'input'];
  // Capture on window before component-level window listeners (e.g. FileBreadcrumbBar) and Reka dialogs.
  window.addEventListener('keydown', keydown, true);
  for (const type of resets) document.addEventListener(type, reset, true);
  return () => {
    window.removeEventListener('keydown', keydown, true);
    for (const type of resets) document.removeEventListener(type, reset, true);
  };
}
