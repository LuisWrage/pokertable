/** Floppy's answer to "War mein Call richtig?": how often it wins, and how often it has to for that price. */
import { chanceOfHands, chanceOnRiver } from '../../shared/replay/chance';
import type { LostCall } from '../../shared/replay/lostCall';

export const CALL_QUESTION = 'War mein Call richtig?';

/** So close to the price nobody can say. */
const CLOSE = 3;
/** From this price on the bet was about as big as the pot before it: with it most players hold more than any pair. */
const BIG_BET = 30;

/**
 * Before the river the cards that were shown decide how often the call would still have won. On the river that is
 * known afterwards and says nothing: there the hands somebody bets like that count.
 */
export function callTip({ hole, board, others, need }: LostCall): { title: string; text: string } {
  const river = board.length === 5;
  const big = need >= BIG_BET;
  const wins = Math.round(river ? chanceOnRiver(hole, board, big ? 'topPair' : 'anyPair') : chanceOfHands(hole, board, others.map((o) => o.hole)));
  const price = Math.ceil(need);
  const right = wins >= price;
  const title = Math.abs(wins - need) < CLOSE ? 'Das war ganz knapp.' : right ? 'Ja, dein Call war richtig.' : 'Nein, der Call war zu teuer.';
  const first = river
    ? `${big ? 'Wer so viel setzt, hat meist mindestens das höchste Paar' : 'Wer so wenig setzt, hat oft nur irgendein Paar'}. Davon schlägst du ${wins} von 100 Händen,`
    : `Gegen ${others.length === 1 ? `die Karten von ${others[0].name}` : 'diese Karten'} gewinnst du von dort aus ${wins} von 100 Mal.`;
  const second = right ? `ür diesen Preis reichen schon ${price}.` : `ür diesen Preis brauchst du ${price}.`;
  return { title, text: `${first} ${river ? 'f' : 'F'}${second}` };
}
