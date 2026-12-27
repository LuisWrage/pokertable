import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { useMobileLayout } from '../../hooks/useMobileLayout';
import { afterPageLoad, roomPart, shopPart } from '../../utils/appParts';
import { preloadTableSprites, preloadClubAssets } from '../../utils/assetPreloader';
import { soundEngine } from '../../audio/soundEngine';
import { clearSummary, readSummary, type CompetitiveSummary } from '../../competitive/clientSession';
import { buildSeasonLeaderboard, localPosition } from '../../../shared/competitive/seasonLeaderboard';
import { getRank, getRankForRp } from '../../../shared/competitive/tiers';
import { deviceStore } from '../../utils/browserStorage';
import { updateProfile, useCompetitiveProfile } from '../../hooks/useCompetitiveProfile';
import { useLeftTable } from '../../hooks/useLeftTable';
import { useKeptFocus } from '../../hooks/useKeptFocus';
import type { Navigate } from '../../hooks/useRoute';
import { useAccountProgress } from '../../challenges/challengeStore';
import ChallengesView from '../challenges/ChallengesView';
import Loader from '../ui/Loader';
import CompetitiveLobby from '../competitive/CompetitiveLobby';
import CompetitiveSummaryModal from '../competitive/CompetitiveSummaryModal';
import SeasonLeaderboard from '../competitive/SeasonLeaderboard';
import FriendsView from '../social/FriendsView';
import PlayerWindow from '../social/PlayerWindow';
import SocialNotices from '../social/SocialNotices';
import { togglePlayer, type OpenPlayer } from '../../social/openPlayer';
import { useSocial } from '../../social/socialStore';
import AccountGate from './AccountGate';
import CasualDock from './CasualDock';
import AccountSheet from './AccountSheet';
import { renameAccount, useAccount } from '../../account/accountStore';
import type { AccountStatus } from '../../account/accountSync';
import LobbyStageCanvas from './LobbyStageCanvas';
import LobbyTopBar from './LobbyTopBar';
import { commitPlayerName, isTableView, readLobbyView, readPlayerName, writeLobbyView, type LobbyView } from './lobbyState';
import { useTablePlace } from './useTablePlace';
import {
  DEFAULT_CASUAL_PREVIEW,
  DEFAULT_COMPETITIVE_PREVIEW,
  stageSceneFor,
  type CasualPreview,
  type CompetitivePreview,
} from './stageScene';

const CosmeticShopView = lazy(shopPart.open);

interface Props {
  navigate: Navigate;
}

const NOTHING: readonly string[] = [];
/** The main button and the top line stay free while the window of a player is open. */
const KEEP_CLEAR = [['.lc-dock .ui-btn.is-main', 40], ['.lc-top-wrap', 1.5]] as const;

const samePreview = <T extends object>(a: T, b: T) => (Object.keys(a) as Array<keyof T>).every((k) => a[k] === b[k]);

/** The way to the account beside the name. Missing while there is nothing to open. */
const ACCOUNT_LABEL: Partial<Record<AccountStatus, string>> = { guest: 'Anmelden', 'signed-in': 'Konto', unreachable: 'Konto' };

/**
 * The lobby is one room: the head with the destinations, the real table on its floor, and the menu below or beside it.
 * Casual and Competitive steer the table from the menu; the pages to read stand on the same floor without it.
 */
