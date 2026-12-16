/** German number formatting for competitive values (1.500 Chips, +14 RP, 1,5×). */
const de = new Intl.NumberFormat('de-DE');

export const fmtInt = (n: number) => de.format(Math.round(n));
export const fmtSigned = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : '±'}${de.format(Math.abs(Math.round(n)))}`;
export const fmtFactor = (n: number) => `${n.toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}×`;

/** mm:ss countdown. */
export function fmtClock(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/** h:mm:ss for longer waits (daily reload). */
export function fmtLongClock(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}
