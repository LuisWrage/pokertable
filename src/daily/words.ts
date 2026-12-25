/** The hand of the day in words: what the other player does, the question, and why the answer is right. */
import type { DailyAnswer, DailySpot, DailyStanding } from '../../shared/daily/dailySpot';
import type { RangeId } from '../../shared/daily/ranges';
import { fmtInt } from '../../shared/utils/format';

export const ANSWERS: Record<DailyAnswer, string> = { fold: 'Fold', call: 'Call', check: 'Check', bet: 'Bet' };

/** Never torn apart at the end of a line (word joiner after the hyphen). */
const ALL_IN = 'All-\u2060In';
const HOLDS: Record<RangeId, string> = {
  pairOrAce: 'mit jedem Paar und jedem Ass',
  broadway: 'mit zwei Karten ab der Zehn',
  strong: 'nur mit einem Paar ab Achten, Ass-König oder Ass-Dame',
  premium: 'nur mit einem Paar ab Damen oder Ass-König',
  topPair: 'mit dem höchsten Paar oder etwas Besserem',
  twoPair: 'nur mit zwei Paaren oder etwas Besserem',
  anyPair: 'mit jedem Paar',
};

function questionOf(s: DailySpot): string {
  switch (s.kind) {
    case 'draw': return `${s.villain} geht ${ALL_IN}, hier ${HOLDS[s.range!]}.`;
    case 'shove': return `${s.villain} geht mit ${s.size} Big Blinds ${ALL_IN}, ${HOLDS[s.range!]}.`;
    case 'catch': return `${s.villain} setzt ${fmtInt(s.price)} und blufft hier in ${s.have / 10} von 10 Fällen. Du schlägst nur einen Bluff.`;
    case 'value': return `${s.villain} checkt. Wenn du setzt, geht ${s.villain} ${HOLDS[s.range!]} mit.`;
  }
}

function whyOf(s: DailySpot): string {
  const yes = s.best === s.options[1];
  if (s.kind === 'value') return `Wenn ${s.villain} mitgeht, gewinnst du${yes ? '' : ' nur'} ${s.have} von 100 Mal.`;
  const wins = s.kind === 'catch' ? `${yes ? '' : 'Nur '}${s.have} von 100 Mal ist es ein Bluff.` : `Du gewinnst${yes ? '' : ' nur'} ${s.have} von 100 Mal.`;
  const need = Math.ceil(s.need);
  return `${wins} ${yes ? `Für diesen Preis reichen schon ${need}.` : `Für diesen Preis brauchst du ${need}.`}`;
}

export function dailyWords(s: DailySpot, chosen: DailyAnswer): { question: string; title: string; why: string } {
  return { question: questionOf(s), title: chosen === s.best ? `Richtig, ${ANSWERS[s.best]}.` : `Besser wäre ${ANSWERS[s.best]}.`, why: whyOf(s) };
}

/** So many answers it takes before a share of everybody says something. */
const ENOUGH = 20;

/** How the others did; without anybody to tell about, when the next hand comes. */
export function othersLine({ all, friends }: Pick<DailyStanding, 'all' | 'friends'>): string {
  if (friends?.of) {
    const { right, of } = friends;
    return of === 1 ? `Ein Freund hat auch geantwortet, ${right ? 'richtig' : 'falsch'}.` : `${right} von ${of} deiner Freunde ${right === 1 ? 'lag' : 'lagen'} richtig.`;
  }
  if (all && all.of >= ENOUGH) return `${Math.round((100 * all.right) / all.of)} % aller Spieler lagen richtig.`;
  return 'Morgen kommt die nächste Hand.';
}
