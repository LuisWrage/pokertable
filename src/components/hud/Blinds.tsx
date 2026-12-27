interface Props {
  /** "5 / 10", or in big blinds "0,5 / 1". */
  label: string;
  showBB: boolean;
  onToggleBB: () => void;
  /** Old class names that code and checks look for. */
  className: string;
}

/** Longer than this ("500 / 1.000"), a phone leaves out the sign of the switch: the numbers are the switch. */
const LONG = 9;
const HINT = 'Small Blind und Big Blind.';

/** The blinds. A press shows every amount at the table in big blinds, and back in chips. */
export default function Blinds({ label, showBB, onToggleBB, className }: Props) {
  const does = showBB ? 'Tippen zeigt Chips.' : 'Tippen zeigt Big Blinds.';
  return (
    <button type="button" className={`${className} hud-blinds ui-tool${label.length > LONG ? ' is-long' : ''}`} aria-pressed={showBB} aria-label={`${label}. ${HINT} ${does}`} data-qa="bb-toggle" onClick={onToggleBB}>
      <span className="hud-blinds-value num">{label}</span>
      <span className="hud-blinds-unit" aria-hidden="true">
        BB
      </span>
      <span className="ui-hint is-below" aria-hidden="true">
        {HINT} {does}
      </span>
    </button>
  );
}
