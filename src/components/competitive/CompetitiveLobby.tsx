import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import {
  calculateRatholingMinBuyIn,
  canClaimDailyReload,
  DAILY_RELOAD_AMOUNT,
  DAILY_RELOAD_THRESHOLD,
  msUntilDailyReload,
  strikesInWindow,
} from '../../competitive/competitiveEngine';
import { clearRefusal, generateCompetitiveRoomCode, readRefusal, saveJoinIntent } from '../../competitive/clientSession';
import {
  cancelMatchSeat,
  fetchMatchListing,
  formatMatchWait,
  matchStatusLine,
  requestMatchSeat,
  type MatchListing,
  type MatchPreference,
  type MatchRequestResult,
} from '../../competitive/matchClient';
import { claimDailyReload, isCompetitiveLocked, startSession, type CompetitiveProfile } from '../../competitive/profileStore';
import { claimTable } from '../../competitive/tableLock';
import { COMPETITIVE_MAX_SEATS, COMPETITIVE_TIERS, type CompetitiveTier, type TierId } from '../../competitive/tiers';
import { updateProfile } from '../../hooks/useCompetitiveProfile';
import type { LeftTable } from '../../hooks/useLeftTable';
import { useNow } from '../../hooks/useNow';
import type { Navigate } from '../../hooks/useRoute';
import { soundEngine } from '../../audio/soundEngine';
import BuyInScale from '../lobby/BuyInScale';
import { MAX_PLAYER_NAME } from '../lobby/lobbyState';
import Qty from '../lobby/Qty';
import type { CompetitivePreview } from '../lobby/stageScene';
import { Emblem, LineIcon } from './CompIcon';
import { fmtClock, fmtFactor, fmtInt, fmtLongClock } from './format';

interface Props {
  navigate: Navigate;
  /** False while another lobby view is in front: timers pause, nothing is reported to the stage. */
  active: boolean;
  profile: CompetitiveProfile;
  /** The shared player name from the top line. */
  name: string;
  /** "Platz nehmen" without a name: the lobby opens the inline name edit instead. */
  onNeedName: () => void;
  /** The table a buy-in is still at, or null. Until it is cleared up there is no new seat. */
  leftTable: LeftTable | null;
  /** Live selection for the table above: tier (hovered or chosen), buy-in, locked. */
  onPreview: (preview: CompetitivePreview) => void;
}

const LEFT_TABLE_TEXT: Record<LeftTable['kind'], string> = {
  asking: 'Deine letzte Partie wird noch abgerechnet …',
  elsewhere: 'Du spielst gerade in einem anderen Tab.',
  seated: 'Deine Partie läuft noch. Ohne dich wird sie nach 90 Sekunden abgerechnet.',
};

type TierStyle = CSSProperties & Record<'--tier-accent', string>;

/** Why a tier cannot be played right now, or null when it is open. */
export function tierLockReason(tier: CompetitiveTier, rp: number, bankroll: number, minBuyIn: number): 'rp' | 'bankroll' | null {
  if (rp < tier.unlockRp) return 'rp';
  if (bankroll < minBuyIn) return 'bankroll';
  return null;
}

/**
 * Competitive as an asymmetric game menu at the lower edge, floating on the room's shadow without a bar behind it:
 * bottom left the four stakes as a plain type list, bottom right the chosen stake in large type with the tactile
 * buy-in scale and the single primary action. Hovering or choosing a tier, and every move of the buy-in, is reported
 * upwards so the table shows that tier's chips and felt signet.
 */
