import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import {
  calculateRatholingMinBuyIn,
  DAILY_RELOAD_AMOUNT,
  strikesInWindow,
} from '../../../shared/competitive/competitiveEngine';
import { clearRefusal, readRefusal, saveJoinIntent } from '../../competitive/clientSession';
import { formatMatchWait, matchStatusLine, type MatchPreference } from '../../competitive/matchClient';
import { isCompetitiveLocked, lastProfileDeadline, startSession, type CompetitiveProfile } from '../../competitive/profileStore';
import { claimTable } from '../../competitive/tableLock';
import { COMPETITIVE_MAX_SEATS, COMPETITIVE_TIERS, rpRates, type CompetitiveTier, type TierId } from '../../../shared/competitive/tiers';
import { introRoundFor } from '../../croupier/introRound';
import { updateProfile } from '../../hooks/useCompetitiveProfile';
import type { LeftTable } from '../../hooks/useLeftTable';
import { useChipRefill } from '../../hooks/useChipRefill';
import { useMatchmaking, type SearchPhase } from '../../hooks/useMatchmaking';
import { useNowUntil } from '../../hooks/useNow';
import type { Navigate } from '../../hooks/useRoute';
import { soundEngine } from '../../audio/soundEngine';
import BuyInScale from '../lobby/BuyInScale';
import { MAX_PLAYER_NAME } from '../lobby/lobbyState';
import { radioKeys } from '../../utils/radioKeys';
import Qty from '../lobby/Qty';
import type { CompetitivePreview } from '../lobby/stageScene';
import { Emblem, LineIcon } from './CompIcon';
import { fmtClock, fmtFactor, fmtInt, fmtLongClock } from '../../../shared/utils/format';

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

