import { isPublicTable, watchCasual } from '../../utils/publicCasual';
import '../../styles/publicCasual.css';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, useReducedMotion } from 'framer-motion';
import { useStagedTableState } from '../../utils/showdownStages';
import { useEmoteBar, useLoadout } from '../../cosmetics/loadoutStore';
import { BACKGROUND_SRC } from '../../cosmetics/loadout';
import { soundEngine } from '../../audio/soundEngine';
import { tableStateCues } from '../../audio/tableCues';
import { useHeroTimerTicks } from '../../hooks/useHeroTimerTicks';
import { NAME_KEY, useRoomConnection } from '../../hooks/useRoomConnection';
import { BetDraftProvider, useBetDraftController } from '../../hooks/useBetDraft';
import type { PublicTableState } from '../../types/protocol';
import AdminDrawer from '../drawers/AdminDrawer';
import LedgerDrawer from '../drawers/LedgerDrawer';
import { roomUrl, type Navigate } from '../../hooks/useRoute';
import { recordRecentRoom } from '../../utils/recentRooms';
import { copyText, fmtAmount, fmtChips } from '../common/format';
import TableStage from '../table/TableStage';
import TableEdgeGlow from '../table/TableEdgeGlow';
import { computeActionOptions } from '../common/game';
import ActionConsole from './ActionConsole';
import ChipLeaderboard from './ChipLeaderboard';
import CornerControls from './CornerControls';
import CornerPlaque from './CornerPlaque';
import { LiveHandReadout } from './HandReadout';
import { dealOrder, useDealLead } from '../../config/cardMotion';
import { preloadTableSprites } from '../../utils/assetPreloader';
import HeroMicroBar from './HeroMicroBar';
import JoinDialog from './JoinDialog';
import PasswordGate from './PasswordGate';
import ShowCardsBar from './ShowCardsBar';
import StagingBar from './StagingBar';
import ToastStack from './ToastStack';
import TurnBanner from './TurnBanner';
import TomatoButton from './TomatoButton';
import { toggleFullscreen, useMobileLayout, useTableLayoutMode } from '../../hooks/useMobileLayout';
import MobileActionDock from '../mobile/MobileActionDock';
import MobilePortraitTable from '../mobile/MobilePortraitTable';
import MobileRankingSheet from '../mobile/MobileRankingSheet';
import MobileStickerRow, { type StickerRowHandle } from '../mobile/MobileStickerRow';
import type { SentSticker } from '../../utils/stickerRow';
import { isModalOpen } from '../../utils/modalOpen';
import MobileTopHud from '../mobile/MobileTopHud';
import QuickSeat from '../mobile/QuickSeat';
import { KyotoSwitchRow } from '../ui/KyotoSwitch';
import { cardRevealMenuInput, revealTablePhase, shouldShowCardRevealMenu } from '../../utils/cardRevealMenu';
import '../../styles/kyoto-ingame.css';
import '../../styles/kyoto-atmosphere.css';
import '../../styles/kyoto-fold.css';
import '../../styles/kyoto-mobile.css';
import '../../styles/kyoto-landscape.css';
import '../../styles/kyoto-feel.css';
import '../../styles/kyoto-competitive.css';
import { clearJoinIntent, readJoinIntent, saveSummary } from '../../competitive/clientSession';
import { strikesInWindow } from '../../competitive/competitiveEngine';
import { exitTerms } from '../../competitive/exitTerms';
import { abandonOpenSession } from '../../competitive/profileStore';
import { claimTable, releaseTable } from '../../competitive/tableLock';
import { getTier } from '../../competitive/tiers';
import { bookSettlement, readProfile, updateProfile, useCompetitiveProfile } from '../../hooks/useCompetitiveProfile';
import AfkKickPopover from '../competitive/AfkKickPopover';
import CompetitiveExitModal from '../competitive/CompetitiveExitModal';
import OrbitStatus from '../competitive/OrbitStatus';
import PresenceOverlay from '../competitive/PresenceOverlay';
import { CompetitiveTableContext, type CompetitiveTableApi } from '../competitive/competitiveContext';

interface Props {
  roomCode: string;
  /** From an invite link to a public table: this person has priority there. */
  inviteKey?: string;
  navigate: Navigate;
}

const EMOJI_MUTE_KEY = 'pokerclub:emojiMuted';
/** Join errors after which a competitive buy-in goes straight back to the bankroll. */
const COMPETITIVE_JOIN_FAILURES = new Set(['RESERVATION_EXPIRED', 'TABLE_FULL', 'BUYIN_OUT_OF_RANGE', 'COMPETITIVE_JOIN_REQUIRED', 'NAME_TAKEN', 'BUYIN_REJECTED', 'INVALID_NAME']);
const EMOJI_COOLDOWN_MS = 1500;

