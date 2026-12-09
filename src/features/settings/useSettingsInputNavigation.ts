import { watch, type Ref } from 'vue';
import { ExitSequence, keyBinding, navigationAction } from '../../core/shortcuts.ts';
import { shortcuts } from '../../core/state/shortcutsSlice.ts';
import { handledShortcut } from '../../ui/shortcutEvents.ts';

type TextField = HTMLInputElement | HTMLTextAreaElement;

function settingsField(target: EventTarget | null): TextField | undefined {
  if (
    !(target instanceof HTMLTextAreaElement) &&
    !(target instanceof HTMLInputElement && /^(text|search|password|url|tel|email|number)$/.test(target.type))
  )
    return;
  const surface = target.closest('.settings-input-surface');
  if (surface && surface.getAttribute('data-state') !== 'closed' && !target.readOnly && !target.matches(':disabled'))
    return target;
}

/** Leave native settings fields before their local keys or the enclosing dialog handle Escape. */
export function useSettingsInputNavigation(active: Readonly<Ref<boolean>>) {
  watch(
    active,
    (active, _, cleanup) => {
      if (!active) return;
      const sequence = new ExitSequence();
      let previous: TextField | undefined;
      let composing: TextField | undefined;
      let leftOnEscape = false;

      function keydown(event: KeyboardEvent) {
        if (event.key === 'Escape') {
          // Holding the key that just blurred a field must not also dismiss its dialog.
          if (leftOnEscape && event.repeat) {
            event.preventDefault();
            event.stopPropagation();
            return;
          }
          leftOnEscape = false;
        }
        const field = settingsField(event.target);
        if (field !== previous) sequence.reset();
        previous = field;
        if (!field || !field.matches(':focus')) return;
        if (event.isComposing || event.keyCode === 229 || composing === field) {
          sequence.reset();
          // Let IME own these keys, not a local clear/submit or Reka's Escape dismissal.
          if (event.key === 'Escape' || event.key === 'Enter') event.stopPropagation();
          return;
        }
        const nav = shortcuts.value.value.navigation;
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
        } else sequence.reset();
        if (!exit && !remove) return;
        event.preventDefault();
        event.stopPropagation();
        leftOnEscape = event.key === 'Escape';
        if (remove && start !== null) {
          // The last key has not reached the field. Remove only the typed prefix and update v-model.
          field.setRangeText('', start - remove, start, 'end');
          field.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'deleteContentBackward' }));
        }
        field.blur();
      }

      function reset(event: Event) {
        const field = settingsField(event.target);
        if (event.type === 'pointerdown') sequence.reset();
        if (!field) return;
        if (event.type === 'compositionstart') composing = field;
        else if (composing === field && (event.type === 'compositionend' || event.type === 'focusout'))
          composing = undefined;
        if (!(event instanceof InputEvent && event.inputType === 'insertText' && !event.isComposing)) sequence.reset();
      }

      // Capture before the field's own handlers and Reka's window listener, including portalled editors.
      const resets = ['pointerdown', 'focusout', 'compositionstart', 'compositionend', 'input'];
      document.addEventListener('keydown', keydown, true);
      for (const type of resets) document.addEventListener(type, reset, true);
      cleanup(() => {
        document.removeEventListener('keydown', keydown, true);
        for (const type of resets) document.removeEventListener(type, reset, true);
      });
    },
    { immediate: true },
  );
}
