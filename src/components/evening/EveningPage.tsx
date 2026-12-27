import { useCallback, useEffect, useState } from 'react';
import type { PlannedEvening } from '../../../shared/evening/types';
import { useLanding } from '../../hooks/useLanding';
import type { Navigate } from '../../hooks/useRoute';
import { askEvening } from '../../evening/planned';
import { emptyTable } from '../../room/emptyTable';
import { preloadTables } from '../../utils/assetPreloader';
import ClubGate from '../replay/ClubGate';
import ReplayTable from '../replay/ReplayTable';
import Button from '../ui/Button';
import EmptyState from '../ui/EmptyState';
import Loader from '../ui/Loader';
import EveningRoom from './EveningRoom';

const LAID = emptyTable({ code: 'ABEND', seats: 6 });

type Found = PlannedEvening | 'loading' | 'gone' | 'unreachable';

/** A planned evening by its link. */
export default function EveningPage({ id, navigate }: { id: string; navigate: Navigate }) {
  const [found, setFound] = useState<Found>('loading');
  const land = useLanding(typeof found !== 'object' ? found : found.cancelled ? 'cancelled' : 'planned');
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

  if (typeof found === 'object') {
    const change = (evening: PlannedEvening) => {
      if (evening.cancelled) land();
      setFound(evening);
    };
    return <EveningRoom evening={found} onChange={change} navigate={navigate} />;
  }
  const home = () => navigate('/');
  if (found === 'loading') {
    return (
      <ReplayTable
        title="Pokerabend"
        state={LAID}
        seat={null}
        laid
        onHome={home}
        dock={null}
        overlay={<div data-qa="evening-gate"><Loader className="gate-loader">Der Tisch für den Abend wird gedeckt</Loader></div>}
      />
    );
  }
  const toLobby = (kind: 'main' | 'quiet') => (
    <Button kind={kind} size="l" onClick={home}>
      Zur Lobby
    </Button>
  );
  return (
    <ClubGate onHome={home} qa="evening-gate">
      {found === 'gone' ? (
        <EmptyState size="page" mark="seat" title="Diesen Pokerabend gibt es nicht mehr" action={<div className="ui-actions">{toLobby('main')}</div>}>
          Der Link ist abgelaufen oder nicht vollständig. Frag noch einmal nach ihm oder plan selbst einen Abend.
        </EmptyState>
      ) : (
        <EmptyState
          size="page"
          mark="offline"
          title="Der Abend lässt sich gerade nicht laden"
          action={
            <div className="ui-actions">
              <Button kind="main" size="l" onClick={() => { land(); setFound('loading'); load(); }}>
                Noch einmal
              </Button>
              {toLobby('quiet')}
            </div>
          }
        >
          Prüfe deine Verbindung.
        </EmptyState>
      )}
    </ClubGate>
  );
}
