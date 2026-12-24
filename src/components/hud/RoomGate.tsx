import type { ReactNode } from 'react';

/** The empty table room with one message in the middle: loading, password, no answer, closed. */
export default function RoomGate({ children }: { children: ReactNode }) {
  return (
    <div className="hud-room">
      <div className="kyoto-viewport kyoto-viewport--live" data-room-floor aria-hidden />
      <div className="hud-center-note">{children}</div>
    </div>
  );
}
