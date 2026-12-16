import { useEffect, useMemo, useState } from 'react';
import {
  calculateRatholingMinBuyIn,
  canClaimDailyReload,
  DAILY_RELOAD_AMOUNT,
  DAILY_RELOAD_THRESHOLD,
  msUntilDailyReload,
  strikesInWindow,
} from '../../competitive/competitiveEngine';
import { generateCompetitiveRoomCode, saveJoinIntent } from '../../competitive/clientSession';
import { claimDailyReload, isCompetitiveLocked, startSession } from '../../competitive/profileStore';
import { buildSeasonLeaderboard, localPosition, SEASON_LABEL } from '../../competitive/seasonLeaderboard';
import { COMPETITIVE_TIERS, getRankForRp, type CompetitiveTier, type TierId } from '../../competitive/tiers';
import { useCompetitiveProfile } from '../../hooks/useCompetitiveProfile';
import { useNow } from '../../hooks/useNow';
import { NAME_KEY } from '../../hooks/useRoomConnection';
import { soundEngine } from '../../audio/soundEngine';
import { Emblem, LineIcon } from './CompIcon';
import SeasonLeaderboard from './SeasonLeaderboard';
import { fmtClock, fmtFactor, fmtInt, fmtLongClock } from './format';

interface Props {
  navigate: (path: string) => void;
}

type SubTab = 'tables' | 'season';
const MAX_NAME = 16;

function readName(): string {
  try {
    return window.localStorage.getItem(NAME_KEY) ?? '';
  } catch {
    return '';
  }
}

function tierLock(tier: CompetitiveTier, rp: number, bankroll: number, minBuyIn: number): string | null {
  if (rp < tier.unlockRp) return `Ab ${fmtInt(tier.unlockRp)} RP`;
  if (bankroll < minBuyIn) return 'Bankroll zu niedrig';
  return null;
}

