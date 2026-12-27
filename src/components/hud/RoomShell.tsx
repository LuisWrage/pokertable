import { canVibrate } from '#platform/phone';
import { isIntroRound, isPublicTable } from '../../../shared/utils/tableCodes';
import { lazy, Suspense, useCallback, useEffect, useEffectEvent, useMemo, useRef, useState, type ComponentType } from 'react';
import { AnimatePresence } from 'framer-motion';
import { useStagedTableState } from '../../utils/showdownStages';
import { soundEngine } from '../../audio/soundEngine';
import { setTurnVibration, useTurnVibration } from '../../hooks/useTurnVibration';
import { requestRebuy } from '../../room/rebuy';
import { useTableFocus } from '../../hooks/useTableFocus';
import { useTimeReserve } from '../../hooks/useTimeReserve';
import { useHeroTimerTicks } from '../../hooks/useHeroTimerTicks';
import { useRoomConnection } from '../../hooks/useRoomConnection';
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
import { blendViews } from '../../utils/blendViews';
import { fmtAmount } from '../../../shared/utils/format';
import TableStage from '../table/TableStage';
import { hasTopStool } from '../table/layout';
import { computeActionOptions } from '../common/game';
import ActionConsole from './ActionConsole';
import ChipLeaderboard from './ChipLeaderboard';
import CornerControls from './CornerControls';
import CornerPlaque from './CornerPlaque';
import { LiveHandReadout } from './HandReadout';
import { dealOrder, useDealLead } from '../../config/cardMotion';
import { preloadTables, preloadTableSprites } from '../../utils/assetPreloader';
import HeroMicroBar from './HeroMicroBar';
import JoinDialog from './JoinDialog';
import LoadingTable from './LoadingTable';
import ShowCardsBar from './ShowCardsBar';
import StagingBar from './StagingBar';
import PasswordGate from './PasswordGate';
import TableGate from './TableGate';
import ToastStack from './ToastStack';
import TwiceChoice, { choosesTwice } from './TwiceChoice';
import { choosesDeal, DealChoice, DiscardNote } from './ThreeCardPrompts';
import TurnBanner from './TurnBanner';
import TomatoButton from './TomatoButton';
import QrWindow from './QrWindow';
import WaitingNote from './WaitingNote';
import WatchControls, { WatchNote } from './WatchControls';
import ConnectionLine from './ConnectionLine';
import PauseSign from './PauseSign';
import { toggleFullscreen, useMobileLayout, useTableLayoutMode } from '../../hooks/useMobileLayout';
import MobileActionDock from '../mobile/MobileActionDock';
import MobilePortraitTable from '../mobile/MobilePortraitTable';
import MobileRankingSheet from '../mobile/MobileRankingSheet';
import MobileStickerRow, { type StickerRowHandle } from '../mobile/MobileStickerRow';
import MobileTopHud from '../mobile/MobileTopHud';
import QuickSeat from '../mobile/QuickSeat';
import { pickQuickSeat } from '../mobile/pickQuickSeat';
import Button from '../ui/Button';
import { KyotoSwitchRow } from '../ui/KyotoSwitch';
import { pauseNotice } from '../../utils/pauseNotice';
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

