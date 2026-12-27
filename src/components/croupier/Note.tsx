import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { AnimatePresence, motion, useIsPresent } from 'framer-motion';
import { glide, mix } from '../../croupier/ease';
import type { NotePlace } from '../../croupier/places';
import type { Words } from '../../croupier/lessonWords';
import { DUR, EASE } from '../ui/motion';

interface Props {
  words: Words;
  place: NotePlace;
  /** Seconds until he has arrived where the note comes from. */
  delay: number;
  calm: boolean;
  /** Under the words: something to choose from. */
  more?: ReactNode;
  /** The line with the buttons. */
  children: ReactNode;
  /** How high the sheet is with these words. */
  onHigh: (high: number) => void;
}

interface Sheet { x: number; y: number; w: number; h: number }

/** One sheet of ivory paper. It glides from place to place while its words change. */
export default function Note({ words, place, delay, calm, more, children, onHigh }: Props) {
  const sheet = useRef<HTMLDivElement>(null);
  const text = useRef<HTMLDivElement>(null);
  const foot = useRef<HTMLDivElement>(null);
  const now = useRef<Sheet | null>(null);
  const { left, width, edge, grows, from } = place;
  const hasMore = !!more;

  useLayoutEffect(() => {
    if (!sheet.current || !text.current || !foot.current) return;
    const h = text.current.offsetHeight + foot.current.offsetHeight;
    onHigh(h);
    const goal: Sheet = { x: left, y: grows === 'up' ? edge - h : edge, w: width, h };
    const lay = (s: Sheet) => {
      now.current = s;
      const el = sheet.current;
      if (!el) return;
      el.style.transform = `translate3d(${s.x.toFixed(2)}px, ${s.y.toFixed(2)}px, 0)`;
      el.style.width = `${s.w}px`;
      el.style.height = `${s.h}px`;
    };
    const old = now.current;
    if (!old || calm) return lay(goal);
    if (Math.abs(old.x - goal.x) + Math.abs(old.y - goal.y) + Math.abs(old.w - goal.w) + Math.abs(old.h - goal.h) < 1) return;
    const start = performance.now();
    let frame = requestAnimationFrame(function step(time) {
      const k = glide((time - start) / 700);
      lay({ x: mix(old.x, goal.x, k), y: mix(old.y, goal.y, k), w: mix(old.w, goal.w, k), h: mix(old.h, goal.h, k) });
      if (k < 1) frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [words.title, words.text, hasMore, left, width, edge, grows, calm, onHigh]);
  // The keyboard does not leave with the sheet: it waits where the notes come.
  const stays = useIsPresent();
  useLayoutEffect(() => {
    const el = sheet.current;
    if (!stays && el?.contains(document.activeElement)) el.closest<HTMLElement>('.croupier-says')?.focus({ preventScroll: true });
  }, [stays]);

  return (
    <div ref={sheet} className="croupier-note" data-qa="croupier-note">
      <motion.div
        className={`croupier-sheet on-ivory is-from-${from}`}
        initial={calm ? { opacity: 0 } : { opacity: 0, scale: 0.94, y: 6 }}
        animate={{ opacity: 1, scale: 1, y: 0, transition: { duration: calm ? DUR.calm : DUR.enter, delay, ease: EASE.out } }}
        exit={{ opacity: 0, ...(calm ? {} : { scale: 0.97 }), transition: { duration: calm ? DUR.calm : DUR.leave, ease: EASE.in } }}
      >
        <AnimatePresence initial={false}>
          <motion.div
            key={`${words.title}|${words.text}`}
            ref={text}
            className="croupier-words"
            style={{ width }}
            initial={calm ? { opacity: 0 } : { opacity: 0, y: 7 }}
            animate={{ opacity: 1, y: 0, transition: { duration: calm ? DUR.calm : DUR.enter, delay: calm ? 0 : DUR.leave, ease: EASE.out } }}
            exit={{ opacity: 0, transition: { duration: calm ? DUR.calm : DUR.leave, ease: EASE.in } }}
          >
            <h2 className="ui-subheading">{words.title}</h2>
            <p className="ui-text is-soft">{words.text}</p>
            {more}
          </motion.div>
        </AnimatePresence>
        <div ref={foot} className="croupier-foot" style={{ width }}>{children}</div>
      </motion.div>
    </div>
  );
}
