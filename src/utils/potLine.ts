import { fmtAmount } from '../../shared/utils/format';

type Pots = ReadonlyArray<{ amount: number }>;

/** The word in front of the pot amount: "Pot", or "3 Pots" as soon as there are side pots. */
export const potWord = (pots: Pots) => (pots.length > 1 ? `${pots.length} Pots` : 'Pot');

/** What each pot holds, for the hint on the pot line. */
export const potDetail = (pots: Pots, bigBlind: number, asBB: boolean) =>
  pots.length > 1
    ? pots.map((p, i) => `${i === 0 ? 'Main Pot' : `Side Pot ${i}`}: ${fmtAmount(p.amount, bigBlind, asBB)}`).join(' · ')
    : undefined;

/** Width of an amount in its display type, in em: digits, separators, and the small unit behind it. */
export const numberEm = (text: string): number => [...text].reduce((em, c) => em + (/\d/.test(c) ? 0.71 : /[.,]/.test(c) ? 0.28 : 0.33), 0);
