import { useEffect, useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react';
import { prefersReducedMotion } from '../../hooks/useReducedMotion';
import IconButton from '../ui/IconButton';
import { cssCurve, DUR, EASE } from '../ui/motion';

interface StepHeadProps {
  title: string;
  backLabel: string;
  onBack: () => void;
  /** Off where the step puts the cursor into its own field. */
  focusTitle?: boolean;
}

/** One line per step: the way back and where you are. Takes the focus, so the step is also announced. */
export function StepHead({ title, backLabel, onBack, focusTitle = true }: StepHeadProps) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (focusTitle) ref.current?.focus({ preventScroll: true });
  }, [focusTitle]);
  return (
    <div className="lc-step-head">
      <IconButton icon="arrow-left" label={backLabel} data-qa="setup-back" onClick={onBack} />
      <h1 className="ui-title" ref={ref} tabIndex={-1}>
        {title}
      </h1>
    </div>
  );
}

interface RowProps {
  label: string;
  id: string;
  /** Second, quieter line under the label. */
  note?: ReactNode;
  children: ReactNode;
}

/** One setting per line: what it is on the left, its value on the right. All values share both edges. */
export function SetupRow({ label, id, note, children }: RowProps) {
  return (
    <div className="lc-set">
      <div className="lc-set-name">
        <span id={id}>{label}</span>
        {note && <span className="lc-set-note">{note}</span>}
      </div>
      <div className="lc-set-value">{children}</div>
    </div>
  );
}

/**
 * A list of settings that is longer than its place ends with a whole line: nothing is cut in the middle. `data-more` on
 * it while there is something below. Runs after every render, because a choice adds or takes lines, and when a line or
 * the foot below the list changes its height, as they do once the type has loaded.
 */
export function useWholeLines(list: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => fit(list.current));
  useEffect(() => {
    const el = list.current;
    const refit = () => fit(el);
    const mark = () => el && markMore(el);
    const watch = new ResizeObserver(refit);
    for (const part of el ? [...el.children, el.nextElementSibling] : []) if (part) watch.observe(part);
    window.addEventListener('resize', refit);
    el?.addEventListener('scroll', mark, { passive: true });
    return () => {
      watch.disconnect();
      window.removeEventListener('resize', refit);
      el?.removeEventListener('scroll', mark);
    };
  }, [list]);
}

/** What counts as one line: a setting, a fold, a row, and every part of the list as a whole. */
const LINES = '.lc-set, .lc-fold, .ui-row, .lc-set-list > *';

const markMore = (el: HTMLElement): void => void el.toggleAttribute('data-more', el.scrollTop + el.clientHeight < el.scrollHeight - 1);

function fit(el: HTMLElement | null) {
  if (!el) return;
  const at = el.scrollTop;
  el.style.maxHeight = '';
  // Where the list does not snap to its lines it fades out below instead (tableSetup.css).
  if (getComputedStyle(el).scrollSnapType === 'none') return markMore(el);
  const room = el.clientHeight;
  if (el.scrollHeight > room + 1) {
    const top = el.getBoundingClientRect().top - el.scrollTop;
    const below = parseFloat(getComputedStyle(el).paddingBottom);
    const lines = [...el.querySelectorAll<HTMLElement>(LINES)].filter((line) => line.offsetHeight);
    const last = Math.max(0, ...lines.map((line) => line.getBoundingClientRect().bottom - top + below).filter((end) => end <= room + 1));
    if (last) el.style.maxHeight = `${last}px`;
    el.scrollTop = at;
  }
  markMore(el);
}

/** Everything in a step that has a place of its own: the heading, a line to set, the button. */
const PARTS = '.lc-step-head, .lc-set, .lc-fold, .lc-step-foot';
const GLIDE = 'row-glide';

/** Where a part stands in the window once nothing moves any more. */
function placeOf(part: HTMLElement): number {
  let y = -(part.closest('.lc-set-list')?.scrollTop ?? 0);
  for (let el: Element | null = part; el instanceof HTMLElement; el = el.offsetParent) y += el.offsetTop;
  return y;
}

const placesIn = (form: HTMLElement | null) => ({
  size: `${window.innerWidth}x${window.innerHeight}`,
  places: new Map([...(form?.querySelectorAll<HTMLElement>(PARTS) ?? [])].filter((part) => part.offsetHeight).map((part) => [part, placeOf(part)])),
});

/**
 * A choice adds or takes lines. What stays glides to its new place, in step with the table above it (useTablePlace.ts),
 * so the heading never lies on the table; a new line comes once its place is free. The line itself stands where it
 * belongs at once and only what is in it glides, because the list snaps to its lines and is measured by them.
 */
export function useRowGlide(form: RefObject<HTMLElement | null>) {
  /** Where everything stood, and in which window. */
  const last = useRef<ReturnType<typeof placesIn> | null>(null);
  useLayoutEffect(() => {
    const before = last.current;
    const now = placesIn(form.current);
    last.current = now;
    if (!before || before.size !== now.size || prefersReducedMotion()) return;
    for (const [part, place] of now.places) {
      const was = before.places.get(part);
      if (was === undefined) {
        part.animate({ opacity: [0, 1] }, { delay: DUR.move * 600, duration: DUR.enter * 1000, easing: cssCurve(EASE.out), fill: 'backwards' });
      } else if (Math.abs(was - place) > 1) {
        const onItsWay = parseFloat(getComputedStyle(part.children[0]).translate.split(' ')[1] ?? '0');
        for (const glide of part.getAnimations({ subtree: true })) if (glide.id === GLIDE) glide.cancel();
        for (const child of part.children) child.animate({ translate: [`0 ${was + onItsWay - place}px`, '0 0'] }, { id: GLIDE, duration: DUR.move * 1000, easing: cssCurve(EASE.glide) });
      }
    }
  });
  // Whoever scrolls the list moves its lines without a render.
  useEffect(() => {
    const el = form.current;
    const remember = () => { last.current = placesIn(el); };
    el?.addEventListener('scroll', remember, { capture: true, passive: true });
    return () => el?.removeEventListener('scroll', remember, { capture: true });
  }, [form]);
}
