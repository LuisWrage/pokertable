import { useEffect, useState, type CSSProperties } from 'react';
import {
  calculateRatholingMinBuyIn,
  canClaimDailyReload,
  DAILY_RELOAD_AMOUNT,
  DAILY_RELOAD_THRESHOLD,
  msUntilDailyReload,
  strikesInWindow,
} from '../../competitive/competitiveEngine';
import { generateCompetitiveRoomCode, saveJoinIntent } from '../../competitive/clientSession';
import { claimDailyReload, isCompetitiveLocked, startSession, type CompetitiveProfile } from '../../competitive/profileStore';
import { COMPETITIVE_MAX_SEATS, COMPETITIVE_TIERS, type CompetitiveTier, type TierId } from '../../competitive/tiers';
import { useNow } from '../../hooks/useNow';
import { soundEngine } from '../../audio/soundEngine';
import BuyInScale from '../lobby/BuyInScale';
import { MAX_PLAYER_NAME } from '../lobby/lobbyState';
import type { CompetitivePreview } from '../lobby/stageScene';
import { Emblem, LineIcon } from './CompIcon';
import { fmtClock, fmtFactor, fmtInt, fmtLongClock } from './format';

interface Props {
  navigate: (path: string) => void;
  /** False while another lobby view is in front: timers pause, nothing is reported to the stage. */
  active: boolean;
  profile: CompetitiveProfile;
  update: (fn: (p: CompetitiveProfile) => CompetitiveProfile) => CompetitiveProfile;
  /** The shared player name from the top line. */
  name: string;
  /** "Platz nehmen" without a name: the lobby opens the inline name edit instead. */
  onNeedName: () => void;
  /** Live selection for the table above: tier (hovered or chosen), buy-in, locked. */
  onPreview: (preview: CompetitivePreview) => void;
}

type TierStyle = CSSProperties & Record<'--tier-accent', string>;

/** Why a tier cannot be played right now, or null when it is open. */
export function tierLockReason(tier: CompetitiveTier, rp: number, bankroll: number, minBuyIn: number): 'rp' | 'bankroll' | null {
  if (rp < tier.unlockRp) return 'rp';
  if (bankroll < minBuyIn) return 'bankroll';
  return null;
}

/**
 * Competitive as an edge-anchored console: one hairline row of four stake columns (pure type, no cards) above one
 * band with context, the tactile buy-in scale and the single primary action. Hovering or choosing a tier, and every
 * move of the buy-in, is reported upwards so the table shows that tier's chips and felt signet.
 */