export default function CompetitiveLobby({ navigate, active, profile, name, onNeedName, onPreview, leftTable }: Props) {
  const [selected, setSelected] = useState<TierId | null>(null);
  const [hovered, setHovered] = useState<TierId | null>(null);
  const [buyIn, setBuyIn] = useState(0);
  const [refusal, setRefusal] = useState(readRefusal);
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
  const canStart = !leftTable && !blocked && !locked && buyIn >= effMin && buyIn <= effMax;

  // Public tables (2B): the lobby asks the matchmaker for a seat. While the directory is not deployed every call
  // answers null and the old flow (own fresh room, local arrivals) stays exactly as it was.
  const [preference, setPreference] = useState<MatchPreference>('existing');
  const [listing, setListing] = useState<MatchListing | null>(null);
  const [retryAt, setRetryAt] = useState(0);
  // A 429 says matchmaking is ON. Without a listing yet, never fall back to an own fresh table (buy-in) after it.
  const sawLimit = useRef(false);
  const retrySeconds = Math.max(0, Math.ceil((retryAt - now) / 1000));
  const [asking, setAsking] = useState(false);
  const [waiting, setWaiting] = useState<{ waitMs: number | null } | null>(null);
  const pending = useRef<{ tierId: TierId; buyIn: number; displayName: string; strikes: number } | null>(null);

  useEffect(() => {
    if (!active || locked) return;
    let alive = true;
    const load = () => {
      if (Date.now() < retryAt) return;
      let limited = false;
      void fetchMatchListing(tier.id, fetch, seconds => {
        limited = true;
        sawLimit.current = true;
        if (alive) setRetryAt(Date.now() + seconds * 1000);
      }).then(l => { if (alive && !limited) setListing(l); });
    };
    load();
    const id = window.setInterval(load, 5000);
    return () => {
      alive = false;
      window.clearInterval(id);
    };
  }, [active, locked, tier.id, retryAt]);

  const enterRoom = useCallback(
    async (code: string, p: { tierId: TierId; buyIn: number; displayName: string; strikes: number }, matchReservationId?: string) => {
      await claimTable(code); // before the buy-in moves, so no other tab takes it for a left table
      updateProfile((prof) => startSession({ ...prof, displayName: p.displayName }, { roomCode: code, tierId: p.tierId, buyIn: p.buyIn, startedAt: Date.now() }));
      saveJoinIntent(code, { tierId: p.tierId, name: p.displayName, buyIn: p.buyIn, strikesInLast24h: p.strikes, currentRp: profile.rp, matchReservationId });
      navigate(`/room/${code}`);
    },
    [navigate, profile.rp],
  );

  const handleResult = useCallback(
    (r: MatchRequestResult | null): boolean => {
      const p = pending.current;
      if (!p) return true;
      if (r?.status === 'limited') {
        sawLimit.current = true;
        pending.current = null;
        setWaiting(null);
        setRetryAt(Date.now() + r.seconds * 1000);
        return true;
      }
      if (r?.status === 'reserved') {
        pending.current = null;
        setWaiting(null);
        void enterRoom(r.roomCode, p, r.reservationId);
        return true;
      }
      if (r?.status === 'waiting') {
        setWaiting({ waitMs: r.waitMs });
        return false;
      }
      // Off, unreachable or refused: the old way, an own fresh table.
      pending.current = null;
      setWaiting(null);
      void enterRoom(generateCompetitiveRoomCode(p.tierId), p);
      return true;
    },
    [enterRoom],
  );

  // Waiting for a chair after a hand: ask again every 3 s (idempotent per browser, keeps the place in the queue).
  useEffect(() => {
    if (!waiting || !active || retrySeconds) return;
    const id = window.setInterval(() => {
      const p = pending.current;
      if (!p) return;
      void requestMatchSeat({ tierId: p.tierId, rating: profile.rp, preference: 'existing' }).then(handleResult);
    }, 3000);
    return () => window.clearInterval(id);
  }, [waiting, active, profile.rp, handleResult, retrySeconds]);

  const cancelWaiting = () => {
    pending.current = null;
    setWaiting(null);
    void cancelMatchSeat();
  };

  const start = () => {
    if (!canStart || asking || waiting || retrySeconds) return;
    soundEngine.unlock();
    clearRefusal();
    setRefusal(null);
    if (!nameOk) {
      onNeedName();
      return;
    }
    const p = {
      tierId: tier.id,
      buyIn,
      displayName: name.trim().slice(0, MAX_PLAYER_NAME),
      strikes: strikesInWindow(profile.earlyLeaveTimestamps, Date.now()).length,
    };
    if (!listing && !sawLimit.current) {
      void enterRoom(generateCompetitiveRoomCode(p.tierId), p);
      return;
    }
    pending.current = p;
    setAsking(true);
    void requestMatchSeat({ tierId: p.tierId, rating: profile.rp, preference })
      .then(handleResult)
      .finally(() => setAsking(false));
  };

  // What the one primary action says. A tier that is only previewed keeps the button in place, quietly switched off.
  let cta: ReactNode = 'Platz nehmen';
  if (leftTable?.kind === 'seated') {
    cta = 'Zurück an den Tisch';
  } else if (locked) {
    cta = (
      <>
        <LineIcon name="lock" size={13} />
        <span className="lc-num">{fmtClock(lockLeft)}</span>
      </>
    );
  } else if (blocked === 'rp') {
    cta = (
      <span>
        Ab <Qty value={fmtInt(tier.unlockRp)} unit="RP" /> freigeschaltet
      </span>
    );
  } else if (blocked === 'bankroll') {
    cta = 'Bankroll reicht nicht';
  }

  const comeBack = leftTable?.kind === 'seated' ? () => navigate(`/room/${leftTable.roomCode}`) : null;

  const rangeMin = blocked ? tier.minBuyIn : effMin;
  const rangeMax = blocked ? tier.maxBuyIn : effMax;
  const middle = tier.minBuyIn + (tier.maxBuyIn - tier.minBuyIn) / 2;
  // First paint (before the range effect ran) already stands on the middle of the range, never on 0.
  const shownValue = blocked ? middle : Math.min(rangeMax, Math.max(rangeMin, buyIn || middle));

  return (
    <section className="lc-dock lc-dock--competitive" data-qa="competitive-lobby" aria-label="Competitive">
      {/* Left: the four stakes as a plain type list. No boxes; the active one carries a 2px mark in its colour. */}
      <div className="lc-tiers" role="radiogroup" aria-label="Stake-Tier">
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
              title={reason === 'rp' ? `Ab ${fmtInt(t.unlockRp)} RP` : reason === 'bankroll' ? 'Bankroll reicht nicht' : undefined}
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
              <Emblem src={t.iconPath} size={20} />
              <span className="lc-tier-name">{t.name}</span>
              <span className="lc-num lc-tier-blinds">
                {fmtInt(t.smallBlind)}/{fmtInt(t.bigBlind)}
              </span>
              <span className="lc-tier-lock">{reason && <LineIcon name="lock" size={12} />}</span>
            </button>
          );
        })}
      </div>

      {/* Right: the chosen stake in large type, the buy-in and the one action. */}
      <div className="lc-hero" data-qa="buyin" style={{ '--tier-accent': tier.accentColor } as TierStyle}>
        <div className="lc-hero-head">
          <p className="lc-hero-blinds" data-qa="hero-blinds" aria-label={`Blinds ${tier.smallBlind} / ${tier.bigBlind}`}>
            <span className="lc-num">{fmtInt(tier.smallBlind)}</span>
            <span className="lc-hero-slash" aria-hidden>
              /
            </span>
            <span className="lc-num">{fmtInt(tier.bigBlind)}</span>
          </p>
          <div className="lc-hero-id">
            <p className="lc-hero-name">{tier.name}</p>
            <p className="lc-hero-meta">
              <span className="lc-num">{COMPETITIVE_MAX_SEATS}</span>-Max · <span className="lc-num">{tier.requiredOrbits}</span> Orbits Pflicht ·{' '}
              <Qty value={fmtFactor(tier.rpMultiplier)} unit="RP" />
            </p>
          </div>
          <p className="lc-hero-note" data-qa="hero-note">
            {locked ? (
              <span className="lc-context-note is-alert" role="status" data-qa="competitive-lock">
                Competitive pausiert · Casual bleibt frei spielbar
              </span>
            ) : profile.bankroll < DAILY_RELOAD_THRESHOLD ? (
              <button
                type="button"
                className="lc-text-btn lc-reload"
                data-qa="daily-reload"
                disabled={!reloadAvailable}
                onClick={() => updateProfile((p) => claimDailyReload(p, Date.now()))}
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
            ) : blocked === 'rp' ? (
              <span className="lc-context-note" data-qa="tier-locked-note">
                Noch <Qty value={fmtInt(Math.max(0, tier.unlockRp - profile.rp))} unit="RP" /> · Vorschau auf dem Tisch
              </span>
            ) : blocked === 'bankroll' ? (
              <span className="lc-context-note" data-qa="tier-locked-note">
                Mindestens <Qty value={fmtInt(effMin)} unit="Chips" /> Bankroll
              </span>
            ) : effMin > tier.minBuyIn ? (
              <span className="lc-context-note">
                Nach Gewinn-Ausstieg: mindestens <Qty value={fmtInt(effMin)} unit="Chips" />
              </span>
            ) : null}
          </p>
        </div>

        {leftTable ? (
          <p className="lc-match-status is-open" role="status" data-qa="left-table">
            {LEFT_TABLE_TEXT[leftTable.kind]}
          </p>
        ) : (
          refusal && (
            <p className="lc-match-status is-open" role="status" data-qa="join-refusal">
              {refusal} Dein Buy-in ist zurück in der Bankroll.
            </p>
          )
        )}
        {listing && !leftTable && !blocked && !locked && (
          <div className="lc-match" data-qa="match-choice">
            {waiting ? (
              <>
                <p className="lc-match-status" role="status" data-qa="match-status">
                  Alle Plätze belegt · Platz nach der Hand {formatMatchWait(waiting.waitMs)}
                </p>
                <button type="button" className="lc-text-btn" data-qa="match-cancel" onClick={cancelWaiting}>
                  Abbrechen
                </button>
              </>
            ) : (
              <>
                <div className="lc-match-options" role="radiogroup" aria-label="Tisch">
                  {(
                    [
                      ['existing', 'An bestehenden Tisch setzen'],
                      ['fresh', 'Frischen Tisch suchen'],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      role="radio"
                      aria-checked={preference === id}
                      data-qa={`match-${id}`}
                      className={`lc-match-option${preference === id ? ' is-active' : ''}`}
                      onClick={() => setPreference(id)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <p className="lc-match-status" data-qa="match-status">
                  {matchStatusLine(listing, preference)}
                </p>
              </>
            )}
          </div>
        )}

        <div className="lc-hero-play">
          <div className="lc-hero-buyin">
            <Qty className="lc-buyin-value" numClassName="lc-buyin-number" value={fmtInt(shownValue)} unit="Chips" qa="buyin-value" />
            <BuyInScale min={rangeMin} max={rangeMax} step={tier.bigBlind} value={shownValue} onChange={setBuyIn} disabled={!!blocked || !!leftTable} />
          </div>
          <button
            type="button"
            className={`lc-cta${(blocked || locked || leftTable) && !comeBack ? ' is-quiet' : ''}`}
            data-qa="competitive-start"
            disabled={!comeBack && (!canStart || asking || !!waiting || retrySeconds > 0)}
            onClick={comeBack ?? start}
          >
            {retrySeconds > 0 && !leftTable ? `Bitte warte ${retrySeconds} s` : cta}
          </button>
        </div>

      </div>
    </section>
  );
}
