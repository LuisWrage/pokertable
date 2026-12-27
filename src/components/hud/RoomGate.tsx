import type { ReactNode } from 'react';

/** The floor of the table room with one thing in the middle: loading, no answer. `club`: a page with the mark of the club, on its left edge. */
export default function RoomGate({ club, children }: { club?: boolean; children: ReactNode }) {
  return (
    <div className="hud-room">
      <div className="kyoto-viewport kyoto-viewport--live" data-room-floor aria-hidden />
      <div className={`hud-center-note${club ? ' is-club' : ''}`}>{children}</div>
    </div>
  );
}
