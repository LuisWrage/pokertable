import { useState, type FocusEvent, type KeyboardEvent } from 'react';

const middle = (el: Element) => { const { left, width } = el.getBoundingClientRect(); return left + width / 2; };

/** The button an arrow key leads to: the neighbour in the row, or the nearest one in the line above or below. */
function neighbour(key: string, all: readonly HTMLElement[], from: number): HTMLElement | undefined {
  if (key === 'ArrowRight') return all[from + 1];
  if (key === 'ArrowLeft') return all[from - 1];
  if (key === 'Home') return all[0];
  if (key === 'End') return all.at(-1);
  if (key !== 'ArrowUp' && key !== 'ArrowDown') return undefined;
  const here = all[from].getBoundingClientRect();
  const down = key === 'ArrowDown';
  const beyond = all.map((el) => ({ el, box: el.getBoundingClientRect() })).filter(({ box }) => (down ? box.top >= here.bottom - 1 : box.bottom <= here.top + 1));
  const edge = down ? Math.min(...beyond.map(({ box }) => box.top)) : Math.max(...beyond.map(({ box }) => box.bottom));
  const line = beyond.filter(({ box }) => Math.abs((down ? box.top : box.bottom) - edge) < 24).map(({ el }) => el);
  const x = middle(all[from]);
  return line.sort((a, b) => Math.abs(middle(a) - x) - Math.abs(middle(b) - x))[0];
}

/**
 * Many buttons, one stop for Tab: the arrow keys go from one to the next, Home and End to the ends. `row` belongs on the
 * element around them, `stop(i)` on the button with that number. `first`: where Tab arrives before somebody has moved.
 */
export function useOneStop(first = 0) {
  const [at, setAt] = useState(first);
  const buttonsOf = (row: Element) => [...row.querySelectorAll<HTMLButtonElement>('button')];
  return {
    stop: (i: number) => ({ tabIndex: i === at ? 0 : -1 }),
    row: {
      onFocus: (e: FocusEvent<HTMLElement>) => {
        const i = buttonsOf(e.currentTarget).findIndex((b) => b === e.target);
        if (i >= 0) setAt(i);
      },
      onKeyDown: (e: KeyboardEvent<HTMLElement>) => {
        const all = buttonsOf(e.currentTarget).filter((b) => !b.disabled);
        const from = all.findIndex((b) => b === e.target);
        const next = from >= 0 ? neighbour(e.key, all, from) : undefined;
        if (!next) return;
        e.preventDefault();
        next.focus();
      },
    },
  };
}
