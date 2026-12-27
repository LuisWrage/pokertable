import type { TableLayoutMode } from '../utils/actionSession';
import type { Box, Screen } from './places';
import type { Topic } from './lessonWords';

/** What the croupier sees of the page: where things are, and which of them lies under a finger. */
export const HERO_CARDS = '[data-hero-cards] .kyoto-pcard, .pt-cards--hero .kyoto-pcard';

const boxOf = (el: Element): Box => {
  const { left, top, right, bottom } = el.getBoundingClientRect();
  return { left, top, right, bottom };
};
const isThere = (el: Element): boolean => el.getBoundingClientRect().width > 0 && (el.checkVisibility?.({ opacityProperty: true, visibilityProperty: true }) ?? true);
const all = (selector: string): Element[] => [...document.querySelectorAll(selector)].filter(isThere);

/**
 * Where a thing on the phone table comes to rest: the table may still be on its way up or down (useStageLift), so
 * its place is worked out from the transform it is heading for.
 */
export function restingBox(el: Element): Box {
  const box = boxOf(el);
  const stage = el.closest<HTMLElement>('.kyoto-stage.is-portrait');
  if (!stage) return box;
  const now = new DOMMatrixReadOnly(getComputedStyle(stage).transform);
  const goal = new DOMMatrixReadOnly(stage.style.transform);
  if (Math.abs(now.a - goal.a) < 0.0005 && Math.abs(now.f - goal.f) < 0.2) return box;
  const at = stage.getBoundingClientRect();
  const axis = (at.left + at.right) / 2;
  const x = (v: number) => axis + ((v - axis) / now.a) * goal.a;
  const y = (v: number) => at.top - now.f + ((v - at.top) / now.a) * goal.a + goal.f;
  return { left: x(box.left), top: y(box.top), right: x(box.right), bottom: y(box.bottom) };
}

function around(elements: Element[], measure: (el: Element) => Box = restingBox): Box | null {
  const boxes = elements.map(measure);
  if (!boxes.length) return null;
  return {
    left: Math.min(...boxes.map((b) => b.left)),
    top: Math.min(...boxes.map((b) => b.top)),
    right: Math.max(...boxes.map((b) => b.right)),
    bottom: Math.max(...boxes.map((b) => b.bottom)),
  };
}

export function readScreen(layout: TableLayoutMode): Screen {
  const width = window.innerWidth;
  const height = window.innerHeight;
  let dock: Box | null;
  if (layout === 'portrait') dock = around(all('.m-dock-zone'));
  else if (layout === 'desktop') dock = around(all('.kyoto-action-dock'));
  else {
    // the room kept free for the action column, down to the first thing that stands in it at the moment
    const table = document.querySelector('.kyoto-viewport--live');
    const free = table ? parseFloat(getComputedStyle(table).paddingRight) : 0;
    const top = around(all('.kyoto-col, .kyoto-pre, .kyoto-col-reveal, .casual-watch'), boxOf)?.top ?? height;
    dock = { left: width - free + 8, top, right: width, bottom: height };
  }
  return { layout, width, height, dock, cards: around(all(HERO_CARDS)), stool: around(all('.kyoto-seat.is-hero')), menu: around([...document.querySelectorAll('.kyoto-reveal')]), pot: around(all('.kyoto-pot-plate')) };
}

const seatOf = (el: Element, name: string): number => Number(el.closest(`[${name}]`)?.getAttribute(name) ?? -1);

/** From the front to the back: a chip that lies on a stool is meant before the stool. */
const THINGS: { selector: string; topic: (el: Element) => Topic; button?: boolean }[] = [
  { selector: '[data-action="fold"]', topic: () => ({ is: 'fold' }), button: true },
  { selector: '[data-action="check"]', topic: () => ({ is: 'check' }), button: true },
  { selector: '.m-btn--call, .kyoto-btn-call', topic: () => ({ is: 'call' }), button: true },
  { selector: '.m-btn--raise, .kyoto-btn-raise', topic: () => ({ is: 'raise' }), button: true },
  { selector: '[data-pre="checkfold"]', topic: () => ({ is: 'checkfold' }), button: true },
  { selector: '[data-pre="autocheck"]', topic: () => ({ is: 'autocheck' }), button: true },
  { selector: '.m-raise, .kyoto-presets, .kyoto-slider-row, .kyoto-col-size, .kyoto-stage-bar', topic: () => ({ is: 'amount' }), button: true },
  { selector: HERO_CARDS, topic: () => ({ is: 'cards' }) },
  { selector: '.kyoto-hand-plate', topic: () => ({ is: 'hand' }) },
  { selector: '.kyoto-dealer-puck', topic: () => ({ is: 'dealer' }) },
  { selector: '[data-bet-seat] > *', topic: (el) => ({ is: 'bet', seat: seatOf(el, 'data-bet-seat') }) },
  { selector: '[data-cards-seat] > *', topic: (el) => ({ is: 'backs', seat: seatOf(el, 'data-cards-seat') }) },
  { selector: '.m-pot, .kyoto-pot-plate, [data-chips="centerPot"]', topic: () => ({ is: 'pot' }) },
  { selector: '.kyoto-seat', topic: (el) => ({ is: 'seat', seat: seatOf(el, 'data-tomato-seat') }) },
  { selector: '.m-hud-blinds, .kyoto-hud-blinds', topic: () => ({ is: 'blinds' }) },
  { selector: '.kyoto-board', topic: () => ({ is: 'board' }) },
];

export interface Pointed {
  topic: Topic;
  /** A button is lit sharply and lifts a little, things on the table lie in a soft light. */
  button: boolean;
  elements: Element[];
}

const same = (a: Topic, b: Topic): boolean => a.is === b.is && ('seat' in a ? a.seat : -1) === ('seat' in b ? b.seat : -1);

/** Everything on the page that belongs to this topic. */
export function findThing(topic: Topic): Pointed | null {
  for (const thing of THINGS) {
    const elements = all(thing.selector).filter((el) => same(thing.topic(el), topic));
    if (elements.length) return { topic, button: !!thing.button, elements };
  }
  return null;
}

/** What lies under this point. The page itself is covered while he is asked, so places are compared, not hit. */
export function thingAt(x: number, y: number): Pointed | null {
  const near = 5;
  for (const thing of THINGS) {
    const hit = all(thing.selector).find((el) => {
      const b = boxOf(el);
      return x >= b.left - near && x <= b.right + near && y >= b.top - near && y <= b.bottom + near;
    });
    if (hit) return findThing(thing.topic(hit));
  }
  return null;
}

export const winningCards = (): Element[] => all('.is-winning-card');
export const actionButtons = (): Element[] => all('.m-btn, .kyoto-btn, .m-pre, .kyoto-pre-toggle');