/** Competitive lobby: player status, 5-minute lock, stake tiers with buy-in, season leaderboard. */
export default function CompetitiveLobby({ navigate }: Props) {
  const { profile, update } = useCompetitiveProfile();
  const [tab, setTab] = useState<SubTab>('tables');
  const [name, setName] = useState(() => readName() || profile.displayName);
  const [selected, setSelected] = useState<TierId | null>(null);
  const [buyIn, setBuyIn] = useState(0);
  const now = useNow(true);

  // Name stays in sync with the casual lobby / join dialog.
  useEffect(() => {
    const trimmed = name.trim().slice(0, MAX_NAME);
    try {
      if (trimmed) window.localStorage.setItem(NAME_KEY, trimmed);
    } catch {
      /* storage unavailable */
    }
  }, [name]);

  const locked = isCompetitiveLocked(profile, now);
  const lockLeft = locked && profile.competitiveLockedUntil ? profile.competitiveLockedUntil - now : 0;
  const position = useMemo(
    () => localPosition(buildSeasonLeaderboard({ playerId: profile.playerId, name: name || 'Du', rp: profile.rp, netBb: profile.netBbTotal })),
    [profile.playerId, profile.rp, profile.netBbTotal, name],
  );
  const rank = getRankForRp(profile.rp, position);
  const reloadAvailable = canClaimDailyReload(profile.bankroll, profile.lastDailyReloadAt, now);
  const reloadWait = msUntilDailyReload(profile.lastDailyReloadAt, now);

  const fallbackTier =
    COMPETITIVE_TIERS.find((t) => !tierLock(t, profile.rp, profile.bankroll, calculateRatholingMinBuyIn(t, profile.ratholingLocks, now))) ??
    COMPETITIVE_TIERS[0];
  const tier = (selected ? COMPETITIVE_TIERS.find((t) => t.id === selected) : null) ?? fallbackTier;
  const effMin = tier ? calculateRatholingMinBuyIn(tier, profile.ratholingLocks, now) : 0;
  const effMax = tier ? Math.min(tier.maxBuyIn, profile.bankroll) : 0;
  const tierBlocked = tier ? tierLock(tier, profile.rp, profile.bankroll, effMin) : null;

  // Keep the chosen buy-in inside the live range (ratholing floor can expire, bankroll can change).
  useEffect(() => {
    if (!tier) return;
    setBuyIn((b) => Math.min(effMax, Math.max(effMin, b || Math.min(effMax, Math.max(effMin, tier.minBuyIn + (tier.maxBuyIn - tier.minBuyIn) / 2)))));
  }, [tier, effMin, effMax]);

  const nameOk = name.trim().length > 0;
  const canStart = !!tier && !tierBlocked && !locked && nameOk && buyIn >= effMin && buyIn <= effMax;

  const start = () => {
    if (!tier || !canStart) return;
    soundEngine.unlock();
    const code = generateCompetitiveRoomCode(tier.id);
    const displayName = name.trim().slice(0, MAX_NAME);
    const strikes = strikesInWindow(profile.earlyLeaveTimestamps, Date.now()).length;
    update((p) => startSession({ ...p, displayName }, { roomCode: code, tierId: tier.id, buyIn, startedAt: Date.now() }));
    saveJoinIntent(code, { tierId: tier.id, name: displayName, buyIn, strikesInLast24h: strikes, currentRp: profile.rp });
    navigate(`/room/${code}`);
  };

  return (
    <div className="kc-lobby" data-qa="competitive-lobby">
      <header className="kc-head" aria-label="Dein Competitive-Profil">
        <div className="kc-head-left">
          <Emblem src={rank.iconPath} size={30} alt={rank.name} />
          <div className="kc-head-id">
            <input
              className="kc-name-input"
              value={name}
              maxLength={MAX_NAME}
              onChange={(e) => setName(e.target.value)}
              placeholder="Dein Name"
              aria-label="Spielername"
              spellCheck={false}
              autoComplete="off"
            />
            <span className="kc-head-rank">
              {rank.name} · <span className="kc-num">{fmtInt(profile.rp)} RP</span>
            </span>
          </div>
        </div>
        <div className="kc-head-right">
          <span className="kc-head-label">Bankroll</span>
          <span className="kc-num kc-bankroll" data-qa="bankroll">
            {fmtInt(profile.bankroll)} Chips
          </span>
          {profile.bankroll < DAILY_RELOAD_THRESHOLD && (
            <button
              type="button"
              className="kc-reload"
              disabled={!reloadAvailable}
              onClick={() => update((p) => claimDailyReload(p, Date.now()))}
            >
              <LineIcon name="reload" size={13} />
              {reloadAvailable ? (
                <>
                  Tages-Reload <span className="kc-num">+{fmtInt(DAILY_RELOAD_AMOUNT)}</span>
                </>
              ) : (
                <>
                  Reload in <span className="kc-num">{fmtLongClock(reloadWait)}</span>
                </>
              )}
            </button>
          )}
        </div>
      </header>

      {locked && (
        <p className="kc-lock-note" role="status" data-qa="competitive-lock">
          <LineIcon name="lock" size={14} />
          <span>
            Competitive pausiert · noch <span className="kc-num">{fmtClock(lockLeft)}</span> — Casual bleibt frei spielbar
          </span>
        </p>
      )}

      <div className="kc-subnav" role="tablist" aria-label="Competitive">
        <button type="button" role="tab" aria-selected={tab === 'tables'} className={`kc-subtab${tab === 'tables' ? ' is-active' : ''}`} onClick={() => setTab('tables')}>
          Tische
        </button>
        <button type="button" role="tab" aria-selected={tab === 'season'} className={`kc-subtab${tab === 'season' ? ' is-active' : ''}`} onClick={() => setTab('season')}>
          <LineIcon name="crown-minimal" size={14} />
          Season-Rangliste
        </button>
      </div>

      {tab === 'tables' && (
        <div className="kc-tables" role="tabpanel">
          <div className="kc-tier-list" role="radiogroup" aria-label="Stake-Tier">
            {COMPETITIVE_TIERS.map((t) => {
              const min = calculateRatholingMinBuyIn(t, profile.ratholingLocks, now);
              const lockText = tierLock(t, profile.rp, profile.bankroll, min);
              const active = t.id === tier?.id;
              return (
                <button
                  type="button"
                  role="radio"
                  aria-checked={active}
                  key={t.id}
                  data-qa={`tier-${t.id}`}
                  className={`kc-tier${active ? ' is-active' : ''}${lockText ? ' is-locked' : ''}`}
                  style={{ ['--tier-accent' as string]: t.accentColor }}
                  onClick={() => setSelected(t.id)}
                >
                  <Emblem src={t.iconPath} size={24} />
                  <span className="kc-tier-main">
                    <span className="kc-tier-title">
                      <span className="kc-tier-name">{t.name}</span>
                      <span className="kc-num kc-tier-blinds">
                        {fmtInt(t.smallBlind)} / {fmtInt(t.bigBlind)}
                      </span>
                    </span>
                    <span className="kc-tier-meta">
                      Buy-In <span className="kc-num">{fmtInt(t.minBuyIn)}–{fmtInt(t.maxBuyIn)}</span> · <span className="kc-num">{t.requiredOrbits}</span> Orbits ·{' '}
                      <span className="kc-num">{fmtFactor(t.rpMultiplier)}</span> RP
                    </span>
                  </span>
                  <span className="kc-tier-state">
                    {lockText ? (
                      <>
                        <LineIcon name="lock" size={13} />
                        {lockText}
                      </>
                    ) : (
                      <>
                        <span className="kc-tier-dot" aria-hidden />
                        Bereit
                      </>
                    )}
                  </span>
                </button>
              );
            })}
          </div>

          {tier && (
            <div className="kc-buyin" data-qa="buyin">
              {tierBlocked ? (
                <p className="kc-buyin-blocked">
                  <LineIcon name="lock" size={13} />
                  {tier.name} ist noch gesperrt: {tierBlocked}.
                </p>
              ) : (
                <>
                  <label className="kc-buyin-label" htmlFor="kc-buyin-range">
                    <span>Buy-In</span>
                    <span className="kc-num kc-buyin-value">{fmtInt(buyIn)} Chips</span>
                  </label>
                  <input
                    id="kc-buyin-range"
                    className="kc-range"
                    type="range"
                    min={effMin}
                    max={effMax}
                    step={tier.bigBlind}
                    value={buyIn}
                    disabled={effMax <= effMin}
                    style={{ ['--fill' as string]: `${effMax > effMin ? Math.round(((buyIn - effMin) / (effMax - effMin)) * 100) : 100}%` }}
                    onChange={(e) => setBuyIn(Number(e.target.value))}
                  />
                  <div className="kc-range-ends">
                    <span className="kc-num">{fmtInt(effMin)}</span>
                    <span className="kc-num">{fmtInt(effMax)}</span>
                  </div>
                  {effMin > tier.minBuyIn && (
                    <p className="kc-hint">Nach deinem Gewinn-Ausstieg gilt hier 30 Minuten ein Mindest-Buy-In von {fmtInt(effMin)} Chips.</p>
                  )}
                </>
              )}
              <button type="button" className="kc-primary" data-qa="competitive-start" disabled={!canStart} onClick={start}>
                {tier.name} spielen ·{' '}
                <span className="kc-num">
                  {fmtInt(tier.smallBlind)}/{fmtInt(tier.bigBlind)}
                </span>
              </button>
              {!nameOk && <p className="kc-hint">Bitte gib oben deinen Namen ein.</p>}
            </div>
          )}

          <p className="kc-meta-label">
            <span className="kc-num">6</span>-Max Ranked · {SEASON_LABEL}
          </p>
        </div>
      )}

      {tab === 'season' && (
        <div role="tabpanel">
          <SeasonLeaderboard profile={profile} name={name.trim()} />
        </div>
      )}
    </div>
  );
}
