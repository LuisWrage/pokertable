import { useRef, useState, type ReactNode } from 'react';
import type { PublicTableState } from '../../../shared/types/protocol';
import { soundEngine } from '../../audio/soundEngine';
import { dealOrder, useDealLead } from '../../config/cardMotion';
import { useKeptFocus } from '../../hooks/useKeptFocus';
import { useTableLayoutMode } from '../../hooks/useMobileLayout';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { useTableSounds } from '../../hooks/useTableSounds';
import { useStagedTableState } from '../../utils/showdownStages';
import Blinds from '../hud/Blinds';
import { LiveHandReadout } from '../hud/HandReadout';
import HeroMicroBar from '../hud/HeroMicroBar';
import TurnBanner from '../hud/TurnBanner';
import MobilePortraitTable from '../mobile/MobilePortraitTable';
import type { StickerRowHandle } from '../mobile/MobileStickerRow';
import TableStage from '../table/TableStage';
import IconButton from '../ui/IconButton';
import ClubMark from './ClubMark';

interface Props {
  /** What this page is, for whoever hears it. Absent where a heading stands on the cloth. */
  title?: string;
  state: PublicTableState;
  /** The chair the hand is watched from, null: from outside. */
  seat: number | null;
  /** Nothing is played: the table is laid for an evening. */
  laid?: boolean;
  onHome: () => void;
  /** Buttons beside the one for the sound. */
  corner?: ReactNode;
  /** Lies on the free cloth. */
  overlay?: ReactNode;
  /** Free stools carry a plus. */
  onInvite?: () => void;
  /** What stands where a player has their buttons. */
  dock: ReactNode;
  /** Messages and questions over the table. */
  children?: ReactNode;
}

const NONE: never[] = [];
const nothing = () => undefined;

/** The table without a player at it: a hand is played on it from the outside. */
export default function ReplayTable({ title, state: played, seat, laid = false, onHome, corner: more, overlay, onInvite, dock, children }: Props) {
  const reduced = useReducedMotion();
  const state = useStagedTableState(played, seat, !!reduced)!;
  const layout = useTableLayoutMode(state.config.maxSeats);
  const { soundOn, toggleSound } = useTableSounds(state, seat, NONE, false);
  const [showBB, setShowBB] = useState(false);
  const row = useRef<StickerRowHandle | null>(null);
  const page = useRef<HTMLElement>(null);
  useKeptFocus(page);
  const dealLead = useDealLead(state);

  const own = seat === null ? null : state.seats[seat];
  const cards = own && own.status !== 'folded' ? own.holeCards : null;
  const readout = cards?.length ? (
    <LiveHandReadout key={state.handId} state={state} hole={cards} dealOrder={dealOrder(state.seats, state.dealerSeatIndex, own!.seatIndex)} dealLead={dealLead} />
  ) : null;

  const heading = title && <h1 className="kyoto-sr-only">{title}</h1>;
  const mark = <ClubMark onHome={onHome} />;
  const blindsButton = !laid && state.handId && <Blinds className="m-hud-blinds" smallBlind={state.config.smallBlind} bigBlind={state.config.bigBlind} showBB={showBB} onToggleBB={() => setShowBB((v) => !v)} />;
  const corner = (
    <nav className="replay-corner" aria-label="Diese Seite">
      <IconButton icon="sound" off={!soundOn} label={soundOn ? 'Ton ausschalten' : 'Ton einschalten'} onClick={toggleSound} />
      {more}
    </nav>
  );
  const banner = <TurnBanner state={state} mySeatIndex={null} lost={false} />;
  const table = { state, mySeatIndex: seat, emojiEvents: NONE, emojiMuted: true, showBB, stickerOpen: false, onStickerOpenChange: nothing, overlay, onInvite };

  if (layout === 'portrait') {
    return (
      <main ref={page} className={`m-room is-replay${laid ? ' is-laid' : ''}`} data-layout="portrait" data-qa="replay" onPointerDown={() => soundEngine.unlock()}>
        <div className="m-floor" aria-hidden />
        {heading}
        <header className="m-hud">
          <div className="m-hud-left">
            {mark}
            {blindsButton}
          </div>
          <div className="m-hud-mid">{banner}</div>
          <div className="m-hud-right">{corner}</div>
        </header>
        <div className="m-table-zone">
          <MobilePortraitTable {...table} stickerRow={row} sentSticker={null} heroCaption={readout} />
        </div>
        <div className="m-dock-zone">{dock}</div>
        {children}
      </main>
    );
  }
  const column = layout !== 'desktop';
  return (
    <main ref={page} className={`hud-room is-replay${laid ? ' is-laid' : ''}${column ? ' is-column' : ''}${layout === 'landscape' ? ' is-mobile-landscape' : ''}`} data-layout={layout} data-qa="replay" onPointerDown={() => soundEngine.unlock()}>
      {heading}
      <TableStage {...table} onStickerPick={nothing} stickerCooling={false} heroCaption={readout && <HeroMicroBar hand={readout} />} />
      <div className="kyoto-hud-head">
        <div className="kyoto-hud-tl">
          <div className="kyoto-hud-line">
            {mark}
            {blindsButton}
          </div>
        </div>
        {banner}
      </div>
      <div className="kyoto-hud-tr">{corner}</div>
      <div className={column ? 'kyoto-col' : 'kyoto-action-dock'}>{dock}</div>
      {children}
    </main>
  );
}
