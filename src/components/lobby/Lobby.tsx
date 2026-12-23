import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { useMobileLayout } from '../../hooks/useMobileLayout';
import { afterPageLoad, roomPart, shopPart } from '../../utils/appParts';
import { preloadTableSprites, preloadClubAssets } from '../../utils/assetPreloader';
import { soundEngine } from '../../audio/soundEngine';
import { clearSummary, readSummary, type CompetitiveSummary } from '../../competitive/clientSession';
import { buildSeasonLeaderboard, localPosition } from '../../competitive/seasonLeaderboard';
import { getRank, getRankForRp } from '../../competitive/tiers';
import { deviceStore } from '../../utils/browserStorage';
import { updateProfile, useCompetitiveProfile } from '../../hooks/useCompetitiveProfile';
import { useLeftTable } from '../../hooks/useLeftTable';
import type { Navigate } from '../../hooks/useRoute';
import { useAccountProgress } from '../../challenges/challengeStore';
import ChallengesView from '../challenges/ChallengesView';
import CompetitiveGate from '../competitive/CompetitiveGate';
import CompetitiveLobby from '../competitive/CompetitiveLobby';
import CompetitiveSummaryModal from '../competitive/CompetitiveSummaryModal';
import SeasonLeaderboard from '../competitive/SeasonLeaderboard';
import CasualDock from './CasualDock';
import AccountSheet from './AccountSheet';
import { renameAccount, useAccount } from '../../account/accountStore';
import type { AccountStatus } from '../../account/accountSync';
import LobbyStageCanvas from './LobbyStageCanvas';
import LobbyTopBar from './LobbyTopBar';
import { commitPlayerName, isTableView, readLobbyView, readPlayerName, writeLobbyView, type LobbyView } from './lobbyState';
import {
  DEFAULT_CASUAL_PREVIEW,
  DEFAULT_COMPETITIVE_PREVIEW,
  stageSceneFor,
  type CasualPreview,
  type CompetitivePreview,
} from './stageScene';

const CosmeticShopView = lazy(shopPart.open);

/** Least free height (px) between top line and menu in which the table still reads as a table. */
const MIN_ROOM_PX = 128;

interface Props {
  navigate: Navigate;
}

const NOTHING: readonly string[] = [];

const samePreview = <T extends object>(a: T, b: T) => (Object.keys(a) as Array<keyof T>).every((k) => a[k] === b[k]);

/** The way to the account beside the name. Missing while there is nothing to open. */
const ACCOUNT_LABEL: Partial<Record<AccountStatus, string>> = { guest: 'Anmelden', 'signed-in': 'Konto', unreachable: 'Konto' };

/**
 * Fullscreen lobby: the lit poker room fills the viewport and is the interface. One flat top line switches between
 * Casual, Competitive, Challenges, Rangliste and Shop; the two table views steer the room from an edge-anchored console at the
 * bottom, the reading views open as a frameless sheet in front of the dimmed room.
 */
export default function Lobby({ navigate }: Props) {
  const [summary, setSummary] = useState<CompetitiveSummary | null>(() => readSummary());
  const [view, setViewState] = useState<LobbyView>(() => readLobbyView(deviceStore, !!readSummary()));
  /** The table the room keeps showing behind Rangliste / Shop. */
  const [tableView, setTableView] = useState<'casual' | 'competitive'>(() => (view === 'casual' ? 'casual' : 'competitive'));
  const setView = useCallback((next: LobbyView) => {
    setViewState(next);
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
  const gated = guest && view === 'competitive';
  const progress = useAccountProgress(account.status, view, summary?.settlement.id);
  const [competitivePreview, setCompetitivePreview] = useState<CompetitivePreview>(DEFAULT_COMPETITIVE_PREVIEW);
  const [casualPreview, setCasualPreview] = useState<CasualPreview>(DEFAULT_CASUAL_PREVIEW);

  const leftTable = useLeftTable((s) => {
    setSummary(s);
    setViewState('competitive');
    setTableView('competitive');
  });

  // The start page comes first; then the table, the shop and their pictures, so nothing pops in later.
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

  // Rangliste / Shop keep the last lit table behind them, stepped back.
  const stageScene = useMemo(() => {
    const lit = stageSceneFor(isTableView(view) ? view : tableView, competitivePreview, casualPreview);
    // The post-match screen also steps the room back, so nothing bright shines through its figures.
    return isTableView(view) && !summary && !gated ? lit : { ...lit, focus: 'dimmed' as const };
  }, [view, tableView, competitivePreview, casualPreview, summary, gated]);

  // The table centres itself in the room left between the top line and the dock: both are measured, not guessed.
  const topRef = useRef<HTMLDivElement>(null);
  const dockRef = useRef<HTMLDivElement>(null);
  const [topHeight, setTopHeight] = useState(60);
  const [dockHeight, setDockHeight] = useState(0);
  const [viewH, setViewH] = useState(() => (typeof window === 'undefined' ? 800 : window.innerHeight));
  useLayoutEffect(() => {
    const top = topRef.current;
    const dock = dockRef.current;
    if (!top || !dock || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      setViewH(window.innerHeight);
      setTopHeight(top.getBoundingClientRect().height);
      // A hidden dock measures 0: keep the last height, so the room behind Rangliste / Shop stays where it was.
      const h = dock.getBoundingClientRect().height;
      if (h > 0) setDockHeight(h);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(top);
    ro.observe(dock);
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
      <LobbyStageCanvas scene={stageScene} dockHeight={dockHeight} topHeight={topHeight} parallax={!mobile.isMobile} cramped={cramped} />

      <div className="lc-top-wrap" ref={topRef}>
        <LobbyTopBar
          view={view}
          onNavigate={setView}
          bankroll={profile.bankroll}
          coins={profile.coins}
          rank={rank}
          rp={profile.rp}
          name={name}
          onCommitName={onCommitName}
          editRequest={nameEditRequest}
          lockedView={guest ? 'competitive' : null}
          accountLabel={ACCOUNT_LABEL[account.status] ?? null}
        />
      </div>

      <main className="lc-main">
        {gated && <CompetitiveGate />}
        {view === 'challenges' && <ChallengesView progress={progress} rp={profile.rp} position={position} onSignIn={guest ? () => setView('konto') : null} />}
        {view === 'rangliste' && <SeasonLeaderboard profile={profile} name={name.trim()} />}
        {view === 'shop' && (
          <Suspense fallback={null}>
            <CosmeticShopView owned={progress?.keepsakes ?? NOTHING} />
          </Suspense>
        )}
        {view === 'konto' && <AccountSheet />}
      </main>

      {/* Both consoles stay mounted, so a half-configured table or an invite link survives a look at the shop. */}
      <div className="lc-dock-wrap" ref={dockRef} hidden={!isTableView(view)}>
        <div className={gated ? 'lc-dock-locked' : undefined} hidden={view !== 'competitive'} inert={gated}>
          <CompetitiveLobby
            navigate={navigate}
            active={view === 'competitive' && !gated}
            profile={profile}
            name={name}
            onNeedName={() => setNameEditRequest((n) => n + 1)}
            onPreview={onCompetitivePreview}
            leftTable={leftTable}
          />
        </div>
        <div hidden={view !== 'casual'}>
          <CasualDock navigate={navigate} active={view === 'casual'} onPreview={onCasualPreview} />
        </div>
      </div>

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