function isTyping(t: EventTarget | null): boolean {
  if (!(t instanceof HTMLElement)) return false;
  if (t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement) return true;
  if (t instanceof HTMLInputElement) return t.type !== 'range' && t.type !== 'checkbox' && t.type !== 'button';
  return t.isContentEditable;
}

/** Page frame of a table: table stage, floating corner HUD, console, drawers, dialogs. */
export default function RoomShell({ roomCode, inviteKey, navigate }: Props) {
  const conn = useRoomConnection(roomCode, inviteKey);
  /** Code people share: with its key at a public table, so whoever uses it counts as invited. */
  const inviteCode = inviteKey ? `${roomCode}-${inviteKey}` : roomCode;
  const [hopping, setHopping] = useState(false);
  const [hopError, setHopError] = useState('');
  const hop = useRef<AbortController | null>(null);
  useEffect(() => () => hop.current?.abort(), []);
  useEffect(preloadTableSprites, []);
  async function nextTable() {
    if (hop.current) return;
    const controller = new AbortController();
    hop.current = controller;
    setHopping(true);
    setHopError('');
    try {
      const code = await watchCasual(roomCode, controller.signal);
      if (!controller.signal.aborted) {
        conn.disconnect();
        navigate('/room/' + code);
      }
    } catch (err) {
      if (!controller.signal.aborted) setHopError(err instanceof Error ? err.message : 'Bitte erneut versuchen.');
    } finally {
      hop.current = null;
      if (!controller.signal.aborted) setHopping(false);
    }
  }
  const { state: liveState, mySeatIndex, send, emojiEvents } = conn;
  const publicTable = !!liveState && isPublicTable(liveState);
  // A showdown result is played in phases (action, reveal, mark, paid); everything else is the server snapshot.
  const reducedMotion = useReducedMotion();
  const state = useStagedTableState(liveState, mySeatIndex, !!reducedMotion);
  const dealLead = useDealLead(state);
  const me = state && mySeatIndex !== null ? state.seats[mySeatIndex] ?? null : null;

  const [showBB, setShowBB] = useState(false);
  const [soundOn, setSoundOn] = useState(() => !soundEngine.isMuted());
  const emojis = useEmoteBar();
  // Equipped floor ("Kyoto bei Nacht"): only in this player's own view, set for the room and cleared on leave.
  const floor = useLoadout().background;
  useEffect(() => {
    const root = document.documentElement.style;
    if (floor) root.setProperty('--kyoto-floor', `url('${BACKGROUND_SRC[floor]}')`);
    else root.removeProperty('--kyoto-floor');
    return () => {
      root.removeProperty('--kyoto-floor');
    };
  }, [floor]);
  const [emojiOn, setEmojiOn] = useState(() => window.localStorage.getItem(EMOJI_MUTE_KEY) !== 'true');
  const [wheelOpen, setWheelOpen] = useState(false);
  /** The sticker just sent from the phone's row: it flies to the table while the others fade. */
  const [sentSticker, setSentSticker] = useState<SentSticker | null>(null);
  const stickerRow = useRef<StickerRowHandle | null>(null);
  const [ledgerOpen, setLedgerOpen] = useState(false);
  const [adminOpen, setAdminOpen] = useState(false);
  const [joinSeat, setJoinSeat] = useState<number | null>(null);
  const [emojiCooling, setEmojiCooling] = useState(false);
  // Hand whose reveal menu the hero finished with "Beide zeigen" (the menu's visibility itself is derived).
  const [revealClosedHand, setRevealClosedHand] = useState<string | null>(null);
  const [inviteCopied, setInviteCopied] = useState(false);
  const [tomatoAiming, setTomatoAiming] = useState(false);
  const [tomatoSpent, setTomatoSpent] = useState<string | null>(null);
  const [rankingOpen, setRankingOpen] = useState(false);
  // Phones get their own layout (portrait table + thumb dock); desktop viewports never match.
  const mobile = useMobileLayout();
  // One of three layouts, chosen from the usable width and height: portrait phone, action column docked right,
  // or the floating desktop console (only where it clears every seat).
  const layoutMode = useTableLayoutMode(state?.config.maxSeats ?? 9);
  const mobilePortrait = layoutMode === 'portrait';

  // ---- competitive (ranked test tables): auto seat, settlement, exit dialog, AFK vote ----
  const competitive = state?.config.mode === 'competitive' && !!state.config.competitiveTierId;
  const compTier = competitive && state?.config.competitiveTierId ? getTier(state.config.competitiveTierId) : null;
  const profile = useCompetitiveProfile();
  const [exitOpen, setExitOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [afkTarget, setAfkTarget] = useState<{ seatIndex: number; rect: DOMRect } | null>(null);
  // The lobby of another tab must not settle a table that is open here.
  useEffect(() => {
    if (readProfile().openSession?.roomCode !== roomCode) return;
    void claimTable(roomCode);
    return () => releaseTable(roomCode);
  }, [roomCode]);

  // Lobby -> table: sit down with the chosen buy-in (the server picks the chair), once per connection: a request
  // that was on its way when the connection broke is lost and has to be sent again.
  const joinSent = useRef(false);
  useEffect(() => {
    if (conn.status !== 'open') joinSent.current = false;
    if (!competitive || conn.status !== 'open' || mySeatIndex !== null || joinSent.current) return;
    const intent = readJoinIntent(roomCode);
    if (!intent) return;
    joinSent.current = true;
    conn.joinSeat(0, intent.name, undefined, { buyIn: intent.buyIn, strikesInLast24h: intent.strikesInLast24h, currentRp: intent.currentRp }, intent.matchReservationId);
  }, [competitive, conn, mySeatIndex, roomCode]);
  useEffect(() => {
    if (competitive && mySeatIndex !== null) clearJoinIntent(roomCode);
  }, [competitive, mySeatIndex, roomCode]);
  // Seat refused: the buy-in goes back to the bankroll and the player returns to the lobby.
  useEffect(() => {
    if (!competitive || mySeatIndex !== null || !readJoinIntent(roomCode)) return;
    if (!conn.errors.some((e) => COMPETITIVE_JOIN_FAILURES.has(e.code))) return;
    clearJoinIntent(roomCode);
    updateProfile(abandonOpenSession);
    conn.disconnect();
    navigate('/', { replace: true });
  }, [competitive, mySeatIndex, conn, roomCode, navigate]);

  // Settled (leave, AFK kick, disconnect): book it into the profile and show the summary in the lobby.
  const { competitiveSettlement: settlement, disconnect } = conn;
  useEffect(() => {
    if (!settlement) return;
    const summary = bookSettlement(settlement);
    // Not booked: the table repeats the end of an earlier session. A new one here goes on, otherwise it is over.
    if (!summary && readProfile().openSession?.roomCode === roomCode) return;
    if (summary) saveSummary(summary);
    clearJoinIntent(roomCode);
    disconnect();
    navigate('/', { replace: true });
  }, [settlement, roomCode, disconnect, navigate]);

  const compTableApi = useMemo<CompetitiveTableApi | null>(
    () => (competitive ? { onAfkSeat: (seatIndex, rect) => setAfkTarget({ seatIndex, rect }) } : null),
    [competitive],
  );
  const afkSeat = afkTarget && state ? state.seats[afkTarget.seatIndex] ?? null : null;
  useEffect(() => {
    if (afkTarget && (!afkSeat || !afkSeat.competitive?.isAfk)) setAfkTarget(null);
  }, [afkTarget, afkSeat]);
  const myComp = competitive ? me?.competitive ?? null : null;
  // The live server state, not the staged one: the dialog says what leaving means now.
  const exit = exitOpen && compTier && liveState && mySeatIndex !== null ? exitTerms(liveState, mySeatIndex, compTier) : null;
  const orbitStatus = myComp ? <OrbitStatus comp={myComp} compact={mobilePortrait} /> : null;
  const competitiveDrawer = competitive
    ? {
        onLeaveTable: () => {
          setLedgerOpen(false);
          setExitOpen(true);
        },
      }
    : undefined;
  const competitiveLayer =
    competitive && state ? (
      <>
        {exitOpen && compTier && myComp && exit && (
          <CompetitiveExitModal
            tier={compTier}
            comp={myComp}
            terms={exit}
            strikesInLast24h={strikesInWindow(profile.earlyLeaveTimestamps, Date.now()).length}
            leaving={leaving}
            onStay={() => setExitOpen(false)}
            onLeave={() => {
              setLeaving(true);
              conn.leaveSeat();
            }}
          />
        )}
        {afkTarget && afkSeat?.competitive?.isAfk && me && (
          <AfkKickPopover
            seat={afkSeat}
            rect={afkTarget.rect}
            myPlayerId={conn.playerId}
            onVote={() => send({ type: 'table:voteKickAfk', targetSeatIndex: afkSeat.seatIndex })}
            onClose={() => setAfkTarget(null)}
          />
        )}
        {myComp?.isAfk && <PresenceOverlay comp={myComp} onConfirm={() => send({ type: 'table:confirmPresence' })} />}
        {!me && !readJoinIntent(roomCode) && (
          <p className="hud-spectator kc-spectator">Competitive-Tische startest du in der Lobby unter Competitive.</p>
        )}
      </>
    ) : null;

  // Lobby "Zuletzt gespielt": remember this table once the player has taken a seat.
  const seatedHere = mySeatIndex !== null;
  const blindsTag = state ? `${state.config.smallBlind} / ${state.config.bigBlind} · ${state.config.maxSeats} Plätze` : null;
  useEffect(() => {
    if (seatedHere && blindsTag) recordRecentRoom(inviteCode, blindsTag);
  }, [seatedHere, blindsTag, inviteCode]);

  // ---- shared bet draft (staged chips, stepper, slider, presets, BET / RAISE) ----
  const bigBlind = state?.config.bigBlind ?? 0;
  const fmtBet = useCallback((n: number) => fmtAmount(n, bigBlind, showBB), [bigBlind, showBB]);
  const betDraft = useBetDraftController({ state, me, send, fmt: fmtBet });
  // Rotation / resize across a layout boundary: the draft, the open amount controls and the pre-action stay as
  // they are; only fresh buttons ignore taps for a moment and open drag gestures end without an action.
  const layoutChanged = betDraft.layoutChanged;
  const lastMode = useRef(layoutMode);
  useEffect(() => {
    if (lastMode.current === layoutMode) return;
    lastMode.current = layoutMode;
    layoutChanged();
  }, [layoutMode, layoutChanged]);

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
      if (e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target) || isModalOpen() || !me || !emojiOn) return;
      if (e.key === 'Escape') setWheelOpen(false);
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
  }, [me, sendEmoji, emojis, emojiOn]);

  // ---- deal / flip / show sounds from state diffs (one place, so desktop and mobile never double up) ----
  const prev = useRef<PublicTableState | null>(null);
  const cueTimers = useRef<number[]>([]);
  useEffect(() => () => cueTimers.current.forEach((t) => window.clearTimeout(t)), []);
  useEffect(() => {
    if (!state) return;
    const p = prev.current;
    prev.current = state;
    if (!p) return;
    const cues = tableStateCues(p, state, mySeatIndex);
    for (const cue of cues) {
      if (cue.at <= 0) soundEngine.play(cue.name, { gain: cue.gain });
      else cueTimers.current.push(window.setTimeout(() => soundEngine.play(cue.name, { gain: cue.gain }), cue.at));
    }
    // Seat actions (check/call/bet/raise/all-in/fold) and the pot win play their sound once per
    // event from useSeatActionEvents (TableStage), timed to the matching table motion.
  }, [state, mySeatIndex]);

  const lastEmojiKey = useRef('');
  useEffect(() => {
    const last = emojiEvents[emojiEvents.length - 1];
    if (last && last.key !== lastEmojiKey.current) {
      lastEmojiKey.current = last.key;
      if (emojiOn) soundEngine.play('stickerPop');
    }
  }, [emojiEvents, emojiOn]);

  // ---- show one / both window after an unpaid fold-win ----
  // Single source of truth for desktop and mobile: derived from the current server snapshot only. A new hand
  // (preflop / new handId) or the end of the window makes it false in the same render as the new hole cards.
  const myId = conn.playerId;
  const revealMenuOpen = shouldShowCardRevealMenu(cardRevealMenuInput(state, me, myId, revealClosedHand));
  const revealHandId = revealMenuOpen ? state?.showWindowHandId ?? null : null;
  const closeShowPanel = useCallback(() => {
    if (revealHandId) setRevealClosedHand(revealHandId);
  }, [revealHandId]);

  // ---- Tomate werfen: one earned throw (bad beat / painful fold), 2-click target choice ----
  const charge = conn.tomatoCharge;
  const chargeKey = charge ? `${charge.handId}-${charge.deadline}` : null;
  const tomatoReady = !!charge && !!me && chargeKey !== tomatoSpent;
  const expireTomato = useCallback(() => {
    setTomatoSpent(chargeKey);
    setTomatoAiming(false);
  }, [chargeKey]);
  const throwTomato = useCallback(
    (targetSeatIndex: number) => {
      soundEngine.unlock();
      send({ type: 'table:throwTomato', targetSeatIndex });
      setTomatoSpent(chargeKey);
      setTomatoAiming(false);
    },
    [send, chargeKey],
  );
  useEffect(() => {
    if (!tomatoReady) setTomatoAiming(false);
  }, [tomatoReady]);
  useEffect(() => {
    if (!tomatoAiming) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setTomatoAiming(false);
    };
    // A press anywhere but a target ring or the button itself cancels (the charge stays until it expires).
    const onDown = (e: PointerEvent) => {
      const t = e.target;
      if (t instanceof Element && t.closest('.kyoto-tomato-target, .kyoto-tomato-btn')) return;
      setTomatoAiming(false);
    };
    window.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onDown, true);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onDown, true);
    };
  }, [tomatoAiming]);
  const tomatoButton = (
    <AnimatePresence>
      {tomatoReady && charge && (
        <TomatoButton
          key={chargeKey}
          charge={charge}
          targeting={tomatoAiming}
          onToggle={() => {
            soundEngine.unlock();
            setWheelOpen(false);
            setTomatoAiming((v) => !v);
          }}
          onExpire={expireTomato}
        />
      )}
    </AnimatePresence>
  );

  // ---- Letzte Karten aufdecken: dealer only, post-hand window of a hand that ended before the river ----
  const canRevealBoard =
    !!state &&
    !!me &&
    !!state.canDealerRevealRemainingBoard &&
    state.board.length < 5 &&
    (state.rabbitHuntCards?.length ?? 0) === 0 &&
    mySeatIndex !== null &&
    mySeatIndex === state.dealerSeatIndex;
  const revealBoard = useCallback(() => {
    soundEngine.unlock();
    send({ type: 'table:revealRemainingBoard' });
  }, [send]);

  const invite = useCallback(() => {
    void copyText(roomUrl(inviteCode)).then((ok) => {
      if (!ok) return;
      setInviteCopied(true);
      window.setTimeout(() => setInviteCopied(false), 1800);
    });
  }, [inviteCode]);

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
    if (!next) setWheelOpen(false);
  };

  const heroTurn = !!state && !!me && computeActionOptions(state, me).isMyTurn;
  useHeroTimerTicks(state?.turnDeadlineTs ?? null, heroTurn);

  // ---- back to the lobby (ledger drawer): remember the room, close the socket, client-side route to "/" ----
  const exitToLobby = useCallback(() => {
    if (state) recordRecentRoom(inviteCode, `${state.config.smallBlind} / ${state.config.bigBlind} · ${state.config.maxSeats} Plätze`);
    else recordRecentRoom(inviteCode);
    setLedgerOpen(false);
    setWheelOpen(false);
    conn.disconnect();
    navigate('/');
  }, [state, inviteCode, conn, navigate]);

  const seatedCount = state ? state.seats.filter((s) => s !== null).length : 0;
  const readyCount = state?.seats.filter(s => s?.isConnected && s.stack > 0 && s.status !== 'sitting_out').length ?? 0;
  const canStart = !!state && (state.street === 'waiting' || state.street === 'showdown') && seatedCount >= 2 && !state.isPaused;

  // Phone portrait spectator: the call to action lives in the thumb zone ("Platz nehmen"), never on the felt.
  // Public tables: a server seat makes room for a person, so "Mitspielen" stays available; the room answers
  // TABLE_FULL only when the table is full.
  const openSeat = Math.max(0, state?.seats.findIndex(s => !s) ?? 0);
  const stackBB = state ? Math.round(state.config.startingStack / state.config.bigBlind) : 100;
  // At a public table only invited people (and the host) hold a link worth sharing.
  const hideInvite = competitive || (publicTable && !inviteKey);
  const busted = publicTable && !!me && me.stack === 0 && !me.hasCards;
  const playPublic = (seatIndex = openSeat) => {
    if (hop.current || conn.status !== 'open') return;
    const name = window.localStorage.getItem(NAME_KEY)?.trim();
    if (name) conn.joinSeat(seatIndex, name.slice(0, 16));
    else setJoinSeat(seatIndex);
  };
  // New players do not know "BB": spell it out once, quietly, under the button that uses it.
  const bigBlindHint = state ? (
    <small className="casual-bb" data-qa="bb-hint">
      Big Blind: <span className="tabular-nums">{fmtChips(state.config.bigBlind)}</span>
      <img src="/assets/ui/icons/coin.svg" width={12} height={12} alt="" draggable={false} />
    </small>
  ) : null;
  const watchControls = busted ? (
    <div className="casual-watch casual-watch--rebuy" data-qa="rebuy-controls">
      <span role="status">Dein Stack ist leer. Mit {stackBB} BB spielst du ab der nächsten Hand weiter.</span>
      <button className="hud-btn hud-btn--call" type="button" data-qa="casual-rebuy" disabled={conn.status !== 'open'}
        onClick={() => send({ type: 'game:requestRebuy', amount: state!.config.startingStack })}>Nachkaufen · {stackBB} BB</button>
      <button className="hud-btn" type="button" data-qa="casual-stand" onClick={() => conn.leaveSeat()}>Aufstehen</button>
      {bigBlindHint}
    </div>
  ) : state && publicTable && !me ? (
    <div className="casual-watch" data-qa="watch-controls">
      <span role="status">{hopError || (inviteKey && seatedCount === 0 ? 'Dein Tisch ist offen. Setz dich, dann geht es los.' : 'Du schaust zu.')}</span>
      <button className="hud-btn hud-btn--call" type="button" data-qa="casual-play" disabled={hopping || conn.status !== 'open'}
        onClick={() => playPublic()}>Mitspielen · {stackBB} BB</button>
      {inviteKey ? (
        <button className="hud-btn" type="button" data-qa="watch-invite" onClick={invite}>
          {inviteCopied ? 'Link kopiert' : 'Freunde einladen'}
        </button>
      ) : (
        <button className="hud-btn" type="button" data-qa="next-table" disabled={hopping} onClick={() => void nextTable()}>
          {hopping ? 'Suche …' : 'Nächster Tisch'}
        </button>
      )}
      {bigBlindHint}
    </div>
  ) : null;
  // Phone portrait: the amount row and the sticker row share one place above the buttons, so one closes the other.
  const { raiseOpen, setRaiseOpen } = betDraft;
  const openStickers = useCallback((open: boolean) => {
    if (open) {
      setSentSticker(null);
      setRaiseOpen(false);
    }
    setWheelOpen(open);
  }, [setRaiseOpen]);
  useEffect(() => {
    if (mobilePortrait && raiseOpen) setWheelOpen(false);
  }, [mobilePortrait, raiseOpen]);
  const pickSticker = (emojiId: string) => {
    setSentSticker({ id: emojiId, at: performance.now() });
    sendEmoji(emojiId);
  };
  const landSticker = () => setSentSticker((s) => s && { ...s, landedAt: performance.now() });
  const spectatorCta = mobilePortrait && !!state && !me;
  const overlay =
    state && (!publicTable || (!!me && seatedCount < 2)) && state.street === 'waiting' && state.board.length === 0 && !spectatorCta ? (
      <div className={`hud-waiting${canStart && me?.isHost && !competitive && !publicTable ? ' is-bare' : ''}`}>
        {competitive ? (
          <p>{state.isPaused ? 'Tisch pausiert' : readyCount >= 2 ? 'Die nächste Hand wird vorbereitet …'
            : me ? 'Deine Gegner nehmen Platz, gleich geht es los.' : 'Competitive-Tisch wird vorbereitet …'}</p>
        ) : publicTable ? (
          <p>{state.isPaused ? 'Tisch pausiert' : 'Dein Tisch ist offen, gleich setzt sich jemand dazu.'}</p>
        ) : seatedCount < 2 ? (
          <p>Warte auf Mitspieler. Teile den Link.</p>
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
    // Keyed by hand and phase: when the next hand is dealt or the window closes, the whole presence group is
    // replaced, so the menu unmounts at once (no exit fade over the new cards). Only "Beide zeigen" fades out.
    <AnimatePresence key={`${state?.handId ?? ''}:${revealTablePhase(state ?? { street: 'waiting', handId: '' })}`}>
      {revealMenuOpen && revealHandId && me?.holeCards && (
        <ShowCardsBar
          key={revealHandId}
          handId={revealHandId}
          cards={me.holeCards}
          shown={me.shownCardIndices ?? []}
          send={send}
          onDone={closeShowPanel}
        />
      )}
    </AnimatePresence>
  );

  const heroHand =
    state && me && me.holeCards && me.holeCards.length > 0 && me.status !== 'folded' ? (
      <LiveHandReadout key={state.handId} state={state} hole={me.holeCards} dealOrder={0} dealLead={dealLead} />
    ) : null;

  // Hero micro bar under the hole cards: hand strength (stickers: hover circles at the hero's name circle).
  const heroBar = me && heroHand ? <HeroMicroBar hand={heroHand} /> : null;

  // Table settings inside the menu (phone layouts: the top line stays free for the table).
  const menuSettings = (
    <section className="hud-section m-menu-settings">
      <h3>Einstellungen</h3>
      <KyotoSwitchRow checked={soundOn} onChange={toggleSound} label="Ton" />
      <KyotoSwitchRow checked={emojiOn} onChange={toggleEmoji} label="Sticker und Tomaten" />
      {mobile.canRequestFullscreen && <KyotoSwitchRow checked={mobile.isFullscreen} onChange={toggleFullscreen} label="Vollbild" />}
      {me?.isHost && (
        <button
          type="button"
          className="m-menu-link"
          data-qa="mobile-host"
          onClick={() => {
            setLedgerOpen(false);
            setAdminOpen(true);
          }}
        >
          Host-Steuerung
        </button>
      )}
    </section>
  );

  if (mobilePortrait) {
    // In big blinds the line reads "0,5/1 BB": the unit always belongs to the numbers in front of it.
    const inBB = (v: number) => (v / Math.max(1, bigBlind)).toLocaleString('de-DE', { maximumFractionDigits: 2 });
    const blindsOf = showBB ? inBB : fmtChips;
    const blinds = state ? `${blindsOf(state.config.smallBlind)}/${blindsOf(state.config.bigBlind)}` : '';
    const iosHint = !mobile.isStandalone && !mobile.canRequestFullscreen;
    const showMenuReveal = revealMenuOpen;
    // One tap: sit down at once with the remembered name, otherwise ask for it on the usual join dialog.
    const quickSeat = (seatIndex: number) => {
      const name = window.localStorage.getItem(NAME_KEY)?.trim();
      if (name) conn.joinSeat(seatIndex, name.slice(0, 16));
      else setJoinSeat(seatIndex);
    };
    return (
      <BetDraftProvider value={betDraft}>
      <CompetitiveTableContext.Provider value={compTableApi}>
      <div className={`m-room${competitive ? ' is-competitive' : ''}`} data-qa="mobile-room" data-layout="portrait" onPointerDown={() => soundEngine.unlock()}>
        <div className="m-floor" aria-hidden />
        <TableEdgeGlow state={state} me={me} mySeatIndex={mySeatIndex} />
        <MobileTopHud
          state={state}
          mySeatIndex={mySeatIndex}
          blindsLabel={blinds}
          showBB={showBB}
          onToggleBB={() => setShowBB((v) => !v)}
          copied={inviteCopied}
          onInvite={invite}
          onRanking={() => setRankingOpen(true)}
          onMenu={() => setLedgerOpen(true)}
          status={orbitStatus}
          hideInvite={hideInvite}
        />

        <main className="m-table-zone">
          {state ? (
            <MobilePortraitTable
              state={state}
              mySeatIndex={mySeatIndex}
              emojiEvents={emojiEvents}
              emojiMuted={!emojiOn}
              showBB={showBB}
              onEmptySeat={publicTable ? playPublic : (i) => setJoinSeat(i)}
              stickerOpen={wheelOpen}
              onStickerOpenChange={openStickers}
              stickerRow={stickerRow}
              sentSticker={sentSticker}
              overlay={overlay}
              heroCaption={
                me && me.holeCards && me.holeCards.length > 0 && me.status !== 'folded' ? (
                  <LiveHandReadout key={state.handId} state={state} hole={me.holeCards} dealOrder={dealOrder(state.seats, state.dealerSeatIndex, me.seatIndex)} dealLead={dealLead} tapPulseMs={1600} />
                ) : null
              }
              onInvite={hideInvite ? undefined : invite}
              tomatoEvents={conn.tomatoEvents}
              tomatoSound={soundOn}
              tomatoTargeting={tomatoAiming && tomatoReady}
              onTomatoTarget={throwTomato}
              canRevealBoard={canRevealBoard}
              onRevealBoard={revealBoard}
            />
          ) : (
            <div className="hud-center-note">
              {conn.fatal ? (
                <p className="hud-note hud-note--lg">{conn.fatal}</p>
              ) : conn.passwordPrompt ? (
                <PasswordGate roomCode={roomCode} prompt={conn.passwordPrompt} onSubmit={conn.submitPassword} />
              ) : (
                <p className="hud-note hud-note--lg">Tisch {roomCode} wird geladen …</p>
              )}
            </div>
          )}
        </main>

        <footer className="m-dock-zone">
          <AnimatePresence custom={sentSticker?.id ?? null}>
            {wheelOpen && me && <MobileStickerRow key="stickers" ref={stickerRow} cooling={emojiCooling} onPick={pickSticker} onLand={landSticker} />}
          </AnimatePresence>
          {tomatoReady && me && <div className="kyoto-stage m-scope m-tomato-slot">{tomatoButton}</div>}
          {showMenuReveal && me?.holeCards ? (
            <div className="kyoto-stage m-scope m-reveal">{heroOverlay}</div>
          ) : busted ? watchControls : state && me ? (
            <MobileActionDock state={state} me={me} showBB={showBB} />
          ) : publicTable ? watchControls : state && !competitive ? (
            <QuickSeat seats={state.seats} onSeat={quickSeat} />
          ) : null}
        </footer>

        <ToastStack
          status={conn.status}
          errors={conn.errors}
          dismissError={conn.dismissError}
          notice={betDraft.notice?.text ?? null}
          noticeKey={betDraft.notice?.key}
        />

        {state && (
          <>
            <MobileRankingSheet open={rankingOpen} onClose={() => setRankingOpen(false)} state={state} mySeatIndex={mySeatIndex} showBB={showBB} />
            <LedgerDrawer
              open={ledgerOpen}
              onClose={() => setLedgerOpen(false)}
              state={state}
              me={me}
              send={send}
              onLeave={conn.leaveSeat}
              showBB={showBB}
              onExitToLobby={exitToLobby}
              competitive={competitiveDrawer}
              sheet
              extras={menuSettings}
              note={
                iosHint ? (
                  <p className="m-ios-hint" data-qa="ios-hint">
                    Ohne Browser-Leisten spielen: Teilen → Zum Home-Bildschirm
                  </p>
                ) : null
              }
            />
            {me?.isHost && <AdminDrawer open={adminOpen} onClose={() => setAdminOpen(false)} state={state} myPlayerId={conn.playerId} send={send} sheet />}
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
        {competitiveLayer}
      </div>
      </CompetitiveTableContext.Provider>
      </BetDraftProvider>
    );
  }

  // Action column docked right: `flat` is the phone on its side, otherwise a desktop window with a crowded table.
  const column = layoutMode === 'landscape' || layoutMode === 'column';
  const flat = layoutMode === 'landscape';
  return (
    <BetDraftProvider value={betDraft}>
    <CompetitiveTableContext.Provider value={compTableApi}>
    <div className={`hud-room${column ? ' is-column' : ''}${flat ? ' is-mobile-landscape' : ''}${competitive ? ' is-competitive' : ''}`} data-layout={layoutMode} onPointerDown={() => soundEngine.unlock()}>
      <TableEdgeGlow state={state} me={me} mySeatIndex={mySeatIndex} />
      {state && (
        <TableStage
          state={state}
          mySeatIndex={mySeatIndex}
          emojiEvents={emojiEvents}
          emojiMuted={!emojiOn}
          showBB={showBB}
          onEmptySeat={publicTable ? playPublic : (i) => setJoinSeat(i)}
          stickerOpen={wheelOpen}
          onStickerOpenChange={setWheelOpen}
          onStickerPick={sendEmoji}
          stickerCooling={emojiCooling}
          overlay={overlay}
          heroOverlay={heroOverlay}
          heroCaption={heroBar}
          heroStagingBar={<StagingBar variant="table" />}
          onInvite={hideInvite ? undefined : invite}
          tomatoEvents={conn.tomatoEvents}
          tomatoSound={soundOn}
          tomatoTargeting={tomatoAiming && tomatoReady}
          onTomatoTarget={throwTomato}
          tomatoButton={tomatoButton}
          canRevealBoard={canRevealBoard}
          onRevealBoard={revealBoard}
        />
      )}

      {!state && (
        <div className="hud-center-note">
          {conn.fatal ? (
            <p className="hud-note hud-note--lg">{conn.fatal}</p>
          ) : conn.passwordPrompt ? (
            <PasswordGate roomCode={roomCode} prompt={conn.passwordPrompt} onSubmit={conn.submitPassword} />
          ) : (
            <p className="hud-note hud-note--lg">Tisch {roomCode} wird geladen …</p>
          )}
        </div>
      )}

      <CornerPlaque
        roomCode={inviteCode}
        blindsLabel={state ? `${fmtChips(state.config.smallBlind)} / ${fmtChips(state.config.bigBlind)}` : ''}
        showBB={showBB}
        copied={inviteCopied}
        onCopy={invite}
        onToggleBB={() => setShowBB((v) => !v)}
        status={orbitStatus}
        hideInvite={hideInvite}
      />
      {state && <TurnBanner state={state} mySeatIndex={mySeatIndex} />}
      <CornerControls
        soundOn={soundOn}
        emojiOn={emojiOn}
        isHost={!!me?.isHost}
        onToggleSound={toggleSound}
        onToggleEmoji={toggleEmoji}
        onLedger={() => setLedgerOpen(true)}
        onAdmin={() => setAdminOpen(true)}
        onRanking={flat ? () => setRankingOpen(true) : undefined}
        compact={flat}
      />

      <ToastStack
        status={conn.status}
        errors={conn.errors}
        dismissError={conn.dismissError}
        notice={betDraft.notice?.text ?? null}
        noticeKey={betDraft.notice?.key}
      />


      {state && me && !busted && <ActionConsole state={state} me={me} showBB={showBB} column={column} />}
      {state && !flat && <ChipLeaderboard state={state} mySeatIndex={mySeatIndex} showBB={showBB} heroTurn={heroTurn} />}
      {state && flat && (
        <MobileRankingSheet open={rankingOpen} onClose={() => setRankingOpen(false)} state={state} mySeatIndex={mySeatIndex} showBB={showBB} sheet={false} />
      )}
      {watchControls}
      {state && !me && !competitive && !publicTable && (
        <p className="hud-spectator">
          Du schaust zu. Wähle einen freien Platz.
        </p>
      )}

      {state && (
        <>
          <LedgerDrawer
            open={ledgerOpen}
            onClose={() => setLedgerOpen(false)}
            state={state}
            me={me}
            send={send}
            onLeave={conn.leaveSeat}
            showBB={showBB}
            onExitToLobby={exitToLobby}
            competitive={competitiveDrawer}
            extras={flat ? menuSettings : undefined}
          />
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

      {competitiveLayer}

    </div>
    </CompetitiveTableContext.Provider>
    </BetDraftProvider>
  );
}
