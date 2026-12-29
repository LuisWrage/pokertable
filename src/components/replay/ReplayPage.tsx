import { useCallback, useEffect, useState } from 'react';
import type { SharedHand } from '../../../shared/replay/sharedHand';
import type { Navigate } from '../../hooks/useRoute';
import { knownVisitor } from '../../replay/ownHands';
import { preloadTables, preloadTableSprites } from '../../utils/assetPreloader';
import { askServer } from '../../utils/ownServer';
import RoomGate from '../hud/RoomGate';
import ReplayRoom from './ReplayRoom';

interface Props {
  id: string;
  navigate: Navigate;
}

type Found = SharedHand | 'loading' | 'gone' | 'unreachable';

/** A shared hand by its link: fetched, then played on the table. */
export default function ReplayPage({ id, navigate }: Props) {
  const [found, setFound] = useState<Found>('loading');
  const load = useCallback((signal?: AbortSignal) => {
    const guest = knownVisitor();
    void askServer(`/api/hands/${id}${guest ? `?visitor=${guest}` : ''}`, { signal }).then((answer) => {
      if (signal?.aborted) return;
      setFound(answer.kind === 'ok' ? (answer.body as SharedHand) : answer.kind === 'off' || answer.kind === 'refused' ? 'gone' : 'unreachable');
    });
  }, [id]);
  useEffect(() => {
    preloadTableSprites();
    preloadTables();
    const stop = new AbortController();
    load(stop.signal);
    return () => stop.abort();
  }, [load]);

  if (typeof found === 'object') return <ReplayRoom hand={found} onChange={setFound} onGone={() => setFound('gone')} onPlay={() => navigate('/')} />;
  return (
    <RoomGate>
      <div className={`hud-gate${found === 'loading' ? ' is-loading' : ''}`} data-qa="replay-gate">
        <p className="hud-note hud-note--lg" role="status">
          {found === 'loading' ? 'Die Hand wird geladen …' : found === 'gone' ? 'Diese Hand gibt es nicht mehr.' : 'Die Hand lässt sich gerade nicht laden.'}
        </p>
        {found !== 'loading' && (
          <div className="hud-btn-row">
            {found === 'unreachable' && (
              <button type="button" className="hud-btn hud-btn--call" onClick={() => { setFound('loading'); load(); }}>
                Erneut versuchen
              </button>
            )}
            <button type="button" className="hud-btn hud-btn--quiet" onClick={() => navigate('/')}>
              Selbst spielen
            </button>
          </div>
        )}
      </div>
    </RoomGate>
  );
}
