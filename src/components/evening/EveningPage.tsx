import { useCallback, useEffect, useState } from 'react';
import type { PlannedEvening } from '../../../shared/evening/types';
import type { Navigate } from '../../hooks/useRoute';
import { askEvening } from '../../evening/planned';
import { preloadTables } from '../../utils/assetPreloader';
import RoomGate from '../hud/RoomGate';
import EveningRoom from './EveningRoom';

type Found = PlannedEvening | 'loading' | 'gone' | 'unreachable';

/** A planned evening by its link. */
export default function EveningPage({ id, navigate }: { id: string; navigate: Navigate }) {
  const [found, setFound] = useState<Found>('loading');
  const load = useCallback((signal?: AbortSignal) => {
    void askEvening(id, signal).then((answer) => {
      if (signal?.aborted) return;
      setFound((now) => {
        if (answer.kind === 'ok') return answer.body as PlannedEvening;
        if (answer.kind === 'off' || answer.kind === 'refused') return 'gone';
        return typeof now === 'object' ? now : 'unreachable';
      });
    });
  }, [id]);
  useEffect(() => {
    preloadTables();
    const stop = new AbortController();
    load(stop.signal);
    // Somebody may have answered while the page lay in the background.
    const back = () => { if (document.visibilityState === 'visible') load(stop.signal); };
    document.addEventListener('visibilitychange', back);
    return () => {
      stop.abort();
      document.removeEventListener('visibilitychange', back);
    };
  }, [load]);

  if (typeof found === 'object') return <EveningRoom evening={found} onChange={setFound} navigate={navigate} />;
  return (
    <RoomGate>
      <div className={`hud-gate${found === 'loading' ? ' is-loading' : ''}`} data-qa="evening-gate">
        <p className="hud-note hud-note--lg" role="status">
          {found === 'loading' ? 'Der Abend wird geladen …' : found === 'gone' ? 'Diesen Pokerabend gibt es nicht mehr.' : 'Der Abend lässt sich gerade nicht laden.'}
        </p>
        {found !== 'loading' && (
          <div className="hud-btn-row">
            {found === 'unreachable' && (
              <button type="button" className="hud-btn hud-btn--call" onClick={() => { setFound('loading'); load(); }}>
                Erneut versuchen
              </button>
            )}
            <button type="button" className="hud-btn hud-btn--quiet" onClick={() => navigate('/')}>
              Zur Lobby
            </button>
          </div>
        )}
      </div>
    </RoomGate>
  );
}
