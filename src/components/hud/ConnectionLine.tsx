import Toast from '../ui/Toast';

/**
 * The line to the table is down. It says so right above the own buttons, because that is where the question comes up: the
 * last move is kept and sent as soon as the line is back (useRoomConnection).
 */
export default function ConnectionLine({ heroTurn }: { heroTurn: boolean }) {
  return (
    <div className="hud-lost">
      <Toast busy qa="connection-line">
        {heroTurn ? 'Keine Verbindung. Dein Zug geht raus, sobald sie wieder da ist.' : 'Keine Verbindung. Wir verbinden dich neu …'}
      </Toast>
    </div>
  );
}
