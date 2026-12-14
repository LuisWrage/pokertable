import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { AnimatePresence } from 'framer-motion';
import emojis from '../../config/emojis.json';
import { soundEngine } from '../../audio/soundEngine';
import { useRoomConnection } from '../../hooks/useRoomConnection';
import { useRasterAsset } from '../../hooks/useRasterAsset';
import type { PublicTableState } from '../../types/protocol';
import AdminDrawer from '../drawers/AdminDrawer';
import LedgerDrawer from '../drawers/LedgerDrawer';
import { roomUrl } from '../../hooks/useRoute';
import { copyText, fmtChips } from '../common/format';
import TableStage from '../table/TableStage';
import ActionConsole from './ActionConsole';
import CornerControls from './CornerControls';
import CornerPlaque from './CornerPlaque';
import EmojiTrigger from './EmojiTrigger';
import EmojiWheel from './EmojiWheel';
import HandStrengthCaption from './HandStrengthCaption';
import JoinDialog from './JoinDialog';
import PasswordGate from './PasswordGate';
import ShowCardsBar from './ShowCardsBar';
import ToastStack from './ToastStack';

interface Props {
  roomCode: string;
  navigate: (path: string) => void;
}

const EMOJI_MUTE_KEY = 'pokerclub:emojiMuted';
const EMOJI_COOLDOWN_MS = 1500;

function isTyping(t: EventTarget | null): boolean {
  if (!(t instanceof HTMLElement)) return false;
  if (t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement) return true;
  if (t instanceof HTMLInputElement) return t.type !== 'range' && t.type !== 'checkbox' && t.type !== 'button';
  return t.isContentEditable;
}