/** What the player reads while the matchmaker does not answer. The buy-in has not moved then. */
const MATCH_TROUBLE: Partial<Record<SearchPhase, string>> = {
  retrying: 'Die Tischsuche antwortet nicht. Wir fragen noch einmal …',
  failed: 'Keine Antwort von der Tischsuche. Bitte noch einmal.',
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
  const now = useNowUntil(active ? lastProfileDeadline(profile) : 0);

  const locked = isCompetitiveLocked(profile, now);
  const lockLeft = locked && profile.competitiveLockedUntil ? profile.competitiveLockedUntil - now : 0;

  const minFor = (t: CompetitiveTier) => calculateRatholingMinBuyIn(t, profile.ratholingLocks, now);
  const fallbackTier = COMPETITIVE_TIERS.find((t) => !tierLockReason(t, profile.rp, profile.bankroll, minFor(t))) ?? COMPETITIVE_TIERS[0];
  const tier = (selected ? COMPETITIVE_TIERS.find((t) => t.id === selected) : null) ?? fallbackTier;
  const effMin = minFor(tier);
  const effMax = Math.min(tier.maxBuyIn, profile.bankroll);
  const blocked = tierLockReason(tier, profile.rp, profile.bankroll, effMin);

  const rates = rpRates(tier, profile.rp);

  // New chips are offered only where nothing else is in the way.
  const refill = useChipRefill(tier, profile, active && blocked === 'bankroll' && !locked && !leftTable, now);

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

  const [preference, setPreference] = useState<MatchPreference>('existing');
  const market = useMatchmaking({
    active: active && !locked,
    tierId: tier.id,
    rating: profile.rp,
    onSeat: (wish, { roomCode, reservationId }) => {
      void (async () => {
        await claimTable(roomCode); // before the buy-in moves, so no other tab takes it for a left table
        updateProfile((p) => startSession({ ...p, displayName: wish.displayName }, { roomCode, tierId: wish.tierId, buyIn: wish.buyIn, startedAt: Date.now() }));
        saveJoinIntent(roomCode, {
          tierId: wish.tierId,
          name: wish.displayName,
          buyIn: wish.buyIn,
          strikesInLast24h: wish.strikes,
          currentRp: profile.rp,
          matchReservationId: reservationId,
        });
        navigate(`/room/${roomCode}`);
      })();
    },
  });
  const matchTrouble = MATCH_TROUBLE[market.phase] ?? null;
  const pauseNow = useNowUntil(active ? market.pausedUntil : 0);
  const retrySeconds = Math.max(0, Math.ceil((market.pausedUntil - pauseNow) / 1000));

  const start = () => {
    if (!canStart || market.searching || retrySeconds) return;
    soundEngine.unlock();
    clearRefusal();
    setRefusal(null);
    if (!nameOk) {
      onNeedName();
      return;
    }
    const intro = introRoundFor('ranked');
    if (intro) return navigate(`/room/${intro}`);
    market.find(
      { tierId: tier.id, buyIn, displayName: name.trim().slice(0, MAX_PLAYER_NAME), strikes: strikesInWindow(profile.earlyLeaveTimestamps, Date.now()).length },
      preference,
    );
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
    cta = refill.action ?? 'Deine Chips reichen nicht';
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
      <div className="lc-tiers" role="radiogroup" aria-label="Stufe" onKeyDown={radioKeys}>
        {COMPETITIVE_TIERS.map((t) => {
          const reason = tierLockReason(t, profile.rp, profile.bankroll, minFor(t));
          const isActive = t.id === tier.id;
          const style: TierStyle = { '--tier-accent': t.accentColor };
          return (
            <button
              type="button"
              role="radio"
              aria-checked={isActive}
              tabIndex={isActive ? 0 : -1}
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
              <Emblem src={t.iconPath} size={20} />
              <span className="lc-tier-name">{t.name}</span>
              <span className="lc-num lc-tier-blinds">
                {fmtInt(t.smallBlind)}/{fmtInt(t.bigBlind)}
              </span>
              {reason && (
                <span className="lc-tier-need">
                  <LineIcon name="lock" size={11} />
                  <span>
                    Ab {reason === 'rp' ? <Qty value={fmtInt(t.unlockRp)} unit="RP" /> : <Qty value={fmtInt(minFor(t))} unit="Chips" />}
                  </span>
                </span>
              )}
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
              <span className="lc-num">{COMPETITIVE_MAX_SEATS}</span>-Max · <span className="lc-num">{tier.requiredActiveHands}</span> Pflicht-Hände ·{' '}
              <Qty value={fmtFactor(rates.rpMultiplier)} unit="RP" />
            </p>
          </div>
          <p className="lc-hero-note" data-qa="hero-note">
            {locked ? (
              <span className="lc-context-note is-alert" role="status" data-qa="competitive-lock">
                Competitive pausiert · Casual bleibt frei spielbar
              </span>
            ) : blocked === 'rp' ? (
              <span className="lc-context-note" data-qa="tier-locked-note">
                Noch <Qty value={fmtInt(Math.max(0, tier.unlockRp - profile.rp))} unit="RP" /> · Vorschau auf dem Tisch
              </span>
            ) : refill.offer?.kind === 'paid' ? (
              <span className="lc-context-note" data-qa="refill-note">
                Auf <Qty value={fmtInt(refill.offer.chips)} unit="Chips" /> für <Qty value={fmtInt(refill.offer.price)} unit="RP" />
              </span>
            ) : refill.offer?.kind === 'free' ? (
              <span className="lc-context-note" data-qa="refill-note">
                {refill.offer.waitMs ? (
                  <>
                    Kostenlos auffüllen in <span className="lc-num">{fmtLongClock(refill.offer.waitMs)}</span>
                  </>
                ) : (
                  <>
                    Einmal am Tag kostenlos auf <Qty value={fmtInt(DAILY_RELOAD_AMOUNT)} unit="Chips" />
                  </>
                )}
              </span>
            ) : refill.offer?.kind === 'short' ? (
              <span className="lc-context-note" data-qa="refill-note">
                Auffüllen ab <Qty value={fmtInt(refill.offer.needRp)} unit="RP" />
              </span>
            ) : blocked === 'bankroll' ? (
              <span className="lc-context-note" data-qa="tier-locked-note">
                Mindestens <Qty value={fmtInt(effMin)} unit="Chips" /> nötig
              </span>
            ) : effMin > tier.minBuyIn ? (
              <span className="lc-context-note">
                Nach Gewinn-Ausstieg: mindestens <Qty value={fmtInt(effMin)} unit="Chips" />
              </span>
            ) : rates.rpMultiplier < tier.rpMultiplier ? (
              <span className="lc-context-note" data-qa="below-league">Unter deiner Liga zählen Gewinne halb</span>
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
              {refusal} Dein Buy-In ist zurück bei deinen Chips.
            </p>
          )
        )}
        {refill.line && (
          <div className="lc-match" data-qa="refill-line">
            <p className="lc-match-status is-open" role="status">
              {refill.line}
            </p>
            {refill.cancel && (
              <button type="button" className="lc-text-btn" data-qa="refill-cancel" onClick={refill.cancel}>
                Abbrechen
              </button>
            )}
          </div>
        )}
        {(market.offered || matchTrouble) && !leftTable && !blocked && !locked && (
          <div className="lc-match" data-qa="match-choice">
            {market.phase === 'waiting' ? (
              <>
                <p className="lc-match-status" role="status" data-qa="match-status">
                  Alle Plätze belegt · Platz nach der Hand {formatMatchWait(market.waitMs)}
                </p>
                <button type="button" className="lc-text-btn" data-qa="match-cancel" onClick={market.cancel}>
                  Abbrechen
                </button>
              </>
            ) : (
              <>
                <div className="lc-match-options" role="radiogroup" aria-label="Tisch" onKeyDown={radioKeys}>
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
                      tabIndex={preference === id ? 0 : -1}
                      data-qa={`match-${id}`}
                      className={`lc-match-option${preference === id ? ' is-active' : ''}`}
                      onClick={() => setPreference(id)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <p className={`lc-match-status${matchTrouble ? ' is-open' : ''}`} role="status" data-qa="match-status">
                  {matchTrouble ?? (market.listing ? matchStatusLine(market.listing, preference) : '\u00a0')}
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
            className={`lc-cta${(blocked || locked || leftTable) && !comeBack && !refill.run ? ' is-quiet' : ''}`}
            data-qa="competitive-start"
            disabled={!comeBack && !refill.run && (!canStart || market.searching || retrySeconds > 0)}
            onClick={comeBack ?? refill.run ?? start}
          >
            {retrySeconds > 0 && !leftTable ? `Bitte warte ${retrySeconds} s` : cta}
          </button>
        </div>

      </div>
    </section>
  );
}
