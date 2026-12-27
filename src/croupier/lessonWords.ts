import { computeActionOptions, isHandLive } from '../components/common/game';
import { germanHandText } from '../components/hud/handReadoutText';
import { germanHandLabel } from '../../shared/utils/handNames';
import type { PublicSeatState, PublicTableState } from '../../shared/types/protocol';
import { getHeroHandHighlight } from '../../shared/utils/handHighlight';
import { winnersTie } from '../utils/winnerLine';
import type { LessonId } from './lessons';
import { CROUPIER_NAME } from './name';

/** Everything the croupier says: a title and one or two short sentences, fitting what lies on the table. */
export interface Words {
  title: string;
  text: string;
}

/** Things a player can point at while he is asked. */
export type Topic =
  | { is: 'fold' | 'check' | 'call' | 'raise' | 'amount' | 'checkfold' | 'autocheck' | 'cards' | 'hand' | 'board' | 'pot' | 'dealer' | 'blinds' }
  | { is: 'bet' | 'seat' | 'backs'; seat: number };

type Fmt = (n: number) => string;

const HAND_IS: Record<string, string> = {
  'High Card': 'Niemand hatte ein Paar, also zählt die höchste Karte.',
  Pair: 'Zwei gleiche Karten.',
  'One Pair': 'Zwei gleiche Karten.',
  'Two Pair': 'Zweimal zwei gleiche Karten.',
  'Three of a Kind': 'Drei gleiche Karten.',
  Straight: 'Fünf Karten in einer Reihe.',
  Flush: 'Fünf Karten mit demselben Zeichen.',
  'Full House': 'Drei gleiche und noch zwei gleiche Karten.',
  'Four of a Kind': 'Vier gleiche Karten.',
  'Straight Flush': 'Fünf Karten in einer Reihe, alle mit demselben Zeichen.',
  'Royal Flush': 'Die höchste Reihe mit nur einem Zeichen. Besser geht es nicht.',
};

function foldWords(state: PublicTableState, me: PublicSeatState): Words {
  const free = computeActionOptions(state, me).canCheck;
  return { title: 'Fold', text: free ? 'Du steigst aus. Hier unnötig, denn du kannst kostenlos checken.' : 'Du wirfst deine Karten weg und bist für diese Hand raus.' };
}

function checkWords(state: PublicTableState, me: PublicSeatState): Words {
  const ownBlind = state.street === 'preflop' && me.currentBet > 0;
  return { title: 'Check', text: ownBlind ? 'Dein Einsatz liegt schon. Du gibst kostenlos weiter.' : 'Niemand hat gesetzt. Du gibst kostenlos weiter.' };
}

function callWords(state: PublicTableState, me: PublicSeatState, fmt: Fmt): Words {
  const { callAmount, callIsAllIn } = computeActionOptions(state, me);
  if (callIsAllIn) return { title: 'All-In', text: `Du gehst mit allem mit, was du hast, das sind ${fmt(callAmount)}. Mehr kannst du nicht verlieren.` };
  const more = `${me.currentBet > 0 ? 'noch ' : ''}${fmt(callAmount)}`;
  const top = state.currentHighBet;
  const who = state.seats.find((s) => s && s.seatIndex !== me.seatIndex && s.currentBet === top);
  if (state.street === 'preflop' && top === state.config.bigBlind) return { title: 'Call', text: `Der Big Blind liegt bei ${fmt(top)}. Gehst du mit, zahlst du ${more}.` };
  if (!who) return { title: 'Call', text: `Gehst du mit, zahlst du ${more}.` };
  const did = who.lastActionLabel?.startsWith('Bet') ? `${who.name} hat ${fmt(top)} gesetzt.` : `${who.name} hat auf ${fmt(top)} erhöht.`;
  return { title: 'Call', text: `${did} Gehst du mit, zahlst du ${more}.` };
}

function raiseWords(state: PublicTableState, me: PublicSeatState): Words {
  return computeActionOptions(state, me).aggressiveKind === 'bet'
    ? { title: 'Bet', text: 'Du setzt Chips. Die anderen müssen mitgehen oder aussteigen.' }
    : { title: 'Raise', text: 'Du erhöhst. Die anderen müssen mitgehen oder aussteigen.' };
}

