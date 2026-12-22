/**
 * A drawer, sheet or dialog lies in front of the table. Table shortcuts (F, C, R, E, 1 to 8, Enter) are off then:
 * a key pressed in the menu must never fold a hand behind it.
 */
export function isModalOpen(): boolean {
  return document.querySelector('[aria-modal="true"]') !== null;
}

const FOCUSABLE = 'button:not(:disabled), a[href], input:not(:disabled), select, textarea, [tabindex="0"]';

/** Tab stays inside an open dialog (first and last control wrap around). */
export function keepTabInside(e: Pick<KeyboardEvent, 'key' | 'shiftKey' | 'preventDefault'>, root: HTMLElement | null): void {
  if (e.key !== 'Tab' || !root) return;
  const all = [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.offsetParent !== null);
  const first = all[0];
  const last = all[all.length - 1];
  if (!first || !last) return;
  const at = document.activeElement;
  if (e.shiftKey ? at === first || at === root : at === last) {
    e.preventDefault();
    (e.shiftKey ? last : first).focus();
  }
}
