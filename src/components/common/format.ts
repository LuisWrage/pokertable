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
