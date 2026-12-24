/** Everything a player reads as a number, a time or an action word. German: 1.500 Chips, −15 RP, 1,5×. */
const whole = new Intl.NumberFormat('de-DE');
const tenth = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const upToTenth = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 1 });

export const fmtInt = (n: number): string => whole.format(Math.round(n));
export const fmtChips = fmtInt;

/** "+14", "−15"; an unchanged value is "±0". */
export const fmtSigned = (n: number): string => `${n > 0 ? '+' : n < 0 ? '−' : '±'}${whole.format(Math.abs(Math.round(n)))}`;

/** "+2,5", "−0,4", "0,0". */
export function fmtSignedTenth(n: number): string {
  const v = Math.round(n * 10) / 10;
  return `${v > 0 ? '+' : v < 0 ? '−' : ''}${tenth.format(Math.abs(v))}`;
}

export const fmtFactor = (n: number): string => `${tenth.format(n)}×`;

/** Chips or big blinds, depending on the table-wide toggle. */
export function fmtAmount(n: number, bigBlind: number, asBB: boolean): string {
  if (!asBB || bigBlind <= 0) return fmtChips(n);
  const v = n / bigBlind;
  const rounded = Math.abs(v) >= 100 ? Math.round(v) : Math.round(v * 10) / 10;
  return `${upToTenth.format(rounded)} BB`;
}

const MILLION = 1_000_000;
const millions = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 2 });

/**
 * An amount written on the table (seat, bet, pot): as `fmtAmount`, but from a million on in short ("1,25 Mio"), because
 * nine digits fit neither a stool nor a bet label. Rounded down, so nobody looks richer than they are; the exact number
 * stands in the action buttons, the ranking and the settlement.
 */
export function fmtOnTable(n: number, bigBlind: number, asBB: boolean): string {
  if (n < MILLION || (asBB && bigBlind > 0)) return fmtAmount(n, bigBlind, asBB);
  return `${millions.format(Math.floor(n / (MILLION / 100)) / 100)} Mio`;
}

/**
 * Calm sentence case for engine/bet-rounding action words (`MIN RAISE 120` -> `Min. Raise 120`, `ALL-IN` -> `All-In`).
 * Numbers and units are left as they are.
 */
const ACTION_WORDS: Record<string, string> = { MIN: 'Min.', CALL: 'Call', BET: 'Bet', RAISE: 'Raise', 'ALL-IN': 'All-In', CHECK: 'Check', FOLD: 'Fold' };
export function actionCase(text: string): string {
  return text.replace(/\b(ALL-IN|MIN|CALL|BET|RAISE|CHECK|FOLD)\b/g, (w) => ACTION_WORDS[w] ?? w);
}

/** "0 Aktionen", "1 Aktion", "2 Aktionen": the ledger's action count with the German singular. */
export function actionCountLabel(n: number): string {
  return `${n} ${n === 1 ? 'Aktion' : 'Aktionen'}`;
}

const twoDigits = (n: number) => String(n).padStart(2, '0');

/** Countdown "mm:ss". */
export function fmtClock(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  return `${twoDigits(Math.floor(total / 60))}:${twoDigits(total % 60)}`;
}

/** Longer waits (daily reload): "h:mm:ss". */
export function fmtLongClock(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(total / 3600)}:${twoDigits(Math.floor((total % 3600) / 60))}:${twoDigits(total % 60)}`;
}

/** Rough time left: "4 Tage", "9 Stunden", "20 Minuten". Rounded up, so the last minute still reads as one. */
export function fmtTimeLeft(ms: number): string {
  const minutes = Math.max(1, Math.ceil(ms / 60_000));
  const said = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  if (minutes < 60) return said(minutes, 'Minute', 'Minuten');
  const hours = Math.round(minutes / 60);
  return hours < 24 ? said(hours, 'Stunde', 'Stunden') : said(Math.round(hours / 24), 'Tag', 'Tage');
}
