import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { usePageVisible } from '../hooks/usePageVisible';
import { chooseSuitColors, chosenSuitColors, useChosenSuitColors } from '../cosmetics/suitColors';
import type { PublicSeatState, PublicTableState } from '../../shared/types/protocol';
import { fits, isPlaying, isTurnLesson, nextLesson, type LessonId, type Scene } from './lessons';
import { INTRO_HANDS, isNewcomer } from '../../shared/croupier/intro';
import { progress, useCroupierProgress } from './introProgress';
import { lessonWords, type Words } from './lessonWords';

/** One explanation as it is given: its words stay as they were said, even when the hand moves on. */
export interface Lesson {
  id: LessonId;
  words: Words;
  state: PublicTableState;
  since: number;
}

interface Options {
  state: PublicTableState;
  me: PublicSeatState | null;
  fmt: (n: number) => string;
  intro: boolean;
  ranked: boolean;
  /** Something else needs the player's eyes: a menu, the amount row, a question to the croupier. */
  hold: boolean;
}

/** Seconds he waits before he starts: the cards land first, the winner is shown first. */
const WAIT: Partial<Record<LessonId, number>> = { hello: 1.4, blind: 1.4, cards: 1.4, alone: 1.1, win: 1.1, here: 0.6, suits: 2, farewell: 1.6 };
/** They follow a "Weiter" at once: they belong to the same moment. */
const FOLLOWS: ReadonlySet<LessonId> = new Set(['blind', 'cards', 'fold', 'call', 'check', 'raise']);
/** Shown at least this long (ms), it counts as explained even when the hand has moved on. */
const TAKEN_IN = 1500;
const readingTime = ({ title, text }: Words): number => 2600 + 48 * (title.length + text.length);

/** Decides what the croupier says by himself, one thing after the other, and remembers what he has explained. */
export function useLessons({ state, me, fmt, intro, ranked, hold }: Options) {
  const p = useCroupierProgress();
  /** Nobody reads in a page that is out of sight: his clocks stand still there. */
  const visible = usePageVisible();
  const suitsChosen = useChosenSuitColors() !== null;
  const [lesson, setLesson] = useState<Lesson | null>(null);
  /** The hand in which the player answered his question. */
  const [answeredIn, setAnsweredIn] = useState<string | null>(null);
  /** The intro round has done its work: after this hand he shows the way to the next table. */
  const finished = intro && (p.understood || p.hands >= INTRO_HANDS) && !isPlaying(state);
  const speaks = p.on && (finished || (!p.understood && (intro || isNewcomer(p))));

  const sceneWith = (extra: LessonId[] = []): Scene => ({
    state,
    me,
    seen: new Set([...progress.get().seen, ...extra, ...(chosenSuitColors() ? ['suits' as const] : [])]),
    learning: speaks,
    firstHand: p.hands === 0,
    finished,
    quiet: answeredIn === state.handId,
  });
  const say = (id: LessonId) => {
    if (me) setLesson({ id, words: lessonWords(id, state, me, fmt, ranked), state, since: Date.now() });
  };

  const due = !lesson && (speaks || (p.on && !suitsChosen)) && !hold ? nextLesson(sceneWith()) : null;
  const begin = useEffectEvent((id: LessonId) => {
    if (fits(id, sceneWith())) say(id);
  });
  useEffect(() => {
    if (!due || !visible) return;
    const t = window.setTimeout(() => begin(due), (WAIT[due] ?? 0.5) * 1000);
    return () => window.clearTimeout(t);
  }, [due, visible]);

  /** Read, or "Weiter": the next thing follows at once when it belongs to the same moment. */
  const finish = () => {
    if (!lesson) return;
    if (lesson.id === 'suits') {
      // "Fertig" without a tap on a picture keeps what is on the table.
      chooseSuitColors(chosenSuitColors() ?? 'classic');
      setAnsweredIn(state.handId);
      return setLesson(null);
    }
    progress.explained(lesson.id);
    const next = speaks && !hold ? nextLesson(sceneWith([lesson.id])) : null;
    if (next && FOLLOWS.has(next)) say(next);
    else setLesson(null);
  };
  const done = useEffectEvent(finish);
  const current = lesson?.id;
  const since = lesson?.since;
  const patience = !lesson || lesson.id === 'farewell' || lesson.id === 'suits' ? null : readingTime(lesson.words);
  useEffect(() => {
    if (patience === null || !visible) return;
    const t = window.setTimeout(() => done(), patience);
    return () => window.clearTimeout(t);
  }, [current, since, patience, visible]);

  /** The player acted, the hand moved on, or a menu opened: he stops in the middle of it. */
  const stop = useEffectEvent(() => {
    if (!lesson) return;
    // The way to the next table is shown after every further hand of the intro round.
    // An unanswered question comes back.
    if (lesson.id !== 'late' && lesson.id !== 'farewell' && lesson.id !== 'suits' && Date.now() - lesson.since >= TAKEN_IN) progress.explained(lesson.id);
    setLesson(null);
  });
  const over = !!lesson && (hold || !fits(lesson.id, sceneWith()));
  useEffect(() => {
    if (over) stop();
  }, [over]);

  // The clock decided for the player: he is sorry, and explains the same thing again on the next turn.
  const running = useRef<LessonId | null>(null);
  useEffect(() => {
    if (current && isTurnLesson(current)) running.current = current;
  }, [current]);
  const timedOut = me?.lastActionLabel?.endsWith('(Zeit)') ? `${state.handId}:${me.lastActionLabel}:${state.street}` : null;
  const sorry = useEffectEvent(() => {
    if (!speaks || hold || answeredIn === state.handId) return;
    if (running.current) progress.forget([running.current]);
    say('late');
  });
  useEffect(() => {
    if (timedOut) sorry();
  }, [timedOut]);

  return {
    lesson,
    on: p.on,
    next: finish,
    /** "Hab ich verstanden": from now on he only comes when he is tapped. */
    understood: () => {
      progress.understood();
      say('here');
    },
  };
}

/** Counts every hand the player was dealt into, once, when it is over. */
export function useHandCount(state: PublicTableState | null, me: PublicSeatState | null): void {
  const dealtIn = useRef<string | null>(null);
  const playing = state && isPlaying(state) ? state.handId : null;
  const holding = playing !== null && !!me?.hasCards;
  useEffect(() => {
    if (state && dealtIn.current && dealtIn.current !== playing) {
      dealtIn.current = null;
      progress.handPlayed();
    }
    if (holding) dealtIn.current = playing;
  }, [state, holding, playing]);
}
