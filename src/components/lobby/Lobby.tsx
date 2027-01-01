import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentType, type CSSProperties } from 'react';
import { useMobileLayout } from '../../hooks/useMobileLayout';
import { useUprightPhone } from '../../hooks/useUprightPhone';
import { accountPart, challengesPart, friendsPart, playerPart, rankingPart, roomPart, shopPart, whenQuiet } from '../../utils/appParts';
import { preloadTableSprites, preloadClubAssets } from '../../utils/assetPreloader';
import { soundEngine } from '../../audio/soundEngine';
import { clearSummary, readSummary, type CompetitiveSummary } from '../../competitive/clientSession';
import { buildSeasonLeaderboard, localPosition } from '../../../shared/competitive/seasonLeaderboard';
import { getRank, getRankForRp } from '../../../shared/competitive/tiers';
import { deviceStore } from '../../utils/browserStorage';
import { updateProfile, useCompetitiveProfile } from '../../hooks/useCompetitiveProfile';
import { useLeftTable } from '../../hooks/useLeftTable';
import type { Navigate } from '../../hooks/useRoute';
import { useAccountProgress } from '../../challenges/challengeStore';
import CompetitiveLobby from '../competitive/CompetitiveLobby';
import CompetitiveSummaryModal from '../competitive/CompetitiveSummaryModal';
import type { SocialNoticesProps } from '../social/SocialNotices';
import { togglePlayer, type OpenPlayer } from '../../social/openPlayer';
import { useSocial } from '../../social/socialStore';
import ErrorBoundary from '../common/ErrorBoundary';
import AccountGate from './AccountGate';
import CasualDock from './CasualDock';
import { renameAccount, useAccount } from '../../account/accountStore';
import type { AccountStatus } from '../../account/accountSync';
import LobbyStageCanvas from './LobbyStageCanvas';
import LobbyTabs from './LobbyTabs';
import LobbyTopBar from './LobbyTopBar';
import { commitPlayerName, isTableView, LOBBY_VIEWS, PLAY_VIEWS, readLobbyView, readPlayerName, writeLobbyView, type LobbyView } from './lobbyState';
import {
  DEFAULT_CASUAL_PREVIEW,
  DEFAULT_COMPETITIVE_PREVIEW,
  stageSceneFor,
  type CasualPreview,
  type CompetitivePreview,
} from './stageScene';

const CosmeticShopView = lazy(shopPart.open);
const SeasonLeaderboard = lazy(rankingPart.open);
const ChallengesView = lazy(challengesPart.open);
const FriendsView = lazy(friendsPart.open);
const AccountSheet = lazy(accountPart.open);
const PlayerWindow = lazy(playerPart.open);
/** They come by themselves: a lobby without them still works, so a missing file stops nothing. */
const SocialNotices = lazy<ComponentType<SocialNoticesProps>>(() => import('../social/SocialNotices').catch(() => ({ default: () => null })));

const viewName = (view: LobbyView) => LOBBY_VIEWS.find((v) => v.id === view)?.label ?? (view === 'freunde' ? 'Freunde' : 'Konto');

/** A reading view whose file is still on its way: its name and its ground stand where they will stand. */
function ViewOnItsWay({ view }: { view: LobbyView }) {
  return (
    <section className="lc-sheet" aria-label={viewName(view)} aria-busy="true">
      <header className="lc-sheet-head">
        <div className="lc-sheet-heading">
          <h2 className="lc-sheet-title">{viewName(view)}</h2>
          <p className="lc-sheet-sub" role="status">Wird geladen</p>
        </div>
      </header>
      <div className="lc-read" />
    </section>
  );
}

/** A reading view that could not be fetched or drawn: the lobby around it stays, a new load is the way on. */
function ViewFailed({ view }: { view: LobbyView }) {
  return (
    <section className="lc-sheet" aria-label={viewName(view)} data-qa="view-failed">
      <header className="lc-sheet-head">
        <div className="lc-sheet-heading">
          <h2 className="lc-sheet-title">{viewName(view)}</h2>
          <p className="lc-sheet-sub" role="alert">Das hat nicht geladen.</p>
        </div>
      </header>
      <div className="lc-read">
        <div className="lc-read-list">
          <button type="button" className="lc-ghost" onClick={() => window.location.reload()}>
            Neu laden
          </button>
        </div>
      </div>
    </section>
  );
}

