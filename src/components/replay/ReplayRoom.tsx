import { useRef, useState } from 'react';
import { watchesFromSeat } from '../../../shared/replay/handReplay';
import type { SharedHand } from '../../../shared/replay/sharedHand';
import { fmtAmount, fmtInt } from '../../../shared/utils/format';
import { soundEngine } from '../../audio/soundEngine';
import { dealOrder, useDealLead } from '../../config/cardMotion';
import { useTableLayoutMode } from '../../hooks/useMobileLayout';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { handUrl } from '../../hooks/useRoute';
import { useTableSounds } from '../../hooks/useTableSounds';
import { forgetHandKey, keyOfHand } from '../../replay/ownHands';
import { useReplay } from '../../replay/useReplay';
import { askServer } from '../../utils/ownServer';
import { shareLink } from '../../utils/shareLink';
import { useStagedTableState } from '../../utils/showdownStages';
import { LiveHandReadout } from '../hud/HandReadout';
import HeroMicroBar from '../hud/HeroMicroBar';
import HudIcon from '../hud/HudIcon';
import TurnBanner from '../hud/TurnBanner';
import MobilePortraitTable from '../mobile/MobilePortraitTable';
import type { StickerRowHandle } from '../mobile/MobileStickerRow';
import TableStage from '../table/TableStage';
import ReplayDock from './ReplayDock';

interface Props {
  hand: SharedHand;
  onChange: (hand: SharedHand) => void;
  onGone: () => void;
  onPlay: () => void;
}

const NONE: never[] = [];
const nothing = () => undefined;

/** The table of a shared hand. Everything on it is the real table; only the buttons are those of a player. */
export default function ReplayRoom({ hand, onChange, onGone, onPlay }: Props) {
  const player = useReplay(hand.replay);
  const seat = watchesFromSeat(hand.replay);
  const reduced = useReducedMotion();
  const state = useStagedTableState(player.state, seat, !!reduced)!;
  const layout = useTableLayoutMode(hand.replay.maxSeats);
  const { soundOn, toggleSound } = useTableSounds(state, seat, NONE, false);
  const [showBB, setShowBB] = useState(false);
  const [asksDelete, setAsksDelete] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const row = useRef<StickerRowHandle | null>(null);
  const dealLead = useDealLead(state);

  const own = seat === null ? null : state.seats[seat];
  const cards = own && own.status !== 'folded' ? own.holeCards : null;
  const readout = cards?.length ? (
    <LiveHandReadout key={state.handId} state={state} hole={cards} dealOrder={dealOrder(state.seats, state.dealerSeatIndex, own!.seatIndex)} dealLead={dealLead} />
  ) : null;

  const share = async () => {
    const done = await shareLink({ title: hand.sentence, url: handUrl(hand.id) });
    setNote(done === 'copied' ? 'Link kopiert' : null);
  };
  const remove = async () => {
    const answer = await askServer(`/api/hands/${hand.id}`, { method: 'DELETE', body: { key: keyOfHand(hand.id) ?? undefined } });
    if (answer.kind !== 'ok') return setNote('Das Löschen hat nicht geklappt.');
    forgetHandKey(hand.id);
    onGone();
  };

  const blinds = [state.config.smallBlind, state.config.bigBlind].map((v) => (showBB ? fmtAmount(v, state.config.bigBlind, true).replace(/\s*BB$/, '') : fmtInt(v))).join(' / ');
  const mayDelete = hand.mine || !!keyOfHand(hand.id);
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
      {mayDelete && (
        <button type="button" className="m-icon" aria-label="Hand löschen" data-qa="replay-delete" onClick={() => setAsksDelete(true)}>
          <HudIcon name="trash" />
        </button>
      )}
      <button type="button" className="m-icon" aria-label="Link teilen" data-qa="replay-share" onClick={() => void share()}>
        <HudIcon name="share" />
      </button>
    </nav>
  );
  const banner = <TurnBanner state={state} mySeatIndex={null} lost={false} />;
  const dock = (
    <ReplayDock hand={hand} player={player} note={note} onChange={onChange} onPlay={onPlay} asksDelete={asksDelete} onKeep={() => setAsksDelete(false)} onDelete={() => void remove()} />
  );
  const table = { state, mySeatIndex: seat, emojiEvents: NONE, emojiMuted: true, showBB, stickerOpen: false, onStickerOpenChange: nothing };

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