/** Page frame of a table: table stage, floating corner HUD, console, drawers, dialogs. */
export default function RoomShell({ roomCode, inviteKey, navigate }: Props) {
  const conn = useRoomConnection(roomCode, inviteKey);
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
    () => (competitive ? { onAfkSeat: (seatIndex) => setAfkTarget({ seatIndex }) } : null),
    [competitive],
  );
  // ---- the window of a player: stools and both rankings open it (components/social/) ----
  const closeRanking = useCallback(() => setRankingOpen(false), []);
  const { tablePlayers, playerWindow } = usePlayerWindow(roomCode, closeRanking);

  const myComp = competitive ? me?.competitive ?? null : null;
  const tournament = state?.tournament;
  const cornerStatus = myComp ? <OrbitStatus comp={myComp} compact={mobilePortrait} /> : tournament ? <TournamentStatus tournament={tournament} compact={mobilePortrait || layoutMode === 'landscape'} /> : null;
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
  useTableFocus();

  // ---- Floppy: whether the call that just lost was right, as long as no new hand runs ----
  const [lastHand] = conn.keptHands;
  const lostCall = (state && !isPlaying(state) && lastHand?.handId === state.lastHandLog?.handId && lastHand?.lostCall) || null;
  const askForHands = useCallback(() => send({ type: 'hand:list' }), [send]);

  // ---- derived UI ----
  const heroTurn = !!state && !!me && computeActionOptions(state, me).isMyTurn;
  const offersTime = useTimeReserve(state, me);
  useHeroTimerTicks(state?.turnDeadlineTs ?? null, heroTurn);
  const vibrates = useTurnVibration(heroTurn && state ? `${state.handId}:${state.actionSeq}` : null);

  // ---- back to the lobby (ledger drawer): remember the room, close the socket, client-side route to "/" ----
  const exitToLobby = useCallback(() => {
    if (state) recordRecentRoom(inviteCode, `${state.config.smallBlind} / ${state.config.bigBlind} · ${state.config.maxSeats} Plätze`);
    else recordRecentRoom(inviteCode);
    blendViews(() => {
      setLedgerOpen(false);
      conn.disconnect();
      navigate('/');
    });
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
  // Public tables: a server seat makes room for a person, so "Platz nehmen" stays available; the room answers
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
    <WatchNote qa="tournament-out">
      {tournament.over ? 'Das Turnier ist vorbei.' : me ? `Du bist raus: Platz ${me.place} von ${tournament.field}. Schau zu, wer gewinnt.` : 'Das Turnier läuft. Du schaust zu.'}
    </WatchNote>
  ) : competitive && !me && !readJoinIntent(roomCode) ? (
    <WatchNote qa="competitive-watch">Du schaust zu. Einen Platz bekommst du über die Lobby.</WatchNote>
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
    lost || !!state?.dealChoice || !!state?.discard || !!state?.twiceOffer || offersTime || stickersOpen || ledgerOpen || adminOpen || rankingOpen || exitOpen || !!afkTarget || !!playerWindow || !!inviteFriends || sharing.open || joinSeat !== null || busted || (mobilePortrait && (raiseOpen || !!tomato.charge));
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
    <div className="kd-card" data-qa="card-colors">
      <p className="ui-subheading">Kartenfarben</p>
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

  /** What stands in the place of the action buttons once a hand is over. */
  const offersShare = !!me && sharing.offers(state);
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
    <section className="hud-section m-menu-settings">
      <h3>Einstellungen</h3>
      <KyotoSwitchRow checked={soundOn} onChange={toggleSound} label="Ton" />
      {canVibrate && <KyotoSwitchRow checked={vibrates} onChange={setTurnVibration} label="Vibrieren" note="Kurz, wenn du dran bist" />}
      <KyotoSwitchRow checked={stickers.on} onChange={stickers.toggle} label="Sticker und Würfe" />
      {croupierSwitch}
      {cardColors}
      {mobile.canRequestFullscreen && <KyotoSwitchRow checked={mobile.isFullscreen} onChange={toggleFullscreen} label="Vollbild" />}
      {me?.isHost && (
        <Button
          wide
          icon="host"
          data-qa="mobile-host"
          onClick={() => {
            setLedgerOpen(false);
            setAdminOpen(true);
          }}
        >
          Host-Steuerung
        </Button>
      )}
    </section>
  );

  const toasts = (
    <ToastStack
      errors={conn.errors}
      dismissError={conn.dismissError}
      copied={inviteCopied && (mobilePortrait || layoutMode === 'landscape')}
      notice={betDraft.notice?.text ?? ((me && search.error) || null)}
      noticeKey={betDraft.notice?.key}
    >
      {evening.notice}
      <SocialNotices navigate={navigate} table={inviteCode} />
    </ToastStack>
  );

  const connectionLine = lost && <ConnectionLine heroTurn={heroTurn} dock={mobilePortrait} />;

  const nextTableOnItsWay = useSwipeArrival(roomCode, state, !!conn.fatal || !!conn.passwordPrompt);
  if (!state && nextTableOnItsWay) return null;
  if (!state) {
    const toLobby = () => blendViews(() => navigate('/'));
    if (conn.fatal && !conn.passwordPrompt) return <TableGate roomCode={roomCode} fatal={conn.fatal} onRetry={conn.retry} onLobby={toLobby} />;
    return (
      <LoadingTable
        roomCode={roomCode}
        onRetry={conn.retry}
        onLobby={toLobby}
        question={conn.passwordPrompt && <PasswordGate roomCode={roomCode} prompt={conn.passwordPrompt} onSubmit={conn.submitPassword} onLobby={toLobby} />}
      />
    );
  }

  // The chair the player tapped, or the one whose name the server just refused.
  const askNameFor = joinSeat ?? conn.nameRefusal?.seatIndex ?? null;
  const joinDialog = askNameFor !== null && (
    <JoinDialog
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
      {joinDialog}
      {competitiveLayer}
      {inviteFriends}
      {sharing.window}
      {playerWindow}
      {qrOpen && <QrWindow code={inviteCode} onClose={() => setQrOpen(false)} />}
    </>
  );

  // The look back is a page of its own in front of the table: nothing behind it can be reached or is read out.
  const looksBack = !!evening.recap;

  if (mobilePortrait) {
    const halt = pauseNotice(state);
    const iosHint = !mobile.isStandalone && !mobile.canRequestFullscreen;
    return (
      <BetDraftProvider value={betDraft}>
      <CompetitiveTableContext.Provider value={compTableApi}>
      <TablePlayersContext.Provider value={tablePlayers}>
      <div className={`m-room${competitive ? ' is-competitive' : ''}${lost ? ' is-lost' : ''}`} data-qa="mobile-room" data-layout="portrait" inert={looksBack} onPointerDown={() => soundEngine.unlock()}>
        <div className="m-floor" data-room-floor aria-hidden />
        <MobileTopHud
          state={state}
          mySeatIndex={mySeatIndex}
          lost={lost}
          smallBlind={state.config.smallBlind}
          bigBlind={state.config.bigBlind}
          showBB={showBB}
          onToggleBB={() => setShowBB((v) => !v)}
          copied={inviteCopied}
          onInvite={invite}
          onRanking={() => setRankingOpen(true)}
          onMenu={() => setLedgerOpen(true)}
          status={cornerStatus}
          hideInvite={hideInvite}
          challengeSteps={conn.challengeSteps}
        />

        <main className="m-table-zone" data-room-table tabIndex={-1}>
          <h1 className="kyoto-sr-only">Tisch {roomCode}</h1>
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
          {connectionLine || (halt?.alert && <PauseSign dock alert text={halt.text} />)}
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
                Mehr Platz: Tippe auf „Teilen“, dann auf „Zum Home-Bildschirm“.
              </p>
            ) : null
          }
        />
        {me?.isHost && <AdminDrawer open={adminOpen} onClose={() => setAdminOpen(false)} state={state} myPlayerId={conn.playerId} send={send} sheet />}

        {windows}
      </div>
      {evening.recap}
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
    <div className={`hud-room${column ? ' is-column' : ''}${flat ? ' is-mobile-landscape' : ''}${competitive ? ' is-competitive' : ''}${lost ? ' is-lost' : ''}`} data-layout={layoutMode} data-top-stool={hasTopStool(state.config.maxSeats) ? '' : undefined} inert={looksBack} onPointerDown={() => soundEngine.unlock()}>
      <main tabIndex={-1}>
      <h1 className="kyoto-sr-only">Tisch {roomCode}</h1>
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
        heroCaption={heroBar}
        heroStagingBar={<StagingBar onlyClear={flat} />}
        threeCards={threeCards}
        onInvite={hideInvite ? undefined : invite}
        tomatoEvents={conn.tomatoEvents}
        tomatoSound={soundOn}
        tomatoTargeting={tomato.aiming}
        onTomatoTarget={tomato.throwAt}
        tomatoButton={flat ? undefined : tomatoButton}
        canRevealBoard={canRevealBoard}
        onRevealBoard={revealBoard}
      />
      </main>

      <header className="kyoto-hud-head">
      <CornerPlaque
        roomCode={inviteCode}
        smallBlind={state.config.smallBlind}
        bigBlind={state.config.bigBlind}
        showBB={showBB}
        copied={inviteCopied}
        onInvite={invite}
        onToggleBB={() => setShowBB((v) => !v)}
        status={cornerStatus}
        hideInvite={hideInvite}
      />
      <TurnBanner state={state} mySeatIndex={mySeatIndex} lost={lost} showBB={showBB} challengeSteps={conn.challengeSteps} />
      </header>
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

      <footer>
      {choosesDeal(state, me) && <DealChoice state={state} send={send} place={column ? 'column' : 'console'} />}
      {choosesTwice(state, me) && <TwiceChoice state={state} send={send} place={column ? 'column' : 'console'} />}
      {flat && tomato.charge && <div className="kyoto-stage m-scope land-tomato-slot">{tomatoButton}</div>}
      {column && discardNote && <div className="kyoto-col-note">{discardNote}</div>}
      {me && !busted && !state.twiceOffer && <ActionConsole state={state} me={me} showBB={showBB} column={column} onMoreTime={moreTime} />}
      <div className={column ? 'kyoto-col-reveal' : 'kyoto-dock-reveal'}>{afterHand}</div>
      {watchControls}
      </footer>
      {!flat && <ChipLeaderboard state={state} mySeatIndex={mySeatIndex} showBB={showBB} />}
      {flat && (
        <MobileRankingSheet open={rankingOpen} onClose={() => setRankingOpen(false)} state={state} mySeatIndex={mySeatIndex} showBB={showBB} sheet={false} />
      )}
      {connectionLine}
      {!me && !competitive && !publicTable && !tournament && (
        <p className="hud-spectator">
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
            <div className="kd-stack">
              {croupierSwitch}
              {cardColors}
            </div>
          </section>
        )}
      />
      {me?.isHost && <AdminDrawer open={adminOpen} onClose={() => setAdminOpen(false)} state={state} myPlayerId={conn.playerId} send={send} />}

      {windows}
    </div>
    {evening.recap}
    </TablePlayersContext.Provider>
    </CompetitiveTableContext.Provider>
    </BetDraftProvider>
  );
}
