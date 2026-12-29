import { useId, useLayoutEffect, useRef, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { glide, mix } from '../../croupier/ease';
import { deckle } from '../../croupier/paper';
import type { NotePlace } from '../../croupier/places';
import type { Words } from '../../croupier/lessonWords';
import { DUR, EASE_GLIDE } from '../../config/motion';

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
}

interface Sheet { x: number; y: number; w: number; h: number }

/** Height of the line with the buttons, with its air (croupier.css). */
const FOOT = 47;
const WASHI = '/assets/croupier/washi.webp';

/** One sheet of washi with a torn edge. It glides from place to place while its words change. */
export default function Note({ words, place, delay, calm, more, children }: Props) {
  const id = useId();
  const sheet = useRef<HTMLDivElement>(null);
  const text = useRef<HTMLDivElement>(null);
  const paper = useRef<SVGSVGElement>(null);
  const now = useRef<Sheet | null>(null);
  const { left, width, edge, grows, from } = place;
  const hasMore = !!more;

  useLayoutEffect(() => {
    if (!sheet.current || !text.current) return;
    const h = text.current.offsetHeight + FOOT;
    const goal: Sheet = { x: left, y: grows === 'up' ? edge - h : edge, w: width, h };
    const lay = (s: Sheet) => {
      now.current = s;
      const el = sheet.current;
      if (!el || !paper.current) return;
      el.style.transform = `translate3d(${s.x.toFixed(2)}px, ${s.y.toFixed(2)}px, 0)`;
      el.style.width = `${s.w}px`;
      el.style.height = `${s.h}px`;
      const outer = deckle(s.w, s.h);
      for (const path of paper.current.querySelectorAll('path')) path.setAttribute('d', path.dataset.inner ? deckle(s.w - 1.4, s.h - 1.4, true) : outer);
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
  }, [words.title, words.text, hasMore, left, width, edge, grows, calm]);

  return (
    <div ref={sheet} className="croupier-note" data-qa="croupier-note">
      <motion.div
        className={`croupier-sheet is-from-${from}`}
        initial={calm ? { opacity: 0 } : { opacity: 0, scale: 0.94, y: 6 }}
        animate={{ opacity: 1, scale: 1, y: 0, transition: { duration: DUR.paper, delay, ease: EASE_GLIDE, opacity: { duration: DUR.window, delay } } }}
        exit={{ opacity: 0, ...(calm ? {} : { scale: 0.97 }), transition: { duration: DUR.leave } }}
      >
        <svg ref={paper} className="croupier-paper" aria-hidden>
          <defs>
            <pattern id={`${id}washi`} width="300" height="300" patternUnits="userSpaceOnUse">
              <image href={WASHI} width="300" height="300" />
            </pattern>
            <linearGradient id={`${id}light`} x1="0" y1="0" x2=".25" y2="1">
              <stop offset="0" className="croupier-paper-lit" />
              <stop offset=".5" className="croupier-paper-lit is-none" />
              <stop offset="1" className="croupier-paper-shade" />
            </linearGradient>
          </defs>
          <path className="croupier-paper-shadow is-far" />
          <path className="croupier-paper-shadow is-near" />
          <path className="croupier-paper-edge" />
          <path data-inner="1" transform="translate(.8 .6)" fill={`url(#${id}washi)`} />
          <path fill={`url(#${id}light)`} />
        </svg>
        <AnimatePresence initial={false}>
          <motion.div
            key={`${words.title}|${words.text}`}
            ref={text}
            className="croupier-words"
            style={{ width }}
            initial={calm ? { opacity: 0 } : { opacity: 0, y: 7 }}
            animate={{ opacity: 1, y: 0, transition: { duration: DUR.enter, delay: 0.12, ease: EASE_GLIDE } }}
            exit={{ opacity: 0, transition: { duration: DUR.fast } }}
          >
            <h2>{words.title}</h2>
            <p>{words.text}</p>
            {more}
          </motion.div>
        </AnimatePresence>
        <div className="croupier-foot">{children}</div>
      </motion.div>
    </div>
  );
}

const SEAL_EDGE = deckle(34, 34, true);
const ARROW = 'M10.5 17.2C14 16.7 19 16.8 23.2 17M18.4 11.9C20 13.9 21.6 15.6 23.6 17C21.5 18.3 19.9 20 18.5 22';
const CHECK = 'M10.8 17.6C12.4 19 13.6 20.4 14.9 22.3C17.2 18 20 14.6 23.6 11.9';

/** The vermilion seal at the foot of a note: on to the next thing, or done. */
export function Seal({ done }: { done: boolean }) {
  return (
    <svg className="croupier-seal" width="34" height="34" viewBox="0 0 34 34" aria-hidden>
      <path className="croupier-seal-ground" d={SEAL_EDGE} />
      <path className="croupier-seal-mark" d={done ? CHECK : ARROW} />
    </svg>
  );
}
