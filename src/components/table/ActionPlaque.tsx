import type { PublicSeatState } from '../../types/protocol';
import type { SeatActionEvent } from '../../hooks/useSeatActionEvents';
import { AmountText } from './BetTag';

export type PlaqueKind = 'check' | 'call' | 'bet' | 'raise' | 'allin';

export interface PlaqueInfo {
  kind: PlaqueKind;
  /** Chip amount printed after the verb (CALL / RAISE only). */
  amount?: number;
}

const VERB: Record<PlaqueKind, string> = {
  check: 'Check',
  call: 'Call',
  bet: 'Bet',
  raise: 'Raise',
  allin: 'All-In',
};

function labelNumber(label: string): number | undefined {
  const m = /(\d+)/.exec(label);
  return m && m[1] ? Number(m[1]) : undefined;
}

/** Persistent rim plaque for a seat's last voluntary action this street (null = none). */
export function plaqueFor(seat: PublicSeatState, handOver: boolean): PlaqueInfo | null {
  if (handOver || seat.status === 'folded' || seat.status === 'away' || seat.status === 'sitting_out') return null;
  const label = seat.lastActionLabel ?? '';
  if (seat.status === 'allin' || label.startsWith('All-In')) return { kind: 'allin' };
  if (label.startsWith('Check')) return { kind: 'check' };
  if (label.startsWith('Call')) return { kind: 'call', amount: labelNumber(label) };
  if (label.startsWith('Bet')) return { kind: 'bet' };
  if (label.startsWith('Raise')) return { kind: 'raise', amount: labelNumber(label) };
  return null;
}

/** Plaque for an action whose label the server already cleared (closing check / call of a street). */
function transientInfo(ev: SeatActionEvent): PlaqueInfo | null {
  if (ev.kind === 'check') return { kind: 'check' };
  if (ev.kind === 'call') return { kind: 'call', amount: ev.amount };
  if (ev.kind === 'bet') return { kind: 'bet' };
  if (ev.kind === 'raise') return { kind: 'raise' };
  if (ev.kind === 'allin') return { kind: 'allin' };
  return null;
}

interface Props {
  seat: PublicSeatState;
  handOver: boolean;
  /** Id of the seat's latest stamped action: a new id re-stamps the plaque once. */
  stampId?: number;
  /** Live stamp event, shown briefly when the label is already gone (street closed by this action). */
  transient?: SeatActionEvent;
  fmt: (v: number) => string;
}

/**
 * Action plaque at the stool's lower rim: CHECK (charcoal + hairline), CALL <amount> (deep aizome,
 * washi hairline) and the matte vermilion hanko stamps BET / RAISE <amount> / ALL-IN, which press
 * in with scale(1.12 -> 1) in 130ms and never spring back (see .kyoto-plaque in table.css).
 */
export default function ActionPlaque({ seat, handOver, stampId, transient, fmt }: Props) {
  const live = plaqueFor(seat, handOver);
  const info = live ?? (transient && !handOver ? transientInfo(transient) : null);
  if (!info) return null;
  const hanko = info.kind === 'bet' || info.kind === 'raise' || info.kind === 'allin';
  const key = live ? `${stampId ?? 'label'}-${seat.lastActionLabel ?? info.kind}` : `t-${transient?.id}`;
  const classes = [
    'kyoto-plaque',
    `is-${info.kind}`,
    hanko ? 'is-hanko' : 'is-quiet',
    live ? '' : 'is-transient',
  ]
    .filter(Boolean)
    .join(' ');
  return (
    <span
      key={key}
      className={classes}
      data-qa="action-plaque"
      data-kind={info.kind}
      style={transient && !live ? { animationDelay: `${transient.delay}s` } : undefined}
    >
      <span className="kyoto-plaque-verb">{VERB[info.kind]}</span>
      {info.amount !== undefined && info.amount > 0 && (
        <span className="kyoto-plaque-amt tabular-nums">
          <AmountText text={fmt(info.amount)} />
        </span>
      )}
    </span>
  );
}
