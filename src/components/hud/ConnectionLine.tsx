import Toast from '../ui/Toast';

interface Props {
  heroTurn: boolean;
  /** Phone held upright: one line in the dock, at the place of the time, so the table keeps its size. */
  dock?: boolean;
}

/**
 * The line to the table is down. It says so right above the own buttons, because that is where the question comes up: the
 * last move is kept and sent as soon as the line is back (useRoomConnection).
 */
export default function ConnectionLine({ heroTurn, dock = false }: Props) {
  const waiting = 'Wir verbinden dich neu …';
  if (dock) {
    return (
      <p className="m-dock-line" role="status" data-qa="connection-line">
        <strong>Keine Verbindung.</strong> {heroTurn ? 'Dein Zug wird nachgesendet.' : waiting}
      </p>
    );
  }
  return (
    <div className="hud-lost">
      <Toast busy qa="connection-line">
        Keine Verbindung. {heroTurn ? 'Dein Zug wird gesendet, sobald sie wieder da ist.' : waiting}
      </Toast>
    </div>
  );
}
