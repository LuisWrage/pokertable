import { canVibrate } from '#platform/phone';
import { isIntroRound, isPublicTable } from '../../../shared/utils/tableCodes';
import { lazy, Suspense, useCallback, useEffect, useEffectEvent, useMemo, useRef, useState, type ComponentType } from 'react';
import { AnimatePresence } from 'framer-motion';
import { useStagedTableState } from '../../utils/showdownStages';
import { soundEngine } from '../../audio/soundEngine';
import { feel, setFeelsOn, useFeelsOn } from '../../utils/feel';
import { requestRebuy } from '../../room/rebuy';
import { useTimeReserve } from '../../hooks/useTimeReserve';
import { useHeroTimerTicks } from '../../hooks/useHeroTimerTicks';
import { useRoomConnection, type RoomConnection } from '../../hooks/useRoomConnection';
import { useCompetitiveSession } from '../../hooks/useCompetitiveSession';
import { useNextTable } from '../../hooks/useNextTable';
import { useSwipeArrival } from '../../room/tableSwipe';
import { useThreeCardHand } from '../../hooks/useThreeCardHand';
import { useStickers } from '../../hooks/useStickers';
import { useTableSounds } from '../../hooks/useTableSounds';
import { useTomatoThrow } from '../../hooks/useTomatoThrow';
import { NAME_KEY } from '../../room/roomSession';
import { deviceStore } from '../../utils/browserStorage';
import { BetDraftProvider, useBetDraftController } from '../../hooks/useBetDraft';
import AdminDrawer from '../drawers/AdminDrawer';
import LedgerDrawer from '../drawers/LedgerDrawer';
import type { Navigate } from '../../hooks/useRoute';
import { recordRecentRoom } from '../../utils/recentRooms';
import { fmtAmount, fmtInt } from '../../../shared/utils/format';
import TableStage from '../table/TableStage';
import TableEdgeGlow from '../table/TableEdgeGlow';
import { computeActionOptions } from '../common/game';
import ActionConsole from './ActionConsole';
import ChipLeaderboard from './ChipLeaderboard';
import CornerControls from './CornerControls';
import CornerPlaque from './CornerPlaque';
import { LiveHandReadout } from './HandReadout';
import { dealOrder, useDealLead } from '../../config/cardMotion';
import { preloadTables, preloadTableSprites } from '../../utils/assetPreloader';
import HeroMicroBar from './HeroMicroBar';
import HudIcon from './HudIcon';
import JoinDialog from './JoinDialog';
import ShowCardsBar from './ShowCardsBar';
import StagingBar from './StagingBar';
import PasswordGate from './PasswordGate';
import RoomGate from './RoomGate';
import TableGate from './TableGate';
import ToastStack from './ToastStack';
import TwiceChoice, { choosesTwice } from './TwiceChoice';
import { choosesDeal, DealChoice, DiscardNote } from './ThreeCardPrompts';
import TurnBanner from './TurnBanner';
import TomatoButton from './TomatoButton';
import QrWindow from './QrWindow';
import WaitingNote from './WaitingNote';
import WatchControls from './WatchControls';
import { toggleFullscreen, useMobileLayout, useTableLayoutMode } from '../../hooks/useMobileLayout';
import MobileActionDock from '../mobile/MobileActionDock';
import MobilePortraitTable from '../mobile/MobilePortraitTable';
import MobileRankingSheet from '../mobile/MobileRankingSheet';
import MobileStickerRow, { type StickerRowHandle } from '../mobile/MobileStickerRow';
import MobileTopHud from '../mobile/MobileTopHud';
import QuickSeat from '../mobile/QuickSeat';
import { pickQuickSeat } from '../mobile/pickQuickSeat';
import { KyotoSwitchRow } from '../ui/KyotoSwitch';
import { cardRevealMenuInput, revealTablePhase, shouldShowCardRevealMenu } from '../../utils/cardRevealMenu';
import { getTier } from '../../../shared/competitive/tiers';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import SocialNotices from '../social/SocialNotices';
import { ShareHandButton } from '../replay/ShareHand';
import { useEvening } from '../evening/useEvening';
import { useBringsParty, useInvites, useSeenByFriends, useShareHand, usePlayerWindow, useWornFloor } from './roomParts';
import { arrived, comesToPlay } from '../../room/arrival';
import { TablePlayersContext } from '../social/playerContext';
import { readJoinIntent } from '../../competitive/clientSession';
import CompetitiveLayer, { type AfkTarget } from '../competitive/CompetitiveLayer';
import TournamentStatus from './TournamentStatus';
import OrbitStatus from '../competitive/OrbitStatus';
import { CompetitiveTableContext, type CompetitiveTableApi } from '../competitive/competitiveContext';
import ErrorBoundary from '../common/ErrorBoundary';
import SuitColorChoice from '../common/SuitColorChoice';
import type { CroupierProps } from '../croupier/Croupier';
import { introFromRanked } from '../../croupier/introRound';
import { isPlaying } from '../../croupier/lessons';
import { CROUPIER_NAME } from '../../croupier/name';
import { progress, useCroupierProgress } from '../../croupier/introProgress';
import { useHandCount } from '../../croupier/useLessons';

