/** The key goes into a text field, so it is no table shortcut. */
export function isTypingTarget(t: EventTarget | null): boolean {
  if (!(t instanceof HTMLElement)) return false;
  if (t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement) return true;
  if (t instanceof HTMLInputElement) return t.type !== 'range' && t.type !== 'checkbox' && t.type !== 'button';
  return t.isContentEditable;
}

/** Enter belongs to whatever has the focus when that is a control or a window of its own. */
export function takesEnter(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest('button, a, [role="button"], [role="dialog"]') !== null;
}
