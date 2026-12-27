import { useMemo, useRef, type ReactNode } from 'react';
import { useTableLayoutMode } from '../../hooks/useMobileLayout';
import { emptyTable } from '../../room/emptyTable';
import { rememberedSeats } from '../../utils/recentRooms';
import MobilePortraitTable from '../mobile/MobilePortraitTable';
import type { StickerRowHandle } from '../mobile/MobileStickerRow';
import TableStage from '../table/TableStage';
import IconButton from '../ui/IconButton';
import GateNote from './GateNote';

interface Props {
  roomCode: string;
  onRetry: () => void;
  onLobby: () => void;
  /** A question before the table opens (its password): it stands above the table instead of the sentence on the cloth. */
  question?: ReactNode;
}

const NONE: never[] = [];
const nothing = () => undefined;
/** Most tables have six seats. */
const SEATS = 6;

/** The table that has not answered yet stands there at once, with its free stools, and the sentence lies on its cloth. */
export default function LoadingTable({ roomCode, onRetry, onLobby, question }: Props) {
  const state = useMemo(() => emptyTable({ code: roomCode, seats: rememberedSeats(roomCode) ?? SEATS }), [roomCode]);
  const layout = useTableLayoutMode(state.config.maxSeats);
  const row = useRef<StickerRowHandle | null>(null);
  const note = question ? undefined : (
    <div data-qa="table-gate">
      <GateNote roomCode={roomCode} onRetry={onRetry} onLobby={onLobby} />
    </div>
  );
  const table = { state, mySeatIndex: null, emojiEvents: NONE, emojiMuted: true, showBB: false, stickerOpen: false, onStickerOpenChange: nothing, overlay: note };
  const heading = <h1 className="kyoto-sr-only">Tisch {roomCode}</h1>;
  const corner = <IconButton icon="close" label="Zur Lobby" hint="left" onClick={onLobby} />;

  if (layout === 'portrait') {
    return (
      <div className="m-room" data-layout="portrait">
        <div className="m-floor" data-room-floor aria-hidden />
        <header className="m-hud">
          <div className="m-hud-left" />
          <div className="m-hud-mid" />
          <div className="m-hud-right">{corner}</div>
        </header>
        <main className="m-table-zone" data-room-table>
          {heading}
          <MobilePortraitTable {...table} stickerRow={row} sentSticker={null} />
        </main>
        <footer className="m-dock-zone" />
        {question}
      </div>
    );
  }
  return (
    <div className={`hud-room${layout === 'desktop' ? '' : ' is-column'}${layout === 'landscape' ? ' is-mobile-landscape' : ''}`} data-layout={layout}>
      <main>
        {heading}
        <TableStage {...table} onStickerPick={nothing} stickerCooling={false} />
      </main>
      <div className="kyoto-hud-tr">{corner}</div>
      {question}
    </div>
  );
}
