import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence } from 'framer-motion';
import { CROUPIER_NAME } from '../../croupier/name';
import { midX, midY, roomForNote, standAtButton, standAtRest, standBehindCards, standInFront, standWithQuestion, type Box, type NotePlace, type Screen, type Stand } from '../../croupier/places';
import { HERO_CARDS, actionButtons, findThing, readScreen, restingBox, thingAt, winningCards, type Pointed } from '../../croupier/screen';
import { createStage, loadFigure, type Stage } from '../../croupier/stage';
import { useLessons, type Lesson } from '../../croupier/useLessons';
import { ASK, ASK_SHORT, topicWords, type Topic, type Words } from '../../croupier/lessonWords';
import { CALL_QUESTION, callTip } from '../../replay/callTip';
import { useDialog } from '../../hooks/useDialog';
import { useKeptFocus } from '../../hooks/useKeptFocus';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import type { LostCall } from '../../../shared/replay/lostCall';
import type { CardCode, PublicSeatState, PublicTableState } from '../../../shared/types/protocol';
import type { TableLayoutMode } from '../../utils/actionSession';
import SuitColorChoice from '../common/SuitColorChoice';
import { germanCardName } from '../hud/handReadoutText';
import Button from '../ui/Button';
import Note from './Note';

export interface CroupierProps {
  state: PublicTableState;
  me: PublicSeatState;
  fmt: (n: number) => string;
  layout: TableLayoutMode;
  /** The intro round of a new player, and whether they came from the ranked lobby. */
  intro: boolean;
  ranked: boolean;
  /** Something else lies where he stands: he steps out until it is gone. */
  away: boolean;
  /** Upright phone: how much room the table has made for him (px, MobilePortraitTable). 0: none. */
  room: number;
  onRoom: (room: number) => void;
  /** After the last intro hand. */
  onNextTable: () => void;
  /** The hand that has just ended, when this player lost it after a call. */
  lostCall: LostCall | null;
  /** The player has a question: what there is to ask about is fetched. */
  onAsk: () => void;
}

interface Scene {
  stand: Stand;
  dim: number;
  soft: Box[];
  buttons: Element[];
}

const covers = (note: NotePlace, box: Box): boolean =>
  box.right > note.left && box.left < note.left + note.width && (note.grows === 'up' ? box.bottom > note.edge - 130 && box.top < note.edge : box.top < note.edge + 130 && box.bottom > note.edge);

