import { lazy, Suspense, useCallback } from 'react';
import { AnimatePresence } from 'framer-motion';
import ErrorBoundary from './components/common/ErrorBoundary';
import LinkQuestion from './components/common/LinkQuestion';
import RoomGate from './components/hud/RoomGate';
import TableArrival from './components/hud/TableArrival';
import TableGate from './components/hud/TableGate';
import TableSwipe from './components/hud/TableSwipe';
import Lobby from './components/lobby/Lobby';
import { useAwakeAtTable, useDeviceLinks } from './hooks/useDeviceLinks';
import { parseRoute, useRoute, type Navigate } from './hooks/useRoute';
import { useSocialLink } from './hooks/useSocialLink';
import { changeRooms } from './room/tableArrival';
import { eveningPart, handPart, roomPart } from './utils/appParts';

const RoomShell = lazy(roomPart.open);
const ReplayPage = lazy(handPart.open);
const EveningPage = lazy(eveningPart.open);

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
      <AnimatePresence>
        {link.asked && atTable && <LinkQuestion key="link-question" toTable={link.asked.name === 'room'} onGo={link.go} onStay={link.stay} />}
      </AnimatePresence>
    </ErrorBoundary>
  );
}