export default function Lobby({ navigate }: Props) {
  const [summary, setSummary] = useState<CompetitiveSummary | null>(() => readSummary());
  const [view, setViewState] = useState<LobbyView>(() => readLobbyView(deviceStore, !!readSummary()));
  /** The table the room keeps showing behind Rangliste / Atelier. */
  const [tableView, setTableView] = useState<'casual' | 'competitive'>(() => (view === 'casual' ? 'casual' : 'competitive'));
  // The window of a player, from the Rangliste or the list of friends. It belongs to the view it was opened in.
  const [player, setPlayer] = useState<OpenPlayer | null>(null);
  const setView = useCallback((next: LobbyView) => {
    setViewState(next);
    setPlayer(null);
    if (next === 'casual' || next === 'competitive') setTableView(next);
    writeLobbyView(deviceStore, next);
  }, []);

  const mobile = useMobileLayout();
  const profile = useCompetitiveProfile();
  const [name, setName] = useState(() => readPlayerName(deviceStore, profile));
  const [nameEditRequest, setNameEditRequest] = useState(0);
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

  // The start page comes first; then the table, the Atelier and their pictures, so nothing pops in later.
  useEffect(
    () =>
      afterPageLoad(() => {
        roomPart.preload();
        shopPart.preload();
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

  // Pages to read keep the last table: it is back in its place the moment one returns.
  const shownTable = isTableView(view) ? view : tableView;
  const stageScene = useMemo(() => {
    const lit = stageSceneFor(shownTable, competitivePreview, casualPreview);
    // The post-match screen also steps the room back, so nothing bright shines through its figures.
    if (!isTableView(view) || summary) return { ...lit, focus: 'dimmed' as const };
    // Without an account the cards of this table stay face down.
    return gated ? { ...lit, cards: 'hidden' as const } : lit;
  }, [view, shownTable, competitivePreview, casualPreview, summary, gated]);

  // The table stands in the free place the layout leaves for it, between the head and the menu or beside the menu.
  const lobbyRef = useRef<HTMLDivElement>(null);
  useKeptFocus(lobbyRef);
  const topRef = useRef<HTMLDivElement>(null);
  const roomRef = useRef<HTMLDivElement>(null);
  const tableRef = useRef<HTMLDivElement>(null);
  const [topHeight, setTopHeight] = useState(60);
  useLayoutEffect(() => {
    const top = topRef.current;
    if (!top || typeof ResizeObserver === 'undefined') return;
    const measure = () => setTopHeight(top.getBoundingClientRect().height);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(top);
    return () => ro.disconnect();
  }, []);
  const hasRoom = useTablePlace(roomRef, tableRef);
  const stack = shownTable === 'casual' ? casualPreview.stackBB * casualPreview.bigBlind : competitivePreview.buyIn;

  return (
    <div
      ref={lobbyRef}
      className={`lc-lobby is-${view}${mobile.isMobile ? ' is-mobile' : ''}${summary ? ' has-result' : ''}`}
      style={{ '--lobby-top': `${Math.round(topHeight)}px` } as CSSProperties}
      data-qa="lobby"
      data-view={view}
      onPointerDown={() => soundEngine.unlock()}
    >
      <LobbyStageCanvas scene={stageScene} tableRef={tableRef} name={name} stack={stack} parallax={!mobile.isMobile} cramped={!hasRoom} />

      <div className="lc-top-wrap" ref={topRef}>
        <LobbyTopBar
          view={view}
          onNavigate={setView}
          bankroll={profile.bankroll}
          rank={rank}
          rp={guest ? null : profile.rp}
          name={name}
          onCommitName={onCommitName}
          editRequest={nameEditRequest}
          lockedView={guest ? 'competitive' : null}
          waiting={account.status === 'loading'}
          accountLabel={ACCOUNT_LABEL[account.status] ?? null}
          friends={friendsMark}
        />
      </div>

      <main>
        <div className="lc-main">
          {gated && view === 'freunde' && (
            <AccountGate
              qa="friends-gate"
              title="Für Freunde brauchst du ein Konto"
              text="Melde dich an, dann findet ihr euch wieder, ladet euch an einen Tisch ein und seht, wie ihr spielt."
            />
          )}
          {signedIn && view === 'freunde' && <FriendsView navigate={navigate} onOpenPlayer={openPlayer} onRanking={() => setView('rangliste')} />}
          {view === 'challenges' && <ChallengesView progress={progress} rp={profile.rp} position={position} guest={guest} />}
          {view === 'rangliste' && <SeasonLeaderboard profile={profile} name={name.trim()} onOpenPlayer={guest || signedIn ? openPlayer : undefined} ownNumbers={signedIn} />}
          {view === 'shop' && (
            <Suspense fallback={<section className="lc-sheet"><h1 className="kyoto-sr-only">Atelier</h1><Loader>Das Atelier macht gerade auf</Loader></section>}>
              <CosmeticShopView owned={progress?.keepsakes ?? NOTHING} />
            </Suspense>
          )}
          {view === 'konto' && <AccountSheet />}
        </div>

        {/* Both consoles stay mounted, so a half-configured table or an invite link survives a look at the shop. */}
        <div className="lc-dock-place" hidden={!isTableView(view)}>
          <div className="lc-dock-wrap">
            <div className="lc-room" ref={roomRef} />
            {gated && view === 'competitive' && (
              <AccountGate
                className="lc-dock"
                qa="competitive-gate"
                title="Für Competitive brauchst du ein Konto"
                text="Hier spielst du um Ranking Points, kurz RP, und um deine Liga. Mit einem Konto gehören sie dir auf jedem Gerät. Casual geht weiter ohne."
              />
            )}
            <div className="lc-menu" hidden={view !== 'competitive' || gated}>
              <CompetitiveLobby
                navigate={navigate}
                active={view === 'competitive' && !gated}
                profile={profile}
                position={position}
                name={name}
                onNeedName={() => setNameEditRequest((n) => n + 1)}
                onView={setView}
                onPreview={onCompetitivePreview}
                leftTable={leftTable}
              />
            </div>
            <div className="lc-menu" hidden={view !== 'casual'}>
              <CasualDock navigate={navigate} active={view === 'casual'} name={name} onName={onCommitName} onPreview={onCasualPreview} today={{ status: account.status, progress, onView: setView, onNumbers: openOwn }} />
            </div>
          </div>
        </div>

        {signedIn && !summary && (
          <div className="lc-notices" aria-live="polite">
            <SocialNotices navigate={navigate} listed={view === 'freunde'} onJoined={() => setView('freunde')} />
          </div>
        )}
      </main>

      {player && <PlayerWindow key={player.id} {...player} onClose={closePlayer} keepClear={KEEP_CLEAR} lobby={{ onSignIn: () => setView('konto'), navigate }} />}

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