function sceneForLesson(lesson: Lesson, screen: Screen): Scene {
  const boxes = (topic: Topic): Pointed | null => findThing(topic);
  const cards = screen.cards ? [screen.cards] : [];
  switch (lesson.id) {
    case 'hello': {
      const stand = standBehindCards(screen, 'rest') ?? standInFront(screen, 'rest');
      return { stand: { ...stand, gesture: { pose: 'wave', seconds: 2.3 } }, dim: 0.42, soft: cards, buttons: [] };
    }
    case 'suits': return { stand: standWithQuestion(screen, 'rest'), dim: 0.42, soft: cards, buttons: [] };
    case 'blind': {
      const bet = boxes({ is: 'bet', seat: lesson.state.bbSeatIndex });
      const lit = bet ? bet.elements.map(restingBox) : [];
      const behind = standBehindCards(screen, 'rest');
      const stand = behind?.note && !lit.some((b) => covers(behind.note!, b)) ? behind : standInFront(screen, 'rest');
      const target = lit[0];
      return { stand: { ...stand, pose: target ? (midX(target) < stand.x ? 'lookL' : 'lookR') : 'rest' }, dim: 0.55, soft: lit, buttons: [] };
    }
    case 'cards': {
      const stand = lesson.state.board.length ? null : standBehindCards(screen, 'down');
      return { stand: stand ?? standInFront(screen, 'lookL'), dim: 0.55, soft: cards, buttons: [] };
    }
    case 'fold':
    case 'call':
    case 'check':
    case 'raise': {
      const thing = boxes({ is: lesson.id });
      const button = thing?.elements[0];
      if (!button) return { stand: standInFront(screen, 'rest'), dim: 0.3, soft: [], buttons: [] };
      return { stand: standAtButton(screen, restingBox(button)), dim: 0.5, soft: [], buttons: thing.elements };
    }
    case 'alone': {
      const winner = lesson.state.lastHandLog?.winners.find((w) => w.amount > 0)?.playerId;
      const seat = lesson.state.seats.find((s) => s?.playerId === winner);
      const lit = seat ? boxes({ is: 'seat', seat: seat.seatIndex })?.elements.map(restingBox) ?? [] : [];
      return { stand: { ...standInFront(screen, 'rest'), gesture: { pose: 'nod', seconds: 0.7 } }, dim: 0.4, soft: lit, buttons: [] };
    }
    case 'win': {
      const winning = winningCards().map(restingBox);
      return { stand: { ...standInFront(screen, 'rest'), gesture: { pose: 'joy', seconds: 1.7 } }, dim: 0.4, soft: winning, buttons: [] };
    }
    case 'here': return { stand: { ...standInFront(screen, 'rest'), gesture: { pose: 'nod', seconds: 0.7 } }, dim: 0.36, soft: [], buttons: [] };
    case 'farewell': return { stand: { ...standInFront(screen, 'rest'), gesture: { pose: 'wave', seconds: 2.6 } }, dim: 0.42, soft: [], buttons: [] };
    case 'late': return { stand: standInFront(screen, 'oops'), dim: 0.36, soft: [], buttons: [] };
  }
}

/** These cards, wherever they lie open on the table: a card is found by its name. */
function onTable(codes: CardCode[]): Box[] {
  const names = new Set(codes.map(germanCardName));
  return [...document.querySelectorAll<HTMLImageElement>('.kyoto-pcard img[alt]')]
    .filter((face) => names.has(face.alt) && (face.checkVisibility?.({ opacityProperty: true, visibilityProperty: true }) ?? true))
    .map((face) => restingBox(face.closest('.kyoto-pcard')!));
}

/** `meant`: the cards he speaks about. */
function sceneForQuestion(topic: Topic | null, screen: Screen, meant: Box[]): Scene {
  const thing = topic && findThing(topic);
  if (!thing) return { stand: standInFront(screen, 'ask'), dim: 0.42, soft: meant, buttons: actionButtons() };
  const boxes = thing.elements.map(restingBox);
  if (thing.button && screen.layout !== 'desktop') return { stand: standAtButton(screen, boxes[0]), dim: 0.5, soft: [], buttons: thing.elements };
  if (thing.button) return { stand: screen.dock ? standAtButton(screen, boxes[0]) : standInFront(screen, 'right'), dim: 0.5, soft: [], buttons: thing.elements };
  const stand = standInFront(screen, 'rest');
  const target = boxes[0];
  const pose = midY(target) > stand.y - stand.tall * 0.7 ? 'down' : midX(target) < stand.x ? 'lookL' : 'lookR';
  return { stand: { ...stand, pose }, dim: 0.52, soft: boxes, buttons: [] };
}

/**
 * Floppy, the little croupier. While somebody is new he explains the game by himself, each thing when it happens.
 * Otherwise he stands small beside the own seat: a tap, and he asks what the player wants to know. While he is
 * asked, a tap on the table only explains and never plays; the clock runs on.
 */
