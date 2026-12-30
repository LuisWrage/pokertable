import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import ErrorBoundary from './components/common/ErrorBoundary';
import RoomGate from './components/hud/RoomGate';
import TableArrival from './components/hud/TableArrival';
import TableGate from './components/hud/TableGate';
import TableSwipe from './components/hud/TableSwipe';
import Lobby from './components/lobby/Lobby';
import { useAwakeAtTable, useDeviceLinks } from './hooks/useDeviceLinks';
import { parseRoute, useRoute, type Navigate } from './hooks/useRoute';
import { useSocialLink } from './hooks/useSocialLink';
import { changeRooms } from './room/tableArrival';
// It listens from the start, or what happens before the first plate can be drawn would be lost.
import './social/notices';
import { eveningPart, handPart, linkPart, roomPart } from './utils/appParts';

const RoomShell = lazy(roomPart.open);
const ReplayPage = lazy(handPart.open);
const EveningPage = lazy(eveningPart.open);
const LinkQuestion = lazy(linkPart.open);

export default function App() {
  const { route, navigate: go } = useRoute();
  // Every way inside the page leads through here; the browser's back button does not.
  const navigate = useCallback<Navigate>(
    (path, options) => {
      changeRooms(parseRoute(window.location.pathname), parseRoute(path));
      go(path, options);
    },
    [go],
  );
  const atTable = route.name === 'room';
  useSocialLink(atTable, navigate);
  useAwakeAtTable(atTable);
  const link = useDeviceLinks(route, navigate);
  const asks = !!link.asked && atTable;
  useEffect(() => {
    if (atTable) linkPart.preload();
  }, [atTable]);
  // From the first question on it stays mounted, so that it can also go.
  const [asked, setAsked] = useState(false);
  if (asks && !asked) setAsked(true);
  return (
    <ErrorBoundary>
      <TableArrival roomCode={route.name === 'room' ? route.roomCode : null} />
      <TableSwipe roomCode={route.name === 'room' ? route.roomCode : null} />
      {route.name === 'room' ? (
        <Suspense fallback={<TableGate onLobby={() => navigate('/')} />}>
          <RoomShell key={route.roomCode} roomCode={route.roomCode} inviteKey={route.inviteKey} navigate={navigate} />
        </Suspense>
      ) : route.name === 'hand' ? (
        <Suspense fallback={<RoomGate>{null}</RoomGate>}>
          <ReplayPage key={route.id} id={route.id} navigate={navigate} />
        </Suspense>
      ) : route.name === 'evening' ? (
        <Suspense fallback={<RoomGate>{null}</RoomGate>}>
          <EveningPage key={route.id} id={route.id} navigate={navigate} />
        </Suspense>
      ) : (
        <Lobby navigate={navigate} />
      )}
      {asked && (
        <Suspense fallback={null}>
          <LinkQuestion open={asks} toTable={!!link.asked && link.asked.name === 'room'} onGo={link.go} onStay={link.stay} />
        </Suspense>
      )}
    </ErrorBoundary>
  );
}
