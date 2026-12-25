import { useEffect, useState } from 'react';
import { LEVELS, type TournamentState } from '../../../shared/tournament/rules';
import { fmtInt } from '../../../shared/utils/format';

/** Beside the blinds: the next ones and when they come. `compact`: only the time, on a phone. */
export default function TournamentStatus({ tournament: { level, nextLevelAt }, compact }: { tournament: TournamentState; compact: boolean }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (nextLevelAt === null) return;
    setNow(Date.now());
    const tick = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(tick);
  }, [nextLevelAt]);
  if (nextLevelAt === null) return null;
  const next = LEVELS[level + 1].map(fmtInt).join(' / ');
  const seconds = Math.max(0, Math.ceil((nextLevelAt - now) / 1000));
  const time = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  const sentence = seconds > 0 ? `Blinds steigen in ${time} auf ${next}` : `Blinds steigen mit der nächsten Hand auf ${next}`;
  return (
    <span className="tournament-status" data-qa="tournament-status" title={sentence} role="img" aria-label={sentence}>
      <svg viewBox="0 0 12 12" width="10" height="10" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M6 10V2.5M2.8 5.5 6 2.3l3.2 3.2" /></svg>
      {compact ? <b>{seconds > 0 ? time : 'gleich'}</b> : <><b>{next}</b>{seconds > 0 ? <> in <b>{time}</b></> : ' nächste Hand'}</>}
    </span>
  );
}
