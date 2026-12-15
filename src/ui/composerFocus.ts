// A phone toolbar can open a floating surface without ending an in-progress
// edit. Never summon the keyboard if the composer wasn't already focused.
export function activeMobileComposer() {
  const active = document.activeElement;
  return active instanceof HTMLElement && active.matches('.composer.mobile .composer-input') ? active : null;
}

export function keepComposerFocus(event: Event) {
  if (activeMobileComposer()) event.preventDefault();
}
