import type { KeyboardEvent } from 'react';

const STEP: Record<string, 1 | -1> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };

/**
 * Arrow keys inside a `role="radiogroup"`: the neighbour takes the focus and is chosen, as in every native radio
 * group. The choices give Tab one stop only (`tabIndex` 0 on the chosen one, -1 on the others).
 */
export function radioKeys(e: KeyboardEvent<HTMLElement>): void {
  const step = STEP[e.key];
  if (!step) return;
  const choices = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]:not(:disabled)')];
  const at = choices.findIndex((c) => c === document.activeElement);
  const next = choices[(at + step + choices.length) % choices.length];
  if (at < 0 || !next) return;
  e.preventDefault();
  next.focus();
  next.click();
}