/** Page frame of a table: floor, stage dock, floating corner HUD, console, drawers, dialogs. */
export default function RoomShell({ roomCode, navigate }: Props) {
  const conn = useRoomConnection(roomCode);
  const floor = useRasterAsset('floor');
  const { state, mySeatIndex, send, emojiEvents } = conn;
  const me = state && mySeatIndex !== null ? state.seats[mySeatIndex] ?? null : null;

  const [showBB, setShowBB] = useState(false);
  const [soundOn, setSoundOn] = useState(() => !soundEngine.isMuted());
  const [emojiOn, setEmojiOn] = useState(() => window.localStorage.getItem(EMOJI_MUTE_KEY) !== 'true');
  const [wheelOpen, setWheelOpen] = useState(false);
  const [ledgerOpen, setLedgerOpen] = useState(false);
  const [adminOpen, setAdminOpen] = useState(false);
  const [joinSeat, setJoinSeat] = useState<number | null>(null);
  const [emojiCooling, setEmojiCooling] = useState(false);
  const [showPanelHand, setShowPanelHand] = useState<string | null>(null);
  const [inviteCopied, setInviteCopied] = useState(false);

  // ---- emoji sending ----
  const coolRef = useRef(0);
  const sendEmoji = useCallback(
    (emojiId: string) => {
      if (!me) return;
      const now = Date.now();
      if (now - coolRef.current < EMOJI_COOLDOWN_MS) return;
      coolRef.current = now;
      setEmojiCooling(true);
      window.setTimeout(() => setEmojiCooling(false), EMOJI_COOLDOWN_MS);
      soundEngine.unlock();
      send({ type: 'emoji:send', emojiId });
      setWheelOpen(false);
    },
    [me, send]
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target) || !me) return;
      if (e.key.toLowerCase() === 'e') {
        e.preventDefault();
        setWheelOpen((o) => !o);
        return;
      }
      const def = emojis.find((em) => em.shortcut === e.key);
      if (def) {
        e.preventDefault();
        sendEmoji(def.id);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [me, sendEmoji]);

  // ---- sound triggers from state diffs ----
  const prev = useRef<PublicTableState | null>(null);
  useEffect(() => {
    if (!state) return;
    const p = prev.current;
    prev.current = state;
    if (!p) return;
    if (state.handId !== p.handId && state.street !== 'waiting') {
      soundEngine.play('cardDeal');
      return;
    }
    if (state.board.length > p.board.length) {
      soundEngine.play('cardFlip');
      return;
    }
    if (state.lastHandLog && state.lastHandLog.handId !== p.lastHandLog?.handId && state.lastHandLog.winners.length > 0) {
      soundEngine.play('potWin');
      return;
    }
    for (const s of state.seats) {
      if (!s) continue;
      const before = p.seats[s.seatIndex];
      if (s.lastActionLabel && s.lastActionLabel !== before?.lastActionLabel) {
        const l = s.lastActionLabel.toLowerCase();
        if (l.includes('fold')) soundEngine.play('foldSlide');
        else if (l.includes('check')) soundEngine.play('checkKnock');
        else soundEngine.play('chipBet');
        return;
      }
    }
  }, [state]);

  const lastEmojiKey = useRef('');
  useEffect(() => {
    const last = emojiEvents[emojiEvents.length - 1];
    if (last && last.key !== lastEmojiKey.current) {
      lastEmojiKey.current = last.key;
      if (emojiOn) soundEngine.play('emojiPop');
    }
  }, [emojiEvents, emojiOn]);

  // ---- show one / both / muck window after an unpaid fold-win ----
  const log = state?.lastHandLog ?? null;
  const logHandId = log?.handId ?? null;
  const myId = conn.playerId;
  const iWonUnshown = useMemo(() => {
    if (!log || !me || !me.holeCards || me.holeCards.length < 2) return false;
    if (me.shownCardIndices && me.shownCardIndices.length > 0) return false;
    return log.winners.some((w) => w.playerId === myId && !w.handName);
  }, [log, me, myId]);
  useEffect(() => {
    if (logHandId && iWonUnshown) setShowPanelHand((cur) => (cur === logHandId ? cur : logHandId));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [logHandId]);
  const closeShowPanel = useCallback(() => setShowPanelHand(null), []);

  const invite = useCallback(() => {
    void copyText(roomUrl(roomCode)).then((ok) => {
      if (!ok) return;
      setInviteCopied(true);
      window.setTimeout(() => setInviteCopied(false), 1800);
    });
  }, [roomCode]);

  // ---- derived UI ----
  const toggleSound = () => {
    const next = !soundOn;
    soundEngine.setMuted(!next);
    if (next) soundEngine.unlock();
    setSoundOn(next);
  };
  const toggleEmoji = () => {
    const next = !emojiOn;
    window.localStorage.setItem(EMOJI_MUTE_KEY, String(!next));
    setEmojiOn(next);
  };

  const seatedCount = state ? state.seats.filter((s) => s !== null).length : 0;
  const canStart = !!state && (state.street === 'waiting' || state.street === 'showdown') && seatedCount >= 2 && !state.isPaused;

  const overlay =
    state && state.street === 'waiting' && state.board.length === 0 ? (
      <div className="hud-waiting">
        {seatedCount < 2 ? (
          <p>Warte auf Mitspieler — teile den Link.</p>
        ) : me?.isHost && canStart ? (
          <button type="button" className="hud-btn hud-btn--call" onClick={() => send({ type: 'admin:startHand' })}>
            Hand starten
          </button>
        ) : (
          <p>Warte auf den Host …</p>
        )}
      </div>
    ) : null;

  const heroOverlay = (
    <AnimatePresence>
      {showPanelHand && me?.holeCards && me.holeCards.length >= 2 && (
        <ShowCardsBar key={showPanelHand} handId={showPanelHand} cards={me.holeCards} send={send} onDone={closeShowPanel} />
      )}
    </AnimatePresence>
  );

  const heroCaption =
    state && me && me.holeCards && me.holeCards.length >= 2 ? (
      <HandStrengthCaption hole={me.holeCards} board={state.board} folded={me.status === 'folded'} />
    ) : undefined;

  const floorStyle: CSSProperties | undefined = floor
    ? { backgroundImage: `linear-gradient(var(--salon-floor-tint), var(--salon-floor-tint)), url(${floor})` }
    : undefined;

  return (
    <div className="hud-room" style={floorStyle} onPointerDown={() => soundEngine.unlock()}>
      <div className="hud-stage-dock">
        {state && (
          <TableStage
            state={state}
            mySeatIndex={mySeatIndex}
            emojiEvents={emojiEvents}
            emojiMuted={!emojiOn}
            showBB={showBB}
            onToggleBB={() => setShowBB((v) => !v)}
            onEmptySeat={(i) => setJoinSeat(i)}
            onOwnSeat={() => setWheelOpen(true)}
            overlay={overlay}
            heroCaption={heroCaption}
            heroOverlay={heroOverlay}
            onInvite={invite}
          />
        )}
      </div>

      {!state && (
        <div className="hud-center-note">
          {conn.fatal ? (
            <p className="hud-note hud-note--lg">{conn.fatal}</p>
          ) : conn.passwordPrompt ? (
            <PasswordGate roomCode={roomCode} wrong={conn.passwordPrompt === 'wrong'} onSubmit={conn.submitPassword} />
          ) : (
            <p className="hud-note hud-note--lg">Tisch {roomCode} wird geladen …</p>
          )}
        </div>
      )}

      <CornerPlaque
        roomCode={roomCode}
        blindsLabel={state ? `${fmtChips(state.config.smallBlind)}/${fmtChips(state.config.bigBlind)}` : '—'}
        onHome={() => navigate('/')}
      />
      <CornerControls
        soundOn={soundOn}
        emojiOn={emojiOn}
        isHost={!!me?.isHost}
        onToggleSound={toggleSound}
        onToggleEmoji={toggleEmoji}
        onLedger={() => setLedgerOpen(true)}
        onAdmin={() => setAdminOpen(true)}
      />

      {inviteCopied && (
        <div className="hud-invite-note" role="status">
          Einladungslink kopiert
        </div>
      )}

      <ToastStack status={conn.status} errors={conn.errors} dismissError={conn.dismissError} />

      {state && me && <ActionConsole state={state} me={me} showBB={showBB} send={send} />}
      {state && me && <EmojiTrigger open={wheelOpen} disabled={emojiCooling} onClick={() => setWheelOpen((o) => !o)} />}
      {state && !me && <p className="hud-spectator">Du schaust zu — tippe auf einen freien Platz, um dich zu setzen.</p>}

      <EmojiWheel open={wheelOpen} onPick={sendEmoji} onClose={() => setWheelOpen(false)} disabled={emojiCooling} />

      {state && (
        <>
          <LedgerDrawer open={ledgerOpen} onClose={() => setLedgerOpen(false)} state={state} me={me} send={send} onLeave={conn.leaveSeat} />
          {me?.isHost && <AdminDrawer open={adminOpen} onClose={() => setAdminOpen(false)} state={state} myPlayerId={conn.playerId} send={send} />}
        </>
      )}

      {joinSeat !== null && state && (
        <JoinDialog
          seatIndex={joinSeat}
          needsPassword={false}
          startingStack={state.config.startingStack}
          onCancel={() => setJoinSeat(null)}
          onJoin={(name, pw) => {
            conn.joinSeat(joinSeat, name, pw);
            setJoinSeat(null);
          }}
        />
      )}

      <div className="portrait-guard">
        <h2 style={{ fontFamily: 'var(--font-display)', margin: 0 }}>Bitte Gerät quer drehen</h2>
        <p style={{ margin: 0, color: 'var(--ivory-muted)' }}>Der Salon-Tisch braucht das Querformat.</p>
      </div>
    </div>
  );
}
