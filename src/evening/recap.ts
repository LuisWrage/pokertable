/** A private round in words: who took it, how long it went, what is worth telling. Pure, so it is testable. */
import type { CardCode, LedgerEntry, PublicTableState } from '../../shared/types/protocol';
import { standingOf, winnerOf } from '../tournament/standing';
import { fmtInt } from '../../shared/utils/format';
import { handInSentence } from '../../shared/utils/handNames';

/** Fewer hands are no evening. */
const MIN_HANDS = 3;

interface RecapRow {
  playerId: string;
  /** Players with the same result share a place. Null: still plays in a tournament. */
  place: number | null;
  name: string;
  /** Null: a tournament is about the place. */
  net: number | null;
}

interface Told {
  sentence: string;
  /** Empty when nobody saw them. */
  cards: CardCode[];
}

export interface Recap {
  when: string;
  title: string;
  rows: RecapRow[];
  best: Told | null;
  bluff: Told | null;
}

const weekday = new Intl.DateTimeFormat('de-DE', { weekday: 'long' });
const count = (n: number, one: string, many: string) => `${fmtInt(n)} ${n === 1 ? one : many}`;

function duration(ms: number): string {
  const minutes = Math.max(1, Math.round(ms / 60_000));
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return [hours > 0 && count(hours, 'Stunde', 'Stunden'), rest > 0 && count(rest, 'Minute', 'Minuten')].filter(Boolean).join(' ');
}

/** `over`: the round is finished; while others play on, somebody only leads it. */
function titleOf(rows: Array<RecapRow & { net: number }>, over: boolean): string {
  const first = rows.filter((r) => r.place === 1).map((r) => r.name);
  if (!rows.length || rows[0].net <= 0) return over ? 'Ein ausgeglichener Abend' : 'Noch ist alles offen';
  if (first.length === 1) return over ? `${first[0]} nimmt den Abend mit` : `${first[0]} liegt vorn`;
  if (first.length > 2) return over ? `${first.length} teilen sich den Abend` : `${first.length} liegen vorn`;
  return over ? `${first[0]} und ${first[1]} teilen sich den Abend` : `${first[0]} und ${first[1]} liegen vorn`;
}

function placed(ledger: LedgerEntry[]): Array<RecapRow & { net: number }> {
  const sorted = [...new Map(ledger.map((l) => [l.playerId, l])).values()].sort((a, b) => b.netProfit - a.netProfit);
  return sorted.map(({ playerId, name, netProfit }) => ({ playerId, name, net: netProfit, place: sorted.findIndex((l) => l.netProfit === netProfit) + 1 }));
}

/** Null: too short to look back at, or no private round. */
export function recapOf({ evening, ledger, tournament }: Pick<PublicTableState, 'evening' | 'ledger' | 'tournament'>, over: boolean): Recap | null {
  if (!evening || (evening.hands < MIN_HANDS && !tournament)) return null;
  const byResult = placed(ledger);
  const rows = standingOf({ tournament, ledger })?.map(({ playerId, name, place }) => ({ playerId, name, place, net: null })) ?? byResult;
  const winner = winnerOf({ tournament });
  const { best, bluff } = evening;
  return {
    when: `${weekday.format(evening.startedAt)}, ${duration(evening.endedAt - evening.startedAt)}, ${count(evening.hands, 'Hand', 'Hände')}`,
    title: winner ? `${winner} gewinnt das Turnier` : tournament ? 'Das Turnier läuft noch' : titleOf(byResult, over),
    rows,
    best: best && {
      sentence: `${best.name} gewinnt ${fmtInt(best.chips)} ${best.hand ? `mit ${handInSentence(best.hand).with}` : 'ohne Showdown'}`,
      cards: best.cards,
    },
    bluff: bluff && { sentence: `Mutigster Bluff: ${bluff.name} holt damit ${fmtInt(bluff.chips)}`, cards: bluff.cards },
  };
}