function blindWords(state: PublicTableState, me: PublicSeatState | null): Words {
  const payer = state.seats[state.bbSeatIndex];
  const who = !payer ? '' : payer.seatIndex === me?.seatIndex ? ' Diesmal zahlst du ihn.' : ` Diesmal zahlt ihn ${payer.name}.`;
  return { title: 'Big Blind', text: `Der Pflichteinsatz zum Start.${who}` };
}

/** "Paar Siebenen", "Flush, Ass hoch"; null before two cards are known. */
function ownHand(state: PublicTableState, me: PublicSeatState): string | null {
  const best = me.holeCards && me.holeCards.length === 2 ? getHeroHandHighlight(me.holeCards, state.board) : null;
  if (!best) return null;
  const { label, detail } = germanHandText(best);
  return !detail ? label : ['Paar', 'Drilling', 'Vierling'].includes(label) ? `${label} ${detail}` : `${label}, ${detail}`;
}

function cardWords(state: PublicTableState, me: PublicSeatState): Words {
  const hand = ownHand(state, me);
  const pair = hand?.startsWith('Paar') && state.board.length === 0;
  if (pair) return { title: 'Deine zwei Karten', text: `Nur du siehst sie. Du hast schon ein ${hand}.` };
  if (hand && state.board.length > 0) return { title: 'Deine zwei Karten', text: `Zusammen mit den Karten in der Mitte hast du gerade: ${hand}.` };
  return { title: 'Deine zwei Karten', text: 'Nur du siehst sie. Zusammen mit den Karten in der Mitte ergeben sie deine Hand.' };
}

function winWords(state: PublicTableState, me: PublicSeatState | null): Words {
  const log = state.lastHandLog;
  const winners = log?.winners.filter((w) => w.amount > 0) ?? [];
  const first = winners.find((w) => w.playerId === me?.playerId) ?? winners[0];
  if (!log || !first) return { title: 'Pot', text: 'Die beste Hand bekommt alle Chips aus der Mitte.' };
  const mine = first.playerId === me?.playerId;
  if (winnersTie(log, [...new Set(winners.map((w) => w.playerId))])) return { title: 'Geteilter Pot', text: 'Die Hände sind gleich gut. Der Pot wird geteilt.' };
  if (!first.handName) {
    return mine
      ? { title: 'Der Pot gehört dir', text: 'Alle anderen sind ausgestiegen. Deine Karten musst du nicht zeigen.' }
      : { title: `Der Pot geht an ${first.name}`, text: 'Alle anderen sind ausgestiegen. Dann gewinnt man auch ohne die beste Hand.' };
  }
  const what = HAND_IS[first.handName] ?? '';
  return { title: germanHandLabel(first.handName), text: `${what} ${mine ? 'Das ist die beste Hand, der Pot gehört dir.' : `Das ist die beste Hand, der Pot geht an ${first.name}.`}`.trim() };
}

export function lessonWords(id: LessonId, state: PublicTableState, me: PublicSeatState, fmt: Fmt, ranked: boolean): Words {
  switch (id) {
    case 'hello': return {
      title: `Ich bin ${CROUPIER_NAME}`,
      text: ranked ? 'Hallo, deine ersten Hände spielst du zum Üben. Sie zählen noch nicht für die Ranking Points.' : 'Hallo, ich begleite dich durch deine ersten Hände.',
    };
    case 'suits': return { title: 'Wähle deine Karten', text: 'Tipp auf ein Bild. Du kannst es jederzeit wieder ändern.' };
    case 'blind': return blindWords(state, me);
    case 'cards': return cardWords(state, me);
    case 'fold': return foldWords(state, me);
    case 'call': return callWords(state, me, fmt);
    case 'check': return checkWords(state, me);
    case 'raise': return raiseWords(state, me);
    case 'alone':
    case 'win': return winWords(state, me);
    case 'here': return { title: 'Ich bin immer hier', text: 'Tipp mich an, wenn du etwas wissen willst.' };
    case 'farewell': return { title: 'Du kannst das jetzt', text: 'Am nächsten Tisch läuft auch für dich die Uhr. Ich bin immer hier, wenn du mich brauchst.' };
    case 'late': return { title: 'Oh nein, die Zeit war um', text: 'Beim nächsten Zug erkläre ich dir weiter.' };
  }
}

