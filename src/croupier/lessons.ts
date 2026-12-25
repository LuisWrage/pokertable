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
  /** The very first hand: only the own cards and the way out or along. The blinds and raising follow in the second. */
  firstHand: boolean;
  /** The intro round has done its work and the hand is over. */
  finished: boolean;
  /** The player has just answered his question and wants to play: he says nothing more in this hand. */
  quiet: boolean;
}

/** Lessons that stand at an action button. */
const TURN_LESSONS = ['fold', 'call', 'check', 'raise'] as const;
export const isTurnLesson = (id: LessonId): boolean => (TURN_LESSONS as readonly LessonId[]).includes(id);

/** Cards are being played. Won without a showdown, the street stays where it was; only the log says that it is over. */
export const isPlaying = (state: PublicTableState): boolean => isHandLive(state) && state.lastHandLog?.handId !== state.handId;

/** No cards are out, or the winner of the hand is known: a showdown in which cards are still turned over is neither. */
const isBetweenHands = (state: PublicTableState): boolean => state.street === 'waiting' || state.lastHandLog?.handId === state.handId;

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
    // A question, not an explanation: it steps back when the player has to act.
    case 'suits': return !opts.isMyTurn;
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

const SECOND_HAND: ReadonlySet<LessonId> = new Set(['blind', 'raise']);

/** The next thing worth explaining, or null. With a clock running the own turn comes before everything but the greeting. */
export function nextLesson(scene: Scene): LessonId | null {
  const { state, me, seen } = scene;
  if (scene.finished && scene.learning) return seen.has('farewell') ? null : 'farewell';
  if (scene.quiet) return null;
  // Asked between two hands or after a fold, not over the own cards, and after everything that belongs to the moment.
  const question = !seen.has('suits') && (isBetweenHands(state) || !me?.hasCards) && fits('suits', scene) ? 'suits' : null;
  if (!scene.learning) return question;
  const table: LessonId[] = ['blind', 'cards'];
  const turn: LessonId[] = [...TURN_LESSONS];
  const middle = state.turnDeadlineTs === null ? [...table, ...turn] : [...turn, ...table];
  const order = (['hello', ...middle, 'alone', 'win', 'here'] as LessonId[]).filter((id) => !scene.firstHand || !SECOND_HAND.has(id));
  if (!seen.has('hello') && !fits('hello', scene)) return null;
  const next = order.find((id) => !seen.has(id) && fits(id, scene)) ?? null;
  // "Ich bin immer hier" closes the first hand, not a turn.
  const early = next === 'here' && (!seen.has('win') || computeActionOptions(state, scene.me).isMyTurn);
  return next && !early ? next : question;
}
