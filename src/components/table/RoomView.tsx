import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence } from 'framer-motion';
import emojis from '../../config/emojis.json';
import { soundEngine } from '../../audio/soundEngine';
import { useRoomConnection } from '../../hooks/useRoomConnection';
import { useRasterAsset } from '../../hooks/useRasterAsset';
import type { PublicTableState } from '../../types/protocol';
import AdminDrawer from '../drawers/AdminDrawer';
import LedgerDrawer from '../drawers/LedgerDrawer';
import { fmtChips } from '../common/format';
import ActionBar from './ActionBar';
import EmojiWheel from './EmojiWheel';
import JoinDialog from './JoinDialog';
import PasswordGate from './PasswordGate';
import RoomHeader from './RoomHeader';
import ShowCardsPanel from './ShowCardsPanel';
import TableStage from './TableStage';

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

export default function RoomView({ roomCode, navigate }: Props) {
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

  const overlay = state ? (
    <>
      {state.street === 'waiting' && state.board.length === 0 && (
        <div className="waiting-card">
          {seatedCount < 2 ? (
            <p>Warte auf Mitspieler — teile den Link.</p>
          ) : me?.isHost && canStart ? (
            <button className="action-btn btn-primary" onClick={() => send({ type: 'admin:startHand' })}>
              Hand starten
            </button>
          ) : (
            <p>Warte auf den Host …</p>
          )}
        </div>
      )}
      <AnimatePresence>
        {showPanelHand && me?.holeCards && me.holeCards.length >= 2 && (
          <ShowCardsPanel key={showPanelHand} handId={showPanelHand} cards={me.holeCards} send={send} onDone={closeShowPanel} />
        )}
      </AnimatePresence>
    </>
  ) : null;

  return (
    <div className="room" style={floor ? { backgroundImage: `linear-gradient(rgba(17,13,10,0.55), rgba(17,13,10,0.7)), url(${floor})` } : undefined} onPointerDown={() => soundEngine.unlock()}>
      <RoomHeader
        roomCode={roomCode}
        blindsLabel={state ? `${fmtChips(state.config.smallBlind)}/${fmtChips(state.config.bigBlind)}` : '—'}
        soundOn={soundOn}
        emojiOn={emojiOn}
        isHost={!!me?.isHost}
        onToggleSound={toggleSound}
        onToggleEmoji={toggleEmoji}
        onLedger={() => setLedgerOpen(true)}
        onAdmin={() => setAdminOpen(true)}
        onHome={() => navigate('/')}
      />

      {conn.status !== 'open' && (
        <div className="conn-banner" role="status">
          {conn.status === 'reconnecting' ? 'Verbindung getrennt — verbinde neu …' : 'Verbinde mit dem Tisch …'}
        </div>
      )}
      <div className="toasts" aria-live="polite">
        {conn.errors.map((e) => (
          <button key={e.key} className="toast" onClick={() => conn.dismissError(e.key)}>
            {e.message}
          </button>
        ))}
      </div>

      <main className="room-main">
        {state ? (
          <>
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
            />
            {!me && <p className="spectator-note">Du schaust zu — tippe auf einen freien Platz, um dich zu setzen.</p>}
          </>
        ) : (
          conn.fatal ? (
            <p className="muted loading-note">{conn.fatal}</p>
          ) : conn.passwordPrompt ? (
            <PasswordGate roomCode={roomCode} wrong={conn.passwordPrompt === 'wrong'} onSubmit={conn.submitPassword} />
          ) : (
            <p className="muted loading-note">Tisch {roomCode} wird geladen …</p>
          )
        )}
      </main>

      <div className="room-footer">{state && me && <ActionBar state={state} me={me} showBB={showBB} send={send} />}</div>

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