/** The same with a question about the last call under it: one line less, so the note stays off the own stool. */
export const ASK_SHORT: Words = { title: 'Was möchtest du wissen?', text: 'Tipp auf etwas am Tisch.' };
export const ASK: Words = { title: 'Was möchtest du wissen?', text: 'Tipp auf etwas am Tisch. Ich erkläre es dir nur.' };

const BOARD: Record<number, Words> = {
  0: { title: 'Die Mitte', text: 'Hier liegen gleich bis zu fünf offene Karten. Alle dürfen sie benutzen.' },
  3: { title: 'Flop', text: 'Die ersten drei offenen Karten. Alle dürfen sie benutzen.' },
  4: { title: 'Turn', text: 'Die vierte offene Karte liegt. Eine kommt noch.' },
  5: { title: 'River', text: 'Alle fünf Karten liegen. Jetzt zählt, wer daraus die beste Hand macht.' },
};

export function topicWords(topic: Topic, state: PublicTableState, me: PublicSeatState, fmt: Fmt): Words {
  switch (topic.is) {
    case 'fold': return foldWords(state, me);
    case 'check': return checkWords(state, me);
    case 'call': return callWords(state, me, fmt);
    case 'raise': return raiseWords(state, me);
    case 'amount': return { title: 'Betrag', text: `Hier stellst du ein, wie hoch du gehst. Mindestens ${fmt(computeActionOptions(state, me).minTo)}.` };
    case 'checkfold': return { title: 'Check oder Fold', text: 'Vorab gewählt: Ist es kostenlos, gibst du weiter. Sonst steigst du aus.' };
    case 'autocheck': return { title: 'Auto-Check', text: 'Vorab gewählt: Du gibst kostenlos weiter, solange niemand setzt.' };
    case 'cards': return cardWords(state, me);
    case 'hand': return { title: 'Deine Hand', text: `Das ist gerade das Beste, was du hast: ${ownHand(state, me) ?? 'deine zwei Karten'}.` };
    case 'board': return BOARD[state.board.length] ?? BOARD[0];
    case 'pot': return { title: 'Pot', text: `Alle Einsätze dieser Hand, gerade ${fmt(state.potTotal)}. Wer gewinnt, bekommt sie.` };
    case 'dealer': return { title: 'Dealer-Button', text: 'Er wandert jede Hand einen Platz weiter. Die zwei Plätze danach zahlen die Blinds.' };
    case 'blinds': return { title: 'Small Blind und Big Blind', text: `Die zwei Pflichteinsätze jeder Hand, hier ${fmt(state.config.smallBlind)} und ${fmt(state.config.bigBlind)}.` };
    case 'bet': {
      const seat = state.seats[topic.seat];
      if (!seat) return ASK;
      if (state.street === 'preflop' && topic.seat === state.bbSeatIndex && seat.currentBet === state.config.bigBlind) return blindWords(state, me);
      return seat.seatIndex === me.seatIndex
        ? { title: 'Dein Einsatz', text: `So viel hast du in dieser Setzrunde gesetzt: ${fmt(seat.currentBet)}.` }
        : { title: `Einsatz von ${seat.name}`, text: `So viel liegt in dieser Setzrunde vor ${seat.name}: ${fmt(seat.currentBet)}.` };
    }
    case 'backs': {
      const seat = state.seats[topic.seat];
      return seat ? { title: `Karten von ${seat.name}`, text: 'Du siehst sie erst, wenn sie am Ende aufgedeckt werden.' } : ASK;
    }
    case 'seat': {
      const seat = state.seats[topic.seat];
      if (!seat) return ASK;
      if (seat.seatIndex === me.seatIndex) return { title: 'Dein Platz', text: `Unter deinem Namen stehen deine Chips. Du hast noch ${fmt(seat.stack)}.` };
      if (isHandLive(state) && seat.status === 'folded') return { title: seat.name, text: `Ist in dieser Hand ausgestiegen. Übrige Chips: ${fmt(seat.stack)}.` };
      return { title: seat.name, text: `Unter dem Namen stehen die Chips, gerade ${fmt(seat.stack)}. Der gelbe Ring zeigt, wer am Zug ist.` };
    }
  }
}