export default function CompetitiveLobby({ navigate, active, profile, update, name, onNeedName, onPreview }: Props) {
  const [selected, setSelected] = useState<TierId | null>(null);
  const [hovered, setHovered] = useState<TierId | null>(null);
  const [buyIn, setBuyIn] = useState(0);
  const now = useNow(active);

  const locked = isCompetitiveLocked(profile, now);
  const lockLeft = locked && profile.competitiveLockedUntil ? profile.competitiveLockedUntil - now : 0;
  const reloadAvailable = canClaimDailyReload(profile.bankroll, profile.lastDailyReloadAt, now);
  const reloadWait = msUntilDailyReload(profile.lastDailyReloadAt, now);

  const minFor = (t: CompetitiveTier) => calculateRatholingMinBuyIn(t, profile.ratholingLocks, now);
  const fallbackTier = COMPETITIVE_TIERS.find((t) => !tierLockReason(t, profile.rp, profile.bankroll, minFor(t))) ?? COMPETITIVE_TIERS[0]!;
  const tier = (selected ? COMPETITIVE_TIERS.find((t) => t.id === selected) : null) ?? fallbackTier;
  const effMin = minFor(tier);
  const effMax = Math.min(tier.maxBuyIn, profile.bankroll);
  const blocked = tierLockReason(tier, profile.rp, profile.bankroll, effMin);

  // Keep the chosen buy-in inside the live range (ratholing floor can expire, bankroll can change).
  // A tier that is only previewed (locked) leaves the chosen buy-in alone.
  useEffect(() => {
    if (effMax < effMin) return;
    const middle = tier.minBuyIn + (tier.maxBuyIn - tier.minBuyIn) / 2;
    setBuyIn((b) => Math.min(effMax, Math.max(effMin, b || middle)));
  }, [tier, effMin, effMax]);

  // The table previews the hovered tier, otherwise the chosen one; its own buy-in only for the chosen, open tier.
  const shownTier = (hovered ? COMPETITIVE_TIERS.find((t) => t.id === hovered) : null) ?? tier;
  const shownLocked = !!tierLockReason(shownTier, profile.rp, profile.bankroll, minFor(shownTier));
  const shownBuyIn = shownTier.id === tier.id && !blocked ? buyIn : shownTier.minBuyIn + (shownTier.maxBuyIn - shownTier.minBuyIn) / 2;
  useEffect(() => {
    if (active) onPreview({ tierId: shownTier.id, buyIn: shownBuyIn, locked: shownLocked });
  }, [active, shownTier.id, shownBuyIn, shownLocked, onPreview]);

  const nameOk = name.trim().length > 0;
  const canStart = !blocked && !locked && buyIn >= effMin && buyIn <= effMax;

  const start = () => {
    if (!canStart) return;
    soundEngine.unlock();
    if (!nameOk) {
      onNeedName();
      return;
    }
    const code = generateCompetitiveRoomCode(tier.id);
    const displayName = name.trim().slice(0, MAX_PLAYER_NAME);
    const strikes = strikesInWindow(profile.earlyLeaveTimestamps, Date.now()).length;
    update((p) => startSession({ ...p, displayName }, { roomCode: code, tierId: tier.id, buyIn, startedAt: Date.now() }));
    saveJoinIntent(code, { tierId: tier.id, name: displayName, buyIn, strikesInLast24h: strikes, currentRp: profile.rp });
    navigate(`/room/${code}`);
  };

  return (
    <section className="lc-dock lc-dock--competitive" data-qa="competitive-lobby" aria-label="Competitive">
      <div className="lc-rail" role="radiogroup" aria-label="Stake-Tier">
        {COMPETITIVE_TIERS.map((t) => {
          const reason = tierLockReason(t, profile.rp, profile.bankroll, minFor(t));
          const isActive = t.id === tier.id;
          const style: TierStyle = { '--tier-accent': t.accentColor };
          return (
            <button
              type="button"
              role="radio"
              aria-checked={isActive}
              key={t.id}
              data-qa={`tier-${t.id}`}
              className={`lc-tier${isActive ? ' is-active' : ''}${reason ? ' is-locked' : ''}`}
              style={style}
              onClick={() => {
                soundEngine.unlock();
                setSelected(t.id);
              }}
              onPointerEnter={(e) => {
                if (e.pointerType === 'mouse') setHovered(t.id);
              }}
              onPointerLeave={() => setHovered(null)}
              onFocus={() => setHovered(t.id)}
              onBlur={() => setHovered(null)}
            >
              <span className="lc-tier-head">
                <span className="lc-tier-id">
                  <Emblem src={t.iconPath} size={18} />
                  <span className="lc-tier-name">{t.name}</span>
                </span>
                {reason === 'rp' ? (
                  <span className="lc-tier-state is-lock">
                    <LineIcon name="lock" size={12} />
                    <span className="lc-num">{fmtInt(t.unlockRp)} RP</span>
                  </span>
                ) : reason === 'bankroll' ? (
                  <span className="lc-tier-state is-lock">
                    <LineIcon name="lock" size={12} />
                    <span className="lc-tier-state-word">Bankroll</span>
                  </span>
                ) : (
                  <span className="lc-tier-state lc-num" title="RP-Faktor">
                    {fmtFactor(t.rpMultiplier)}
                  </span>
                )}
              </span>
              <span className="lc-num lc-tier-blinds">
                {fmtInt(t.smallBlind)}/{fmtInt(t.bigBlind)}
              </span>
              <span className="lc-tier-foot">
                <span className="lc-num">
                  {fmtInt(t.minBuyIn)}–{fmtInt(t.maxBuyIn)}
                </span>{' '}
                · <span className="lc-num">{t.requiredOrbits}</span> Orbits
              </span>
            </button>
          );
        })}
      </div>

      <div className="lc-band" data-qa="buyin">
        <div className="lc-band-context">
          <p className="lc-context-line">
            {tier.name} · <span className="lc-num">{COMPETITIVE_MAX_SEATS}</span>-Max · <span className="lc-num">{tier.requiredActiveHands}</span> Hände Pflicht
          </p>
          {locked ? (
            <p className="lc-context-note is-alert" role="status" data-qa="competitive-lock">
              <LineIcon name="lock" size={12} />
              <span>
                Competitive pausiert · noch <span className="lc-num">{fmtClock(lockLeft)}</span>
              </span>
            </p>
          ) : profile.bankroll < DAILY_RELOAD_THRESHOLD ? (
            <button
              type="button"
              className="lc-text-btn lc-reload"
              disabled={!reloadAvailable}
              onClick={() => update((p) => claimDailyReload(p, Date.now()))}
            >
              <LineIcon name="reload" size={12} />
              {reloadAvailable ? (
                <span>
                  Tages-Reload (<span className="lc-num">+{fmtInt(DAILY_RELOAD_AMOUNT)}</span>)
                </span>
              ) : (
                <span>
                  Reload in <span className="lc-num">{fmtLongClock(reloadWait)}</span>
                </span>
              )}
            </button>
          ) : !blocked && effMin > tier.minBuyIn ? (
            <p className="lc-context-note">
              Nach Gewinn-Ausstieg: mindestens <span className="lc-num">{fmtInt(effMin)}</span> Chips
            </p>
          ) : null}
        </div>

        {blocked ? (
          <p className="lc-band-locked" data-qa="tier-locked-note">
            <LineIcon name="lock" size={13} />
            {blocked === 'rp' ? (
              <span>
                Ab <span className="lc-num">{fmtInt(tier.unlockRp)} RP</span> freigeschaltet · noch{' '}
                <span className="lc-num">{fmtInt(Math.max(0, tier.unlockRp - profile.rp))} RP</span>
              </span>
            ) : (
              <span>
                Bankroll reicht nicht · mindestens <span className="lc-num">{fmtInt(effMin)}</span> Chips
              </span>
            )}
          </p>
        ) : (
          <>
            <div className="lc-band-buyin">
              <p className="lc-buyin-value">
                <span className="lc-num lc-buyin-number" data-qa="buyin-value">
                  {fmtInt(buyIn)}
                </span>
                <span className="lc-buyin-unit">Chips</span>
              </p>
              <BuyInScale min={effMin} max={effMax} step={tier.bigBlind} value={buyIn} onChange={setBuyIn} />
            </div>
            <button type="button" className="lc-cta" data-qa="competitive-start" disabled={!canStart} onClick={start}>
              Platz nehmen
            </button>
          </>
        )}
      </div>
    </section>
  );
}
