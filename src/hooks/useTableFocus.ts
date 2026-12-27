import { useEffect, useRef } from 'react';
import { isModalOpen } from '../utils/modalOpen';

/** What the own seat is played with right now: the buttons of the turn, the switches before it, a question of the table. */
const OWN_KEYS = '[data-own-keys]';
const TABLE = 'main';

/**
 * Whoever plays by keyboard never falls out of the table. When the control that had the focus is gone (a button of the
 * turn that is over, the stool just taken), the focus goes to what the own seat is played with now, and without anything
 * to press to the table itself, from where it moves on as soon as there is. It lands on the group and never on a button, so
 * a key pressed once more does nothing. Runs with every picture of the table.
 */
export function useTableFocus(): void {
  const last = useRef<Element | null>(null);
  /** The table holds the focus only until there is something to press. */
  const waits = useRef(false);
  useEffect(() => {
    const onFocus = (e: FocusEvent) => {
      last.current = e.target instanceof Element ? e.target : null;
      waits.current = waits.current && !!last.current?.matches(TABLE);
    };
    document.addEventListener('focusin', onFocus);
    return () => document.removeEventListener('focusin', onFocus);
  }, []);
  useEffect(() => {
    const at = document.activeElement;
    const fell = (!at || at === document.body) && !!last.current && !last.current.isConnected;
    if (!(fell || (waits.current && at?.matches(TABLE))) || isModalOpen()) return;
    const keys = document.querySelector<HTMLElement>(OWN_KEYS);
    waits.current = !keys;
    (keys ?? document.querySelector<HTMLElement>(TABLE))?.focus({ preventScroll: true });
  });
}