export default function Croupier({ state, me, fmt, layout, intro, ranked, away, room, onRoom, onNextTable, lostCall, onAsk }: CroupierProps) {
  const calm = useReducedMotion();
  const figure = useRef<HTMLCanvasElement>(null);
  const shadeA = useRef<HTMLCanvasElement>(null);
  const shadeB = useRef<HTMLCanvasElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const stage = useRef<Stage | null>(null);
  const [ready, setReady] = useState(false);
  const [asking, setAsking] = useState(false);
  const [topic, setTopic] = useState<Topic | null>(null);
  /** What he said about the last call. */
  const [tip, setTip] = useState<Words | null>(null);
  const { lesson, on, next, understood } = useLessons({ state, me, fmt, intro, ranked, hold: away || asking || !ready });
  const speaking = (asking || !!lesson) && !away;

  useEffect(() => {
    if (!figure.current || !shadeA.current || !shadeB.current) return;
    const made = createStage({ figure: figure.current, shades: [shadeA.current, shadeB.current], cover: () => [...document.querySelectorAll(HERO_CARDS)], calm });
    stage.current = made;
    let here = true;
    void loadFigure().then(() => here && setReady(true), () => {});
    return () => {
      here = false;
      made.destroy();
      stage.current = null;
      setReady(false);
    };
  }, [calm]);
  // The player stood up, or he broke: the table goes back to its place.
  useEffect(() => () => onRoom(0), [onRoom]);

  // ---- where he stands, and what is lit: worked out from the page after every change on it ----
  const [rest, setRest] = useState<Stand | null>(null);
  const [note, setNote] = useState<{ place: NotePlace; sheet: number; delay: number } | null>(null);
  const [high, setHigh] = useState(0);
  const [resized, setResized] = useState(0);
  useEffect(() => {
    const onResize = () => setResized((n) => n + 1);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  const subject = asking ? `ask:${topic ? JSON.stringify(topic) : tip ? 'tip' : ''}` : lesson ? `${lesson.id}:${lesson.since}` : 'rest';
  const shownSubject = useRef('');
  const arrange = useEffectEvent(() => {
    const s = stage.current;
    if (!s || !ready) return;
    const screen = readScreen(layout);
    const atRest = standAtRest(screen);
    if (!rest || rest.x !== atRest.x || rest.y !== atRest.y || rest.tall !== atRest.tall) setRest(atRest);
    if (away || !on) {
      s.leave();
      s.light(0, [], []);
      onRoom(0);
      setNote(null);
      setHigh(0);
      shownSubject.current = '';
      return;
    }
    if (!speaking) {
      s.go(atRest);
      s.light(0, [], []);
      onRoom(0);
      setNote(null);
      setHigh(0);
      shownSubject.current = subject;
      return;
    }
    // Before the river he counts against the cards that were shown, on the river against every hand.
    const told = tip && lostCall && [...lostCall.hole, ...(lostCall.board.length < 5 ? lostCall.others.flatMap((o) => o.hole) : [])];
    const scene = asking ? sceneForQuestion(topic, screen, told ? onTable(told) : screen.cards ? [screen.cards] : []) : sceneForLesson(lesson!, screen);
    // The table moves first; the next pass works with the room it leaves. While he speaks it only ever gives more, so it
    // does not breathe with every sentence. A note high above the own stool needs none.
    const inFront = layout === 'portrait' && !scene.stand.behind && scene.stand.note?.from !== 'below';
    const needed = inFront ? Math.max(room, roomForNote(screen, scene.stand.note!, high)) : 0;
    if (needed !== room) return onRoom(needed);
    const fresh = shownSubject.current !== subject;
    shownSubject.current = subject;
    const seconds = s.go(scene.stand);
    s.light(scene.dim, scene.soft, scene.buttons);
    const place = scene.stand.note!;
    setNote((old) => {
      if (old && !fresh && old.place.left === place.left && old.place.edge === place.edge && old.place.width === place.width) return old;
      const near = old && old.place.from === place.from && Math.abs(old.place.left - place.left) < 100 && old.place.grows === place.grows && Math.abs(old.place.edge - place.edge) < 60;
      return { place, sheet: near ? old.sheet : (old?.sheet ?? 0) + 1, delay: seconds };
    });
  });
  useLayoutEffect(() => {
    arrange();
  }, [subject, state, me, layout, away, on, ready, room, high, resized, speaking]);

  // ---- asking ----
  const ask = () => {
    setTopic(null);
    setTip(null);
    setAsking(true);
    onAsk();
  };
  const stopAsking = useCallback(() => {
    setAsking(false);
    setTopic(null);
    setTip(null);
  }, []);
  useEffect(() => {
    if (away) stopAsking();
  }, [away, stopAsking]);
  // The thing he talked about is gone (the turn is over): he asks again.
  useEffect(() => {
    if (topic && !findThing(topic)) setTopic(null);
  }, [topic, state]);
  useDialog(panel, asking, stopAsking);
  useKeptFocus(panel);

  const words: Words | null = useMemo(
    () => (asking ? (topic ? topicWords(topic, state, me, fmt) : tip ?? (lostCall ? ASK_SHORT : ASK)) : lesson?.words ?? null),
    [asking, topic, tip, lostCall, state, me, fmt, lesson],
  );
  const farewell = !asking && lesson?.id === 'farewell';
  const choosing = !asking && lesson?.id === 'suits';
  const asksCall = asking && !topic && !tip && lostCall;
  const plain = asking || choosing || lesson?.id === 'here' || lesson?.id === 'late' || farewell;

  // The button goes with its question: the keyboard stays on the note.
  const answerCall = () => {
    setTip(callTip(lostCall!));
    panel.current?.focus({ preventScroll: true });
  };
  const paper = words && note && speaking && (
    <Note key={note.sheet} words={words} place={note.place} delay={note.delay} calm={calm} more={choosing && <SuitColorChoice />} onHigh={setHigh}>
      {asksCall && (
        <Button size="s" className="croupier-question" data-qa="croupier-call" onClick={answerCall}>
          {CALL_QUESTION}
        </Button>
      )}
      {plain ? (
        <Button
          kind={farewell ? 'main' : asksCall ? 'quiet' : 'side'}
          size="s"
          className="croupier-done"
          data-qa="croupier-done"
          onClick={asking ? stopAsking : farewell ? onNextTable : next}
        >
          {asking || choosing ? 'Fertig' : farewell ? (ranked ? 'Zur Lobby' : 'Nächster Tisch') : 'Alles klar'}
        </Button>
      ) : (
        <>
          <Button kind="text" size="s" className="croupier-enough" data-qa="croupier-understood" onClick={understood}>Hab ich verstanden</Button>
          <Button size="s" className="croupier-next" data-qa="croupier-next" onClick={next}>Weiter</Button>
        </>
      )}
    </Note>
  );

  return (
    <div className="croupier" data-qa="croupier" data-says={asking ? 'ask' : lesson?.id ?? ''}>
      <canvas ref={shadeA} className="croupier-shade" aria-hidden />
      <canvas ref={shadeB} className="croupier-shade" aria-hidden />
      {asking && (
        <div
          className="croupier-table"
          aria-hidden
          data-qa="croupier-table"
          onClick={(e) => {
            const thing = thingAt(e.clientX, e.clientY);
            if (thing) setTopic(thing.topic);
            else stopAsking();
          }}
        />
      )}
      {on && !away && rest && (
        <button
          type="button"
          className="croupier-tap"
          data-qa="croupier-tap"
          aria-label={`${CROUPIER_NAME} fragen`}
          style={{ left: rest.x - rest.tall * 0.5, top: rest.y - rest.tall, width: rest.tall, height: rest.tall, pointerEvents: asking ? 'none' : undefined }}
          onClick={ask}
        />
      )}
      <canvas ref={figure} className="croupier-figure" data-qa="croupier-figure" aria-hidden />
      <div ref={panel} className="croupier-says" tabIndex={-1} {...(asking ? { role: 'dialog', 'aria-modal': true, 'aria-label': words?.title ?? ASK.title } : { role: 'status' })}>
        <AnimatePresence>{paper}</AnimatePresence>
      </div>
    </div>
  );
}
