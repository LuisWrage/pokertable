import { fmtInt } from '../../../shared/utils/format';

/** Won or lost chips with their sign: "+340", "−1.000", "0". */
export const signed = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${fmtInt(Math.abs(n))}`;

/** The class that underlines the sign with a colour. */
export const toneOf = (n: number) => (n > 0 ? 'is-pos' : n < 0 ? 'is-neg' : 'is-zero');
