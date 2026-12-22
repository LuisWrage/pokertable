import './styles/hud.css';
import './styles/kyoto-lobby.css';
import ErrorBoundary from './components/common/ErrorBoundary';
import Lobby from './components/lobby/Lobby';
import RoomShell from './components/hud/RoomShell';
import { useRoute } from './hooks/useRoute';

export default function App() {
  const { route, navigate } = useRoute();
  return (
    <ErrorBoundary>
      {route.name === 'room' ? <RoomShell key={route.roomCode} roomCode={route.roomCode} inviteKey={route.inviteKey} navigate={navigate} /> : <Lobby navigate={navigate} />}
    </ErrorBoundary>
  );
}
