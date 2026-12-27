import { useEffect, useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react';
import IconButton from '../ui/IconButton';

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

/** What counts as one line: a setting, a fold, a row, and the parts of the menu of Competitive. */
const LINES = '.lc-set, .lc-fold, .ui-row, .lc-dock--competitive > .lc-set-list > *';

const markMore = (el: HTMLElement) => el.toggleAttribute('data-more', el.scrollTop + el.clientHeight < el.scrollHeight - 1);

function fit(el: HTMLElement | null) {
  if (!el) return;
  const at = el.scrollTop;
  el.style.maxHeight = '';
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
