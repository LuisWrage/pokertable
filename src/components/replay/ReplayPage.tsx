import { useCallback, useEffect, useState } from 'react';
import type { SharedHand } from '../../../shared/replay/sharedHand';
import { useLanding } from '../../hooks/useLanding';
import type { Navigate } from '../../hooks/useRoute';
import { knownVisitor } from '../../replay/ownHands';
import { emptyTable } from '../../room/emptyTable';
import { preloadTables, preloadTableSprites } from '../../utils/assetPreloader';
import { askServer } from '../../utils/ownServer';
import Button from '../ui/Button';
import EmptyState from '../ui/EmptyState';
import Loader from '../ui/Loader';
import ClubGate from './ClubGate';
import ReplayRoom from './ReplayRoom';
import ReplayTable from './ReplayTable';

interface Props {
  id: string;
  navigate: Navigate;
}

const LAID = emptyTable({ code: 'HAND', seats: 6 });

type Found = SharedHand | 'loading' | 'gone' | 'unreachable';

/** A shared hand by its link: fetched, then played on the table. */
export default function ReplayPage({ id, navigate }: Props) {
  const [found, setFound] = useState<Found>('loading');
  const land = useLanding(typeof found === 'object' ? 'hand' : found);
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

  const home = () => navigate('/');
  if (typeof found === 'object') return <ReplayRoom hand={found} onChange={setFound} onGone={() => { land(); setFound('gone'); }} onPlay={home} />;
  if (found === 'loading') {
    return (
      <ReplayTable
        title="Geteilte Hand"
        state={LAID}
        seat={0}
        onHome={home}
        dock={null}
        overlay={<div data-qa="replay-gate"><Loader className="gate-loader">Die Hand wird noch einmal ausgeteilt</Loader></div>}
      />
    );
  }
  return (
    <ClubGate onHome={home} qa="replay-gate">
      {found === 'gone' ? (
        <EmptyState
          size="page"
          mark="cards"
          title="Diese Hand gibt es nicht mehr"
          action={
            <div className="ui-actions">
              <Button kind="main" size="l" onClick={home}>
                Selbst spielen
              </Button>
            </div>
          }
        >
          Sie wurde gelöscht, oder dem Link fehlt ein Stück. Spiel solange deine eigene.
        </EmptyState>
      ) : (
        <EmptyState
          size="page"
          mark="offline"
          title="Die Hand lässt sich gerade nicht laden"
          action={
            <div className="ui-actions">
              <Button kind="main" size="l" onClick={() => { land(); setFound('loading'); load(); }}>
                Noch einmal
              </Button>
              <Button kind="quiet" size="l" onClick={home}>
                Selbst spielen
              </Button>
            </div>
          }
        >
          Prüfe deine Verbindung.
        </EmptyState>
      )}
    </ClubGate>
  );
}
