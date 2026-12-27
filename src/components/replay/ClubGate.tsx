import type { ReactNode } from 'react';
import RoomGate from '../hud/RoomGate';
import ClubMark from './ClubMark';

/** A page behind a link that shows no table: the mark of the club, and one sentence with the way on. */
export default function ClubGate({ onHome, qa, children }: { onHome: () => void; qa: string; children: ReactNode }) {
  return (
    <RoomGate>
      <ClubMark alone onHome={onHome} />
      <main className="table-gate" data-qa={qa}>
        {children}
      </main>
    </RoomGate>
  );
}
