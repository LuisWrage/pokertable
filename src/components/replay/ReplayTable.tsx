import { useRef, useState, type ReactNode } from 'react';
import type { PublicTableState } from '../../../shared/types/protocol';
import { fmtAmount, fmtInt } from '../../../shared/utils/format';
import { soundEngine } from '../../audio/soundEngine';
import { dealOrder, useDealLead } from '../../config/cardMotion';
import { useTableLayoutMode } from '../../hooks/useMobileLayout';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { useTableSounds } from '../../hooks/useTableSounds';
import { useStagedTableState } from '../../utils/showdownStages';
import { LiveHandReadout } from '../hud/HandReadout';
import HeroMicroBar from '../hud/HeroMicroBar';
import HudIcon from '../hud/HudIcon';
import TurnBanner from '../hud/TurnBanner';
import MobilePortraitTable from '../mobile/MobilePortraitTable';
import type { StickerRowHandle } from '../mobile/MobileStickerRow';
import TableStage from '../table/TableStage';

interface Props {
  state: PublicTableState;
  /** The chair the hand is watched from, null: from outside. */
  seat: number | null;
  /** Whoever watches sits in that chair themselves. */
  own?: boolean;
  /** Buttons beside the one for the sound. */
  corner?: ReactNode;
  /** Lies on the free cloth. */
  overlay?: ReactNode;
  /** Free stools carry a plus. */
  onInvite?: () => void;
  /** What stands where a player has their buttons. */
  dock: ReactNode;
}

const NONE: never[] = [];
const nothing = () => undefined;

/** The table without a player at it: a hand is played on it from the outside. */
export default function ReplayTable({ state: played, seat, own: isOwn = false, corner: more, overlay, onInvite, dock }: Props) {
  const reduced = useReducedMotion();
  const state = useStagedTableState(played, seat, !!reduced)!;
  const layout = useTableLayoutMode(state.config.maxSeats);
  const { soundOn, toggleSound } = useTableSounds(state, seat, NONE, false, false);
  const [showBB, setShowBB] = useState(false);
  const row = useRef<StickerRowHandle | null>(null);
  const dealLead = useDealLead(state);

  const own = seat === null ? null : state.seats[seat];
  const cards = own && own.status !== 'folded' ? own.holeCards : null;
  const readout = cards?.length ? (
    <LiveHandReadout key={state.handId} state={state} hole={cards} dealOrder={dealOrder(state.seats, state.dealerSeatIndex, own!.seatIndex)} dealLead={dealLead} />
  ) : null;

  const blinds = [state.config.smallBlind, state.config.bigBlind].map((v) => (showBB ? fmtAmount(v, state.config.bigBlind, true).replace(/\s*BB$/, '') : fmtInt(v))).join(' / ');
  const blindsButton = (
    <button type="button" className="m-hud-blinds" aria-pressed={showBB} aria-label="Zwischen Chips und BB umschalten" onClick={() => setShowBB((v) => !v)}>
      {blinds}
      {showBB && <span className="m-hud-unit">BB</span>}
    </button>
  );
  const corner = (
    <nav className="replay-corner" aria-label="Diese Hand">
      <button type="button" className="m-icon" aria-label={soundOn ? 'Ton ausschalten' : 'Ton einschalten'} onClick={toggleSound}>
        <HudIcon name="sound" off={!soundOn} />
      </button>
      {more}
    </nav>
  );
  const banner = <TurnBanner state={state} mySeatIndex={isOwn ? seat : null} lost={false} />;
  const table = { state, mySeatIndex: seat, emojiEvents: NONE, emojiMuted: true, showBB, stickerOpen: false, onStickerOpenChange: nothing, overlay, onInvite };

  if (layout === 'portrait') {
    return (
      <div className="m-room is-replay" data-layout="portrait" data-qa="replay" onPointerDown={() => soundEngine.unlock()}>
        <div className="m-floor" aria-hidden />
        <header className="m-hud">
          <div className="m-hud-left">{blindsButton}</div>
          <div className="m-hud-mid">{banner}</div>
          <div className="m-hud-right">{corner}</div>
        </header>
        <main className="m-table-zone">
          <MobilePortraitTable {...table} stickerRow={row} sentSticker={null} heroCaption={readout} />
        </main>
        <footer className="m-dock-zone">{dock}</footer>
      </div>
    );
  }
  const column = layout !== 'desktop';
  return (
    <div className={`hud-room is-replay${column ? ' is-column' : ''}${layout === 'landscape' ? ' is-mobile-landscape' : ''}`} data-layout={layout} data-qa="replay" onPointerDown={() => soundEngine.unlock()}>
      <TableStage {...table} onStickerPick={nothing} stickerCooling={false} heroCaption={readout && <HeroMicroBar hand={readout} />} />
      <div className="kyoto-hud-head">
        <div className="kyoto-hud-tl">{blindsButton}</div>
        {banner}
      </div>
      <div className="kyoto-hud-tr">{corner}</div>
      <div className={column ? 'kyoto-col' : 'kyoto-action-dock'}>{dock}</div>
    </div>
  );
}
