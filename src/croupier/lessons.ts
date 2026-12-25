import { computeActionOptions, isHandLive } from '../components/common/game';
import type { PublicSeatState, PublicTableState } from '../../shared/types/protocol';

/** What the croupier explains on his own, one thing at a time, at the moment it happens at the table. */
export type LessonId = 'hello' | 'suits' | 'blind' | 'cards' | 'fold' | 'call' | 'check' | 'raise' | 'alone' | 'win' | 'here' | 'farewell' | 'late';

export interface Scene {
  state: PublicTableState;
  me: PublicSeatState | null;
  seen: ReadonlySet<LessonId>;
  /** He explains the game. To everybody else he only puts the question about the card colours, once. */
  learning: boolean;
  /** The intro round has done its work and the hand is over. */
  finished: boolean;
}

/** Lessons that stand at an action button. */
const TURN_LESSONS = ['fold', 'call', 'check', 'raise'] as const;
export const isTurnLesson = (id: LessonId): boolean => (TURN_LESSONS as readonly LessonId[]).includes(id);

/** Cards are being played. Won without a showdown, the street stays where it was; only the log says that it is over. */
export const isPlaying = (state: PublicTableState): boolean => isHandLive(state) && state.lastHandLog?.handId !== state.handId;

/** The pot has just been won: at a showdown, or because everybody else stepped out. */
const won = ({ state }: Scene, showdown: boolean): boolean =>
  (state.street === 'showdown') === showdown && state.lastHandLog?.handId === state.handId && state.lastHandLog.winners.some((w) => w.amount > 0);

/** The lesson can be given right now. */
export function fits(id: LessonId, scene: Scene): boolean {
  const { state, me } = scene;
  if (!me) return false;
  const live = isPlaying(state);
  const opts = computeActionOptions(state, me);
  const holding = live && me.status !== 'folded' && (me.holeCards?.length ?? 0) > 0;
  switch (id) {
    case 'hello': return holding;
    // A question, not an explanation: it steps back while the clock of the player runs.
    case 'suits': return !(opts.isMyTurn && state.turnDeadlineTs !== null);
    case 'blind': return live && state.street === 'preflop' && (state.seats[state.bbSeatIndex]?.currentBet ?? 0) > 0;
    case 'cards': return holding;
    case 'fold': return opts.isMyTurn;
    case 'call': return opts.isMyTurn && !opts.canCheck;
    case 'check': return opts.isMyTurn && opts.canCheck;
    case 'raise': return opts.isMyTurn && opts.canRaise;
    case 'alone': return won(scene, false);
    case 'win': return won(scene, true);
    case 'here': return true;
    case 'farewell': return scene.finished;
    case 'late': return !opts.isMyTurn;
  }
}

/** The next thing worth explaining, or null. With a clock running the own turn comes before everything but the greeting. */
export function nextLesson(scene: Scene): LessonId | null {
  const { state, me, seen } = scene;
  // Somebody who knows the game is asked between two hands or after a fold, not over the own cards.
  if (!scene.learning) return !seen.has('suits') && !(isPlaying(state) && me?.hasCards) && fits('suits', scene) ? 'suits' : null;
  const table: LessonId[] = ['blind', 'cards'];
  const turn: LessonId[] = [...TURN_LESSONS];
  const middle = state.turnDeadlineTs === null ? [...table, ...turn] : [...turn, ...table];
  const order: LessonId[] = scene.finished ? ['farewell'] : ['hello', 'suits', ...middle, 'alone', 'win', 'here'];
  if (!scene.finished && !seen.has('hello') && !fits('hello', scene)) return null;
  const next = order.find((id) => !seen.has(id) && fits(id, scene)) ?? null;
  // "Ich bin immer hier" closes the first hand, not a turn.
  return next === 'here' && (!seen.has('win') || computeActionOptions(state, scene.me).isMyTurn) ? null : next;
}