/** Least free height (px) between top line and menu in which the table still reads as a table. */
const MIN_ROOM_PX = 120;

interface Props {
  navigate: Navigate;
}

const NOTHING: readonly string[] = [];
const NO_VIEWS: typeof LOBBY_VIEWS = [];
/** The top line and the destinations at the foot stay free while the window of a player is open. */
const KEEP_CLEAR = [['.lc-top-wrap', 1.5], ['.lc-tabs', 1]] as const;

const samePreview = <T extends object>(a: T, b: T) => (Object.keys(a) as Array<keyof T>).every((k) => a[k] === b[k]);

/** The way to the account beside the name. Missing while there is nothing to open. */
const ACCOUNT_LABEL: Partial<Record<AccountStatus, string>> = { guest: 'Anmelden', 'signed-in': 'Konto', unreachable: 'Konto' };

/**
 * Fullscreen lobby: the lit poker room fills the viewport and is the interface. One flat navigation switches between
 * Casual, Competitive, Challenges, Rangliste and Atelier (in the top line; on a phone held upright it is parted between
 * the top line and the foot). The two table views steer the room from a menu at the bottom, the reading views open as a
 * frameless sheet in front of the dimmed room.
 */
export default function Lobby({ navigate }: Props) {
  const [summary, setSummary] = useState<CompetitiveSummary | null>(() => readSummary());
  const [view, setViewState] = useState<LobbyView>(() => readLobbyView(deviceStore, !!readSummary()));
  /** The table the room keeps showing behind Rangliste / Atelier. */
  const [tableView, setTableView] = useState<'casual' | 'competitive'>(() => (view === 'competitive' ? 'competitive' : 'casual'));
  // The window of a player, from the Rangliste or the list of friends. It belongs to the view it was opened in.
  const [player, setPlayer] = useState<OpenPlayer | null>(null);
  /** "Platz nehmen" needs a name: Konto opens with the focus in its field. */
  const [asksName, setAsksName] = useState(false);
  const setView = useCallback((next: LobbyView) => {
    setViewState(next);
    setPlayer(null);
    setAsksName(false);
    if (next === 'casual' || next === 'competitive') setTableView(next);
    writeLobbyView(deviceStore, next);
  }, []);
  const onNeedName = useCallback(() => {
    setView('konto');
    setAsksName(true);
  }, [setView]);

  const mobile = useMobileLayout();
  const upright = useUprightPhone();
  const profile = useCompetitiveProfile();
  const [name, setName] = useState(() => readPlayerName(deviceStore, profile));
  const account = useAccount();
  // Signed in: the account's name is the name (the store already wrote it to storage and the profile).
  const accountName = account.account?.name ?? null;
  useEffect(() => {
    if (accountName) setName(accountName);
  }, [accountName]);
  // Coming back from Google / Discord: show the result in the account view.
  useEffect(() => {
    if (account.returned) setView('konto');
  }, [account.returned, setView]);
  // Ranking Points belong to an account, and so does everything that is played for them.
  const guest = account.status === 'guest';
  const gated = guest && (view === 'competitive' || view === 'freunde');
  const signedIn = account.status === 'signed-in';
  const { friends, requests, invites } = useSocial();
  const friendsMark = useMemo(
    () => (guest || signedIn ? { online: friends.filter((f) => f.presence !== 'offline').length, waiting: requests.length + invites.length > 0 } : null),
    [guest, signedIn, friends, requests, invites],
  );
  const openPlayer = useCallback((next: OpenPlayer) => setPlayer((now) => togglePlayer(now, next)), []);
  const openOwn = useCallback((from: HTMLElement) => openPlayer({ id: 'me', who: 'me', name: 'Du', anchor: from.getBoundingClientRect() }), [openPlayer]);
  const closePlayer = useCallback(() => setPlayer(null), []);
  const progress = useAccountProgress(account.status, view, summary?.settlement.id);
  const [competitivePreview, setCompetitivePreview] = useState<CompetitivePreview>(DEFAULT_COMPETITIVE_PREVIEW);
  const [casualPreview, setCasualPreview] = useState<CasualPreview>(DEFAULT_CASUAL_PREVIEW);

  const leftTable = useLeftTable((s) => {
    setSummary(s);
    setViewState('competitive');
    setTableView('competitive');
  });

  // The start page comes first; then, while it rests, what can be opened from it and the pictures of the table.
  useEffect(
    () =>
      whenQuiet(() => {
        for (const part of [roomPart, rankingPart, challengesPart, shopPart, friendsPart, accountPart, playerPart]) part.preload();
        preloadTableSprites();
        preloadClubAssets();
      }),
    [],
  );

  const onCommitName = useCallback(
    (raw: string) => {
      const next = commitPlayerName(raw, name, deviceStore, updateProfile);
      setName(next);
      renameAccount(next);
    },
    [name],
  );
  const onCompetitivePreview = useCallback((p: CompetitivePreview) => setCompetitivePreview((cur) => (samePreview(cur, p) ? cur : p)), []);
  const onCasualPreview = useCallback((p: CasualPreview) => setCasualPreview((cur) => (samePreview(cur, p) ? cur : p)), []);

  // The place only decides between Diamant and Meister: below that nobody needs the whole field here.
  const position = useMemo(
    () =>
      profile.rp < getRank('meister').minRp
        ? null
        : localPosition(buildSeasonLeaderboard({ playerId: profile.playerId, name: name || 'Du', rp: profile.rp, netBb: profile.netBbTotal, hands: profile.handsPlayed })),
    [profile.playerId, profile.rp, profile.netBbTotal, profile.handsPlayed, name],
  );
  const rank = getRankForRp(profile.rp, position);

  // Rangliste / Atelier keep the last lit table behind them, stepped back.
  const stageScene = useMemo(() => {
    const lit = stageSceneFor(isTableView(view) ? view : tableView, competitivePreview, casualPreview);
    // The post-match screen also steps the room back, so nothing bright shines through its figures.
    return isTableView(view) && !summary && !gated ? lit : { ...lit, focus: 'dimmed' as const };
  }, [view, tableView, competitivePreview, casualPreview, summary, gated]);

  // The table centres itself in the room left between the top line and the dock: both are measured, not guessed.
  const topRef = useRef<HTMLDivElement>(null);
  const dockRef = useRef<HTMLDivElement>(null);
  const [topHeight, setTopHeight] = useState(60);
  /** What the room behind everything reckons with: the top line and the dock as they were at the last table view. */
  const [roomTop, setRoomTop] = useState(0);
  const [dockHeight, setDockHeight] = useState(0);
  const [viewH, setViewH] = useState(() => (typeof window === 'undefined' ? 800 : window.innerHeight));
  useLayoutEffect(() => {
    const top = topRef.current;
    const dock = dockRef.current;
    if (!top || !dock || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      setViewH(window.innerHeight);
      const head = top.getBoundingClientRect().height;
      setTopHeight(head);
      // A hidden dock measures 0, and on the upright phone the switch leaves the top line with it: both keep their last
      // height, so the room behind Rangliste / Atelier stays as it was.
      const h = dock.getBoundingClientRect().height;
      if (h > 0) setDockHeight(h);
      setRoomTop((was) => (h > 0 || !was ? head : was));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(top);
    // With its padding: the foot of the sheet makes room for the destinations or only for the home bar.
    ro.observe(dock, { box: 'border-box' });
    window.addEventListener('resize', measure);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, []);
  // The table is the room's picture, not a control: where the menu leaves no room for it (phone in landscape, a
  // short phone with all options open) it steps out instead of standing tiny behind the form.
  const cramped = isTableView(view) && dockHeight > 0 && viewH - topHeight - dockHeight < MIN_ROOM_PX;

  return (
    <div
      className={`lc-lobby is-${view}${mobile.isMobile ? ' is-mobile' : ''}${summary ? ' has-result' : ''}`}
      style={{ '--lobby-top': `${Math.round(topHeight)}px` } as CSSProperties}
      data-qa="lobby"
      data-view={view}
      onPointerDown={() => soundEngine.unlock()}
    >
      <LobbyStageCanvas scene={stageScene} dockHeight={dockHeight} topHeight={roomTop} parallax={!mobile.isMobile} cramped={cramped} />

      <div className="lc-top-wrap" ref={topRef}>
        <LobbyTopBar
          view={view}
          onNavigate={setView}
          bankroll={profile.bankroll}
          rank={rank}
          rp={guest ? null : profile.rp}
          name={name}
          nav={!upright ? LOBBY_VIEWS : isTableView(view) ? PLAY_VIEWS : NO_VIEWS}
          lockedView={guest ? 'competitive' : null}
          accountLabel={ACCOUNT_LABEL[account.status] ?? null}
          friends={friendsMark}
        />
      </div>

      <main className="lc-main">
        {gated && view === 'competitive' && (
          <AccountGate
            qa="competitive-gate"
            title="Für Competitive brauchst du ein Konto"
            text="Melde dich an, dann gehören deine Ranking Points zu dir und nicht zu diesem Gerät. Casual spielst du weiter ohne Konto."
          />
        )}
        {gated && view === 'freunde' && (
          <AccountGate
            qa="friends-gate"
            title="Für Freunde brauchst du ein Konto"
            text="Melde dich an, dann findet ihr euch wieder, ladet euch an einen Tisch ein und seht, wie ihr spielt."
          />
        )}
        {/* A view that does not arrive takes only its own place, and another view starts afresh. */}
        <ErrorBoundary key={view} instead={isTableView(view) ? null : <ViewFailed view={view} />}>
          <Suspense fallback={<ViewOnItsWay view={view} />}>
            {signedIn && view === 'freunde' && <FriendsView navigate={navigate} onOpenPlayer={openPlayer} onRanking={() => setView('rangliste')} />}
            {view === 'challenges' && <ChallengesView progress={progress} rp={profile.rp} position={position} onSignIn={guest ? () => setView('konto') : null} />}
            {view === 'rangliste' && <SeasonLeaderboard profile={profile} name={name.trim()} onOpenPlayer={guest || signedIn ? openPlayer : undefined} ownNumbers={signedIn} />}
            {view === 'shop' && <CosmeticShopView owned={progress?.keepsakes ?? NOTHING} />}
            {view === 'konto' && <AccountSheet name={name} onCommitName={onCommitName} asksName={asksName} />}
          </Suspense>
        </ErrorBoundary>
      </main>

      {/* Both consoles stay mounted, so a half-configured table or an invite link survives a look at the shop. A guest
          has no Competitive console. */}
      <div className="lc-dock-wrap" ref={dockRef} hidden={!isTableView(view) || gated}>
        {!guest && (
          <div hidden={view !== 'competitive'}>
            <CompetitiveLobby
              navigate={navigate}
              active={view === 'competitive'}
              profile={profile}
              name={name}
              onNeedName={onNeedName}
              onPreview={onCompetitivePreview}
              leftTable={leftTable}
            />
          </div>
        )}
        <div hidden={view !== 'casual'}>
          <CasualDock navigate={navigate} active={view === 'casual'} name={name} onName={onCommitName} onPreview={onCasualPreview} today={{ status: account.status, progress, onView: setView, onNumbers: openOwn }} />
        </div>
      </div>

      {/* After the menu: the stylesheets read from it whether they lie on its foot (lobbyNav.css). */}
      {upright && !summary && <LobbyTabs view={view} onNavigate={setView} playView={tableView} />}

      <ErrorBoundary key={player?.id ?? 'no-player'} instead={null}>
        <Suspense fallback={null}>
          {player && <PlayerWindow key={player.id} {...player} onClose={closePlayer} keepClear={KEEP_CLEAR} lobby={{ onSignIn: () => setView('konto'), navigate }} />}
        </Suspense>
      </ErrorBoundary>
      {signedIn && !summary && (
        <div className="lc-notices" aria-live="polite">
          <Suspense fallback={null}>
            <SocialNotices navigate={navigate} listed={view === 'freunde'} onJoined={() => setView('freunde')} />
          </Suspense>
        </div>
      )}

      {summary && (
        <CompetitiveSummaryModal
          summary={summary}
          position={position}
          onClose={() => {
            clearSummary();
            setSummary(null);
          }}
        />
      )}
    </div>
  );
}
