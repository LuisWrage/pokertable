import './styles/hud.css';
import './styles/kyoto-lobby.css';
import Lobby from './components/lobby/Lobby';
import RoomShell from './components/hud/RoomShell';
import { useRoute } from './hooks/useRoute';

export default function App() {
  const { route, navigate } = useRoute();
  return (
    <>
      {route.name === 'room' ? <RoomShell key={route.roomCode} roomCode={route.roomCode} inviteKey={route.inviteKey} navigate={navigate} /> : <Lobby navigate={navigate} />}
    </>
  );
}
