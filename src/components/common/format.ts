const nf = new Intl.NumberFormat('de-DE');

export function fmtChips(n: number): string {
  return nf.format(Math.round(n));
}

/** Chips or big blinds, depending on the table-wide toggle. */
export function fmtAmount(n: number, bigBlind: number, asBB: boolean): string {
  if (!asBB || bigBlind <= 0) return fmtChips(n);
  const v = n / bigBlind;
  const rounded = Math.abs(v) >= 100 ? Math.round(v) : Math.round(v * 10) / 10;
  return `${new Intl.NumberFormat('de-DE', { maximumFractionDigits: 1 }).format(rounded)} BB`;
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

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  const first = parts[0]?.[0] ?? '?';
  const second = parts.length > 1 ? parts[1]?.[0] ?? '' : '';
  return (first + second).toUpperCase();
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  }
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