/** The helper for new players. A table without him still plays: neither a missing file nor an error in him stops a hand. */
const Croupier = lazy<ComponentType<CroupierProps>>(() => import('../croupier/Croupier').catch(() => ({ default: () => null })));

interface Props {
  roomCode: string;
  /** From an invite link to a public table: this person has priority there. */
  inviteKey?: string;
  navigate: Navigate;
}

/** A table and its connection. The question for the password lies above whatever the room shows, so it can go while the table is already there. */
export default function RoomShell(props: Props) {
  const conn = useRoomConnection(props.roomCode, props.inviteKey);
  return (
    <>
      <Room {...props} conn={conn} />
      <AnimatePresence>
        {conn.passwordPrompt && <PasswordGate key="password" prompt={conn.passwordPrompt} onSubmit={conn.submitPassword} onLobby={() => props.navigate('/')} />}
      </AnimatePresence>
    </>
  );
}

/** Page frame of a table: table stage, floating corner HUD, console, drawers, dialogs. */
function Room({ roomCode, inviteKey, navigate, conn }: Props & { conn: RoomConnection }) {
  /** Code people share: with its key at a public table, so whoever uses it counts as invited. */
  const inviteCode = inviteKey ? `${roomCode}-${inviteKey}` : roomCode;
  const search = useNextTable(roomCode, conn.disconnect, navigate);
  useEffect(() => { preloadTableSprites(); preloadTables(); }, []);
  const { state: liveState, mySeatIndex, send, emojiEvents } = conn;
  const publicTable = !!liveState && isPublicTable(liveState);
  // A showdown result is played in phases (action, reveal, mark, paid); everything else is the server snapshot.
  const reducedMotion = useReducedMotion();
  const state = useStagedTableState(liveState, mySeatIndex, !!reducedMotion);
  const dealLead = useDealLead(state);
  const me = state && mySeatIndex !== null ? state.seats[mySeatIndex] ?? null : null;

  const threeCards = useThreeCardHand(state, me, send);
  const [showBB, setShowBB] = useState(false);
  const toggleBB = () => {
    feel('step');
    setShowBB((v) => !v);
  };
  useWornFloor();
  const stickers = useStickers(me !== null, send);
  const { soundOn, toggleSound } = useTableSounds(state, mySeatIndex, emojiEvents, stickers.on);
  const tomato = useTomatoThrow(conn.tomatoCharge, me !== null, send);
  const stickerRow = useRef<StickerRowHandle | null>(null);
  const [ledgerOpen, setLedgerOpen] = useState(false);
  const [adminOpen, setAdminOpen] = useState(false);
  const [joinSeat, setJoinSeat] = useState<number | null>(null);
  // Hand whose reveal menu the hero finished with "Beide zeigen" (the menu's visibility itself is derived).
  const [revealClosedHand, setRevealClosedHand] = useState<string | null>(null);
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
  const [exitOpen, setExitOpen] = useState(false);
  const [afkTarget, setAfkTarget] = useState<AfkTarget | null>(null);
  const closeAfkVote = useCallback(() => setAfkTarget(null), []);
  useCompetitiveSession(roomCode, competitive, conn, navigate);
  const compTableApi = useMemo<CompetitiveTableApi | null>(
    () => (competitive ? { onAfkSeat: (seatIndex, rect) => setAfkTarget({ seatIndex, rect }) } : null),
    [competitive],
  );
  // ---- the window of a player: stools and both rankings open it (components/social/) ----
  const closeRanking = useCallback(() => setRankingOpen(false), []);
  const { tablePlayers, playerWindow } = usePlayerWindow(roomCode, closeRanking);

  const myComp = competitive ? me?.competitive ?? null : null;
  const tournament = state?.tournament;
  const phone = mobilePortrait || layoutMode === 'landscape';
  const cornerStatus = myComp ? <OrbitStatus comp={myComp} compact={phone} /> : tournament ? <TournamentStatus tournament={tournament} compact={phone} /> : null;
  const competitiveDrawer = competitive
    ? {
        onLeaveTable: () => {
          setLedgerOpen(false);
          setExitOpen(true);
        },
      }
    : undefined;
  const competitiveLayer = compTier && state && (
    <CompetitiveLayer
      tier={compTier}
      state={state}
      me={me}
      conn={conn}
      exitOpen={exitOpen}
      onExitClose={() => setExitOpen(false)}
      afkTarget={afkTarget}
      onAfkClose={closeAfkVote}
    />
  );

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

  // ---- show one / both window after an unpaid fold-win ----
  // Single source of truth for desktop and mobile: derived from the current server snapshot only. A new hand
  // (preflop / new handId) or the end of the window makes it false in the same render as the new hole cards.
  const myId = conn.playerId;
  const revealMenuOpen = shouldShowCardRevealMenu(cardRevealMenuInput(state, me, myId, revealClosedHand));
  const revealHandId = revealMenuOpen ? state?.showWindowHandId ?? null : null;
  const closeShowPanel = useCallback(() => {
    if (revealHandId) setRevealClosedHand(revealHandId);
  }, [revealHandId]);

  const tomatoButton = (
    <AnimatePresence>
      {tomato.charge && (
        <TomatoButton
          key={tomato.chargeKey}
          charge={tomato.charge}
          motif={me?.throw ?? 'tomato'}
          targeting={tomato.aiming}
          onToggle={() => {
            soundEngine.unlock();
            stickers.setOpen(false);
            feel('step');
            tomato.setAiming((v) => !v);
          }}
          onExpire={tomato.expire}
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

  // ---- friends: they are asked over from here, and a party follows whoever leads it to this table ----
  const { invite, inviteCopied, inviteFriends } = useInvites(inviteCode);
  useBringsParty(inviteCode, seatedHere);
  useSeenByFriends(roomCode, seatedHere);
  const sharing = useShareHand(conn);

  // ---- Floppy: whether the call that just lost was right, as long as no new hand runs ----
  const [lastHand] = conn.keptHands;
  const lostCall = (state && !isPlaying(state) && lastHand?.handId === state.lastHandLog?.handId && lastHand?.lostCall) || null;
  const askForHands = useCallback(() => send({ type: 'hand:list' }), [send]);

  // ---- derived UI ----
  const heroTurn = !!state && !!me && computeActionOptions(state, me).isMyTurn;
  const offersTime = useTimeReserve(state, me);
  useHeroTimerTicks(state?.turnDeadlineTs ?? null, state ? (state.turnTotalSec ?? state.config.turnTimerSec) : 0, heroTurn && !betDraft.decided);
  const vibrates = useFeelsOn();

  // ---- back to the lobby (ledger drawer): remember the room, close the socket, client-side route to "/" ----
  const exitToLobby = useCallback(() => {
    if (state) recordRecentRoom(inviteCode, `${state.config.smallBlind} / ${state.config.bigBlind} · ${state.config.maxSeats} Plätze`);
    else recordRecentRoom(inviteCode);
    setLedgerOpen(false);
    conn.disconnect();
    navigate('/');
  }, [state, inviteCode, conn, navigate]);
  // A private round ends with a look back, wherever somebody leaves it.
  const evening = useEvening(conn, navigate, exitToLobby);
  const { worth: worthLookingBack, lookBack } = evening;
  const exitRound = () => {
    if (!worthLookingBack) return exitToLobby();
    setLedgerOpen(false);
    lookBack();
  };
  const [qrOpen, setQrOpen] = useState(false);

  // Phone portrait spectator: the call to action lives in the thumb zone ("Platz nehmen"), never on the felt.
  // Public tables: a server seat makes room for a person, so "Mitspielen" stays available; the room answers
  // TABLE_FULL only when the table is full.
  const openSeat = Math.max(0, state?.seats.findIndex(s => !s) ?? 0);
  // At a public table only invited people (and the host) hold a link worth sharing.
  const hideInvite = competitive || !!tournament || (publicTable && !inviteKey);
  const busted = !competitive && !!me && me.stack === 0 && !me.hasCards;
  const lost = conn.status !== 'open';
  // One tap sits down with the remembered name; without one, the dialog asks for it.
  const sitDown = (seatIndex: number, anySeat = false) => {
    const name = deviceStore.getItem(NAME_KEY)?.trim();
    if (name) conn.joinSeat(seatIndex, name.slice(0, 16), anySeat ? { anySeat } : undefined);
    else setJoinSeat(seatIndex);
  };
  const playPublic = (seatIndex = openSeat) => {
    if (search.searching || lost) return;
    sitDown(seatIndex);
  };
  const watchControls = state && tournament && (!me || me.place) ? (
    <p className="hud-line" role="status" data-qa="tournament-out">
      {tournament.over ? 'Das Turnier ist vorbei.' : me ? `Du bist raus: Platz ${me.place} von ${tournament.field}. Schau zu, wer gewinnt.` : 'Das Turnier läuft. Du schaust zu.'}
    </p>
  ) : competitive && !me && !readJoinIntent(roomCode) ? (
    <p className="hud-line" role="status" data-qa="competitive-watch">Du schaust zu. Mitspielen geht nur über die Lobby.</p>
  ) : state && !tournament && (busted || (publicTable && !me)) ? (
    <WatchControls
      state={state}
      busted={busted && me}
      invited={!!inviteKey}
      connected={!lost}
      search={search}
      inviteCopied={inviteCopied}
      onPlay={() => playPublic()}
      onRebuy={() => requestRebuy(state, me, send)}
      onStandUp={conn.leaveSeat}
      onInvite={invite}
    />
  ) : null;
  const moreTime = offersTime ? () => send({ type: 'game:moreTime', handId: state!.handId }) : undefined;
  // Phone portrait: the amount row and the sticker row share one place above the buttons, so one closes the other.
  const { raiseOpen, setRaiseOpen } = betDraft;
  const { open: stickersOpen, setOpen: setStickersOpen, setSent: setSentSticker } = stickers;
  const openStickers = useCallback((open: boolean) => {
    if (open) {
      setSentSticker(null);
      setRaiseOpen(false);
    }
    setStickersOpen(open);
  }, [setRaiseOpen, setSentSticker, setStickersOpen]);
  useEffect(() => {
    if (mobilePortrait && raiseOpen) setStickersOpen(false);
  }, [mobilePortrait, raiseOpen, setStickersOpen]);
  // ---- Floppy, the little croupier (components/croupier/): new players learn the game in a round of their own ----
  const introRound = isIntroRound(roomCode);
  const croupierOn = useCroupierProgress().on;
  const [croupierSpeaks, setCroupierSpeaks] = useState(false);
  useHandCount(state, me);
  const satDown = useRef(false);
  const sitDownOnce = useEffectEvent(() => {
    if (satDown.current) return;
    satDown.current = true;
    sitDown(openSeat, true);
  });
  // New players and whoever comes with a party want to play, not to look on.
  const [arriving] = useState(() => comesToPlay(roomCode));
  const seatWaits = (introRound || arriving) && !lost && !!state && !me;
  useEffect(() => {
    if (seatWaits) sitDownOnce();
  }, [seatWaits]);
  useEffect(() => {
    if (seatedHere) arrived();
  }, [seatedHere]);
  const croupierAway =
    !!state?.dealChoice || !!state?.discard || !!state?.twiceOffer || offersTime || stickersOpen || ledgerOpen || adminOpen || rankingOpen || exitOpen || !!afkTarget || !!playerWindow || !!inviteFriends || sharing.open || joinSeat !== null || busted || (mobilePortrait && (raiseOpen || !!tomato.charge));
  const offersShare = !!me && sharing.offers(state);
  const croupier = state && me && (
    <ErrorBoundary instead={null}>
      <Suspense fallback={null}>
        <Croupier
          state={state}
          me={me}
          fmt={fmtBet}
          layout={layoutMode}
          intro={introRound}
          ranked={introRound && introFromRanked()}
          away={croupierAway}
          sharing={offersShare}
          lifted={croupierSpeaks}
          onLift={setCroupierSpeaks}
          onNextTable={introFromRanked() ? exitToLobby : () => void search.next()}
          lostCall={lostCall}
          onAsk={askForHands}
        />
      </Suspense>
    </ErrorBoundary>
  );
  const croupierSwitch = me && <KyotoSwitchRow checked={croupierOn} onChange={progress.switchOn} label={CROUPIER_NAME} note="Der kleine Croupier erklärt dir das Spiel" />;
  const cardColors = (
    <div className="kd-colors" data-qa="card-colors">
      <p className="kd-card-title">Kartenfarben</p>
      <SuitColorChoice />
    </div>
  );
  const spectatorCta = mobilePortrait && !!state && !me;
  const seatedCount = state?.seats.filter((s) => s !== null).length ?? 0;
  const waiting = !!state && state.street === 'waiting' && state.board.length === 0 && (!publicTable || (!!me && seatedCount < 2));
  const overlay = waiting && !spectatorCta ? (
    <WaitingNote state={state} me={me} competitive={competitive} publicTable={publicTable} inviteCode={inviteCode} onQr={() => setQrOpen(true)} onLookBack={worthLookingBack ? lookBack : undefined} onStart={() => send({ type: 'admin:startHand' })} />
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

  /** What stands beside the own stool, in the dock or in the column once a hand is over. */
  const afterHand = (
    <div className="after-hand">
      {heroOverlay}
      {offersShare && <ShareHandButton open={sharing.open} below={revealMenuOpen} onOpen={sharing.toggle} />}
    </div>
  );

  const discardNote = state && threeCards?.gone === null ? <DiscardNote state={state} /> : null;
  const heroHand =
    threeCards ? layoutMode === 'desktop' && discardNote : state && me && me.holeCards && me.holeCards.length > 0 && me.status !== 'folded' ? (
      <LiveHandReadout key={state.handId} state={state} hole={me.holeCards} dealOrder={0} dealLead={dealLead} />
    ) : null;

  // Hero micro bar under the hole cards: hand strength (stickers: hover circles at the hero's name circle).
  const heroBar = me && heroHand ? <HeroMicroBar hand={heroHand} /> : null;

  // Table settings inside the menu (phone layouts: the top line stays free for the table).
  const menuSettings = (
    <section className="hud-section">
      <h3>Einstellungen</h3>
      <div className="kd-card kd-rows">
        <KyotoSwitchRow checked={soundOn} onChange={toggleSound} label="Ton" />
        {canVibrate && <KyotoSwitchRow checked={vibrates} onChange={setFeelsOn} label="Vibrieren" note="Wenn du dran bist, spielst oder gewinnst" />}
        <KyotoSwitchRow checked={stickers.on} onChange={stickers.toggle} label="Sticker und Würfe" />
        {croupierSwitch}
        {cardColors}
        {mobile.canRequestFullscreen && <KyotoSwitchRow checked={mobile.isFullscreen} onChange={toggleFullscreen} label="Vollbild" />}
        {me?.isHost && (
          <button
            type="button"
            className="kd-row-link"
            data-qa="mobile-host"
            onClick={() => {
              setLedgerOpen(false);
              setAdminOpen(true);
            }}
          >
            Host-Steuerung
            <HudIcon name="more" size={18} stroke={1.5} />
          </button>
        )}
      </div>
    </section>
  );

  const toasts = (
    <ToastStack
      connecting={!state && lost}
      errors={conn.errors}
      dismissError={conn.dismissError}
      notice={betDraft.notice?.text ?? ((me && search.error) || null)}
      noticeKey={betDraft.notice?.key}
    >
      {evening.notice}
      <SocialNotices navigate={navigate} table={inviteCode} />
    </ToastStack>
  );

  const nextTableOnItsWay = useSwipeArrival(roomCode, state, !!conn.fatal || !!conn.passwordPrompt);
  if (!state && nextTableOnItsWay) return null;
  if (!state) {
    return conn.passwordPrompt ? (
      <RoomGate />
    ) : (
      <TableGate fatal={conn.fatal} onRetry={conn.retry} onLobby={() => navigate('/')} />
    );
  }

  // The chair the player tapped, or the one whose name the server just refused.
  const askNameFor = joinSeat ?? conn.nameRefusal?.seatIndex ?? null;
  const joinDialog = askNameFor !== null && (
    <JoinDialog
      key="join"
      seatIndex={askNameFor}
      problem={conn.nameRefusal?.message}
      startingStack={state.config.startingStack}
      onCancel={() => {
        setJoinSeat(null);
        conn.dismissNameRefusal();
      }}
      onJoin={(name) => {
        conn.joinSeat(askNameFor, name);
        setJoinSeat(null);
      }}
    />
  );

  const windows = (
    <>
      <AnimatePresence>{joinDialog}</AnimatePresence>
      {competitiveLayer}
      {inviteFriends}
      {sharing.window}
      {playerWindow}
      <AnimatePresence>{qrOpen && <QrWindow key="qr" code={inviteCode} onClose={() => setQrOpen(false)} />}</AnimatePresence>
      {evening.recap}
    </>
  );

  if (mobilePortrait) {
    // In big blinds the line reads "0,5 / 1 BB": the unit always belongs to the numbers in front of it.
    const inBB = (v: number) => (v / Math.max(1, bigBlind)).toLocaleString('de-DE', { maximumFractionDigits: 2 });
    const blindsOf = showBB ? inBB : fmtInt;
    const blinds = `${blindsOf(state.config.smallBlind)} / ${blindsOf(state.config.bigBlind)}`;
    const iosHint = !mobile.isStandalone && !mobile.canRequestFullscreen;
    return (
      <BetDraftProvider value={betDraft}>
      <CompetitiveTableContext.Provider value={compTableApi}>
      <TablePlayersContext.Provider value={tablePlayers}>
      <div className={`m-room${competitive ? ' is-competitive' : ''}`} data-qa="mobile-room" data-layout="portrait" onPointerDown={() => soundEngine.unlock()}>
        <div className="m-floor" data-room-floor aria-hidden />
        <TableEdgeGlow state={state} me={me} mySeatIndex={mySeatIndex} />
        <MobileTopHud
          state={state}
          mySeatIndex={mySeatIndex}
          lost={lost}
          blindsLabel={blinds}
          showBB={showBB}
          onToggleBB={toggleBB}
          copied={inviteCopied}
          onInvite={invite}
          onRanking={() => setRankingOpen(true)}
          onMenu={() => setLedgerOpen(true)}
          status={cornerStatus}
          hideInvite={hideInvite}
          challengeSteps={conn.challengeSteps}
        />

        <main className="m-table-zone" data-room-table>
          <MobilePortraitTable
            state={state}
            mySeatIndex={mySeatIndex}
            emojiEvents={emojiEvents}
            emojiMuted={!stickers.on}
            showBB={showBB}
            onEmptySeat={tournament || competitive ? undefined : publicTable ? playPublic : (i) => setJoinSeat(i)}
            stickerOpen={stickersOpen}
            onStickerOpenChange={openStickers}
            stickerRow={stickerRow}
            sentSticker={stickers.sent}
            overlay={overlay}
            heroCaption={
              me && !threeCards && me.holeCards && me.holeCards.length > 0 && me.status !== 'folded' ? (
                <LiveHandReadout key={state.handId} state={state} hole={me.holeCards} dealOrder={dealOrder(state.seats, state.dealerSeatIndex, me.seatIndex)} dealLead={dealLead} tapPulseMs={1600} />
              ) : null
            }
            threeCards={threeCards}
            onInvite={hideInvite ? undefined : invite}
            tomatoEvents={conn.tomatoEvents}
            tomatoSound={soundOn}
            tomatoTargeting={tomato.aiming}
            onTomatoTarget={tomato.throwAt}
            canRevealBoard={canRevealBoard}
            onRevealBoard={revealBoard}
            croupierSpeaks={croupierSpeaks}
          />
        </main>

        <footer className="m-dock-zone">
          <AnimatePresence custom={stickers.sent?.id ?? null}>
            {stickersOpen && me && <MobileStickerRow key="stickers" ref={stickerRow} cooling={stickers.cooling} onPick={stickers.pickFromRow} onLand={stickers.landed} />}
          </AnimatePresence>
          {tomato.charge && <div className="kyoto-stage m-scope m-tomato-slot">{tomatoButton}</div>}
          {busted && !revealMenuOpen ? watchControls : (revealMenuOpen && me?.holeCards) || offersShare ? (
            <div className="m-reveal">{afterHand}</div>
          ) : choosesDeal(state, me) ? (
            <DealChoice state={state} send={send} place="phone" />
          ) : choosesTwice(state, me) ? (
            <TwiceChoice state={state} send={send} place="phone" />
          ) : discardNote ? (
            discardNote
          ) : me ? (
            <MobileActionDock state={state} me={me} showBB={showBB} onMoreTime={moreTime} />
          ) : publicTable || tournament || competitive ? watchControls : (
            <QuickSeat seats={state.seats} onSeat={sitDown} />
          )}
        </footer>

        {croupier}
        {toasts}

        <MobileRankingSheet open={rankingOpen} onClose={() => setRankingOpen(false)} state={state} mySeatIndex={mySeatIndex} showBB={showBB} />
        <LedgerDrawer
          open={ledgerOpen}
          onClose={() => setLedgerOpen(false)}
          state={state}
          me={me}
          send={send}
          onLeave={conn.leaveSeat}
          onExitToLobby={exitRound}
          competitive={competitiveDrawer}
          hands={me ? conn : undefined}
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

        {windows}
      </div>
      </TablePlayersContext.Provider>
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
    <TablePlayersContext.Provider value={tablePlayers}>
    <div className={`hud-room${column ? ' is-column' : ''}${flat ? ' is-mobile-landscape' : ''}${competitive ? ' is-competitive' : ''}`} data-layout={layoutMode} onPointerDown={() => soundEngine.unlock()}>
      <TableEdgeGlow state={state} me={me} mySeatIndex={mySeatIndex} />
      <TableStage
        state={state}
        mySeatIndex={mySeatIndex}
        emojiEvents={emojiEvents}
        emojiMuted={!stickers.on}
        showBB={showBB}
        onEmptySeat={tournament || competitive ? undefined : publicTable ? playPublic : (i) => setJoinSeat(i)}
        stickerOpen={stickersOpen}
        onStickerOpenChange={setStickersOpen}
        onStickerPick={stickers.send}
        stickerCooling={stickers.cooling}
        overlay={overlay}
        heroOverlay={column ? undefined : afterHand}
        heroCaption={heroBar}
        heroStagingBar={<StagingBar />}
        threeCards={threeCards}
        onInvite={hideInvite ? undefined : invite}
        tomatoEvents={conn.tomatoEvents}
        tomatoSound={soundOn}
        tomatoTargeting={tomato.aiming}
        onTomatoTarget={tomato.throwAt}
        tomatoButton={tomatoButton}
        canRevealBoard={canRevealBoard}
        onRevealBoard={revealBoard}
      />

      <div className="kyoto-hud-head">
      <CornerPlaque
        roomCode={inviteCode}
        blindsLabel={`${fmtInt(state.config.smallBlind)} / ${fmtInt(state.config.bigBlind)}`}
        showBB={showBB}
        copied={inviteCopied}
        onInvite={invite}
        onToggleBB={toggleBB}
        status={cornerStatus}
        hideInvite={hideInvite}
      />
      <TurnBanner state={state} mySeatIndex={mySeatIndex} lost={lost} challengeSteps={conn.challengeSteps} />
      </div>
      <CornerControls
        soundOn={soundOn}
        emojiOn={stickers.on}
        isHost={!!me?.isHost}
        onToggleSound={toggleSound}
        onToggleEmoji={stickers.toggle}
        onLedger={() => setLedgerOpen(true)}
        onAdmin={() => setAdminOpen(true)}
        onRanking={flat ? () => setRankingOpen(true) : undefined}
        compact={flat}
      />

      {croupier}
      {toasts}

      {choosesDeal(state, me) && <DealChoice state={state} send={send} place={column ? 'column' : 'console'} />}
      {choosesTwice(state, me) && <TwiceChoice state={state} send={send} place={column ? 'column' : 'console'} />}
      {column && discardNote && <div className="kyoto-col-note">{discardNote}</div>}
      {me && !busted && !state.twiceOffer && <ActionConsole state={state} me={me} showBB={showBB} column={column} onMoreTime={moreTime} />}
      {column && <div className="kyoto-col-reveal">{afterHand}</div>}
      {!flat && <ChipLeaderboard state={state} mySeatIndex={mySeatIndex} showBB={showBB} />}
      {flat && (
        <MobileRankingSheet open={rankingOpen} onClose={() => setRankingOpen(false)} state={state} mySeatIndex={mySeatIndex} showBB={showBB} sheet={false} />
      )}
      {watchControls}
      {!me && !competitive && !publicTable && !tournament && (
        <p className="hud-line">
          {pickQuickSeat(state.seats) === null ? 'Alle Plätze sind besetzt. Du schaust zu.' : 'Du schaust zu. Wähle einen freien Platz.'}
        </p>
      )}

      <LedgerDrawer
        open={ledgerOpen}
        onClose={() => setLedgerOpen(false)}
        state={state}
        me={me}
        send={send}
        onLeave={conn.leaveSeat}
        onExitToLobby={exitRound}
        competitive={competitiveDrawer}
        hands={me ? conn : undefined}
        extras={flat ? menuSettings : undefined}
        note={flat ? undefined : (
          <section className="hud-section">
            <h3>Einstellungen</h3>
            <div className="kd-card kd-rows">
              {croupierSwitch}
              {cardColors}
            </div>
          </section>
        )}
      />
      {me?.isHost && <AdminDrawer open={adminOpen} onClose={() => setAdminOpen(false)} state={state} myPlayerId={conn.playerId} send={send} />}

      {windows}
    </div>
    </TablePlayersContext.Provider>
    </CompetitiveTableContext.Provider>
    </BetDraftProvider>
  );
}
