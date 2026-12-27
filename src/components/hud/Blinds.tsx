import { fmtInt } from '../../../shared/utils/format';

interface Props {
  smallBlind: number;
  bigBlind: number;
  showBB: boolean;
  onToggleBB: () => void;
  /** Old class names that code and checks look for. */
  className: string;
}

/** Longer than this ("500/1.000"), the numbers stand smaller and narrower on a phone. */
const LONG = 8;

/** The blinds in chips, and beside them the key that shows every amount at the table in big blinds, and back in chips. */
export default function Blinds({ smallBlind, bigBlind, showBB, onToggleBB, className }: Props) {
  const blinds = `${fmtInt(smallBlind)}/${fmtInt(bigBlind)}`;
  return (
    <button type="button" className={`${className} hud-blinds ui-tool${blinds.length > LONG ? ' is-long' : ''}`} aria-pressed={showBB} aria-label={`Blinds ${blinds} BB: Beträge in Big Blinds`} data-qa="bb-toggle" onClick={onToggleBB}>
      <span className="hud-blinds-value num">{blinds}</span>{' '}
      <span className="hud-blinds-key" aria-hidden="true">
        <span className="hud-blinds-lid">BB</span>
      </span>
      <span className="ui-hint is-below" aria-hidden="true">
        {showBB ? 'Beträge in Chips zeigen' : 'Beträge in Big Blinds zeigen'}
      </span>
    </button>
  );
}
