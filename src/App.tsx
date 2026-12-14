import Lobby from './components/lobby/Lobby';
import RoomView from './components/table/RoomView';
import { useRoute } from './hooks/useRoute';

export default function App() {
  const { route, navigate } = useRoute();
  return (
    <>
      {route.name === 'room' ? <RoomView key={route.roomCode} roomCode={route.roomCode} navigate={navigate} /> : <Lobby navigate={navigate} />}
      {route.name === 'lobby' && (
        <div className="portrait-guard">
          <h2 style={{ fontFamily: 'var(--font-display)', margin: 0 }}>Bitte Gerät quer drehen</h2>
          <p style={{ margin: 0, color: 'var(--ivory-muted)' }}>Der Salon braucht das Querformat.</p>
        </div>
      )}
    </>
  );
}
