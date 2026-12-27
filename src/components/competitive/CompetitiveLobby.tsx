import { useEffect, useRef, useState, type ReactNode, type SyntheticEvent } from 'react';
import {
  applyDailyReload,
  calculateRatholingMinBuyIn,
  calculateSessionRpDelta,
  strikesInWindow,
} from '../../../shared/competitive/competitiveEngine';
import { clearRefusal, readRefusal, saveJoinIntent } from '../../competitive/clientSession';
import { formatMatchWait, matchStatusLine, type MatchPreference } from '../../competitive/matchClient';
import { isCompetitiveLocked, lastProfileDeadline, startSession, type CompetitiveProfile } from '../../competitive/profileStore';
import { claimTable } from '../../competitive/tableLock';
import { COMPETITIVE_TIERS, isTierId, rpRates, type CompetitiveTier, type TierId } from '../../../shared/competitive/tiers';
import { refilledBankroll, refillOffer } from '../../../shared/competitive/refill';
import { introRoundFor } from '../../croupier/introRound';
import { updateProfile } from '../../hooks/useCompetitiveProfile';
import type { LeftTable } from '../../hooks/useLeftTable';
import { useChipRefill } from '../../hooks/useChipRefill';
import { useMatchmaking, type SearchPhase } from '../../hooks/useMatchmaking';
import { useNowUntil } from '../../hooks/useNow';
import type { Navigate } from '../../hooks/useRoute';
import { soundEngine } from '../../audio/soundEngine';
import { fmtClock, fmtInt, fmtLongClock } from '../../../shared/utils/format';
import BuyInScale from '../lobby/BuyInScale';
import { MAX_PLAYER_NAME, type LobbyView } from '../lobby/lobbyState';
import Qty from '../lobby/Qty';
import { useWholeLines } from '../lobby/SetupRows';
import type { CompetitivePreview } from '../lobby/stageScene';
import Button from '../ui/Button';
import Choice from '../ui/Choice';
import Icon from '../ui/Icon';
import Loader from '../ui/Loader';
import Note from '../ui/Note';
import { Emblem } from './CompIcon';
import SeasonStanding from './SeasonStanding';

interface Props {
  navigate: Navigate;
  /** False while another lobby view is in front: timers pause, nothing is reported to the stage. */
  active: boolean;
  profile: CompetitiveProfile;
  /** Place in the ranking of the season, null while it changes nothing. */
  position: number | null;
  /** The shared player name from the top line. */
  name: string;
  /** "Platz nehmen" without a name: the lobby opens the inline name edit instead. */
  onNeedName: () => void;
  /** Another view of the lobby, where the way to this table leads through it. */
  onView: (view: LobbyView) => void;
  /** The table a buy-in is still at, or null. Until it is cleared up there is no new seat. */
  leftTable: LeftTable | null;
  /** Live selection for the table above: tier (hovered or chosen), buy-in, locked. */
  onPreview: (preview: CompetitivePreview) => void;
}

const LEFT_TABLE_TEXT: Record<LeftTable['kind'], string> = {
  asking: 'Deine letzte Runde wird noch abgerechnet.',
  elsewhere: 'Du spielst schon in einem anderen Tab. Mach dort weiter.',
  seated: 'Deine Runde läuft noch. Ohne dich wird sie nach 90 Sekunden abgerechnet.',
};

/** What the player reads while the matchmaker does not answer. The buy-in has not moved then. */
const MATCH_TROUBLE: Partial<Record<SearchPhase, string>> = {
  retrying: 'Die Tischsuche antwortet nicht. Wir fragen noch einmal.',
  failed: 'Die Tischsuche antwortet nicht. Such gleich noch einmal, deine Chips sind unverändert.',
};

/** Why a tier cannot be played right now, or null when it is open. */
export function tierLockReason(tier: CompetitiveTier, rp: number, bankroll: number, minBuyIn: number): 'rp' | 'bankroll' | null {
  if (rp < tier.unlockRp) return 'rp';
  if (bankroll < minBuyIn) return 'bankroll';
  return null;
}

/**
 * The menu of Competitive: the own league, the four stakes to choose from, the buy-in and one way to the table. Every
 * stake under the pointer or chosen, and every move of the buy-in, is reported upwards, so the table shows it. A stake
 * that is still locked can be looked at the same way.
 */
export default function CompetitiveLobby({ navigate, active, profile, position, name, onNeedName, onView, onPreview, leftTable }: Props) {
  const [selected, setSelected] = useState<TierId | null>(null);
  const [hovered, setHovered] = useState<TierId | null>(null);
  const [wanted, setWanted] = useState(0);
  const [refusal, setRefusal] = useState(readRefusal);
  const now = useNowUntil(active ? lastProfileDeadline(profile) : 0);
  const listRef = useRef<HTMLDivElement>(null);
  useWholeLines(listRef);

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

  // The chosen buy-in inside the live range (ratholing floor can expire, bankroll can change), first the middle of it.
  // A tier that is only previewed (locked) leaves the chosen buy-in alone.
  const middle = tier.minBuyIn + (tier.maxBuyIn - tier.minBuyIn) / 2;
  const buyIn = effMax < effMin ? wanted : Math.min(effMax, Math.max(effMin, wanted || middle));
  useEffect(() => setWanted(buyIn), [buyIn]);

  // The table previews the hovered tier, otherwise the chosen one; its own buy-in only for the chosen, open tier.
  const shownTier = (hovered ? COMPETITIVE_TIERS.find((t) => t.id === hovered) : null) ?? tier;
  const shownLocked = !!tierLockReason(shownTier, profile.rp, profile.bankroll, minFor(shownTier));
  const shownBuyIn = shownTier.id === tier.id && !blocked ? buyIn : shownTier.minBuyIn + (shownTier.maxBuyIn - shownTier.minBuyIn) / 2;
  useEffect(() => {
    if (active) onPreview({ tierId: shownTier.id, buyIn: shownBuyIn, locked: shownLocked });
  }, [active, shownTier.id, shownBuyIn, shownLocked, onPreview]);

  const searchable = !leftTable && !locked;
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

  // Where to go from a stake that cannot be played and not be filled up for: the highest one that can.
  const reach = (t: CompetitiveTier): 0 | 1 | 2 => {
    const reason = tierLockReason(t, profile.rp, profile.bankroll, minFor(t));
    if (!reason) return 2;
    if (reason === 'rp') return 0;
    const offer = refillOffer(t, profile, now);
    return offer.kind === 'paid' || (offer.kind === 'free' && !offer.waitMs) ? 1 : 0;
  };
  const better = COMPETITIVE_TIERS.filter((t) => t.id !== tier.id && reach(t)).sort((a, b) => reach(a) - reach(b) || a.bigBlind - b.bigBlind).at(-1);
  const stuck = searchable && (blocked === 'rp' || (!!refill.offer && !refill.run));

  // What the one main button says and does. It is never a dead end: a stake out of reach leads to one that can be played.
  const waiting = searchable && !blocked && market.phase === 'waiting';
  let cta: ReactNode = 'Platz nehmen';
  let press = start;
  if (leftTable?.kind === 'seated') {
    cta = 'Zurück an den Tisch';
    press = () => navigate(`/room/${leftTable.roomCode}`);
  } else if (locked) cta = <>Weiter in <span className="num">{fmtClock(lockLeft)}</span></>;
  else if (stuck) {
    cta = better ? `Zu ${better.name}` : 'Zu den Challenges';
    press = () => (better ? setSelected(better.id) : onView('challenges'));
  } else if (refill.run) {
    cta = refill.action;
    press = refill.run;
  } else if (retrySeconds > 0) cta = <>Bitte warte <span className="num">{retrySeconds} s</span></>;
  else if (market.searching) cta = 'Platz wird gesucht';
  const dead = press === start && (!canStart || retrySeconds > 0);

  const rangeMin = blocked ? tier.minBuyIn : effMin;
  const rangeMax = blocked ? tier.maxBuyIn : effMax;
  const shownValue = blocked ? middle : buyIn;

  /** What this buy-in brings when it is doubled, and takes when it is lost. */
  const rpFor = (net: number) => Math.abs(calculateSessionRpDelta(net, tier.bigBlind, rates));

  /** The stake under the pointer or the keyboard is the one on the table. */
  const look = (e: SyntheticEvent) => {
    const id = (e.target as HTMLElement).closest<HTMLElement>('[data-tier]')?.dataset.tier;
    setHovered(isTierId(id) ? id : null);
  };

  const chips = (amount: number) => <Qty value={fmtInt(amount)} unit="Chips" />;
  const rp = (amount: number) => <Qty value={fmtInt(amount)} unit="RP" />;
  const { offer } = refill;

  /** In place of the buy-in, where there is nothing to buy in with: what is missing, or what new chips cost. */
  let instead: ReactNode = null;
  if (searchable && blocked === 'rp') {
    instead = (
      <div className="lc-instead" data-qa="tier-locked-note">
        <p className="lc-instead-what">Noch {rp(tier.unlockRp - profile.rp)}</p>
        <p>
          Dann ist {tier.name} offen. So sieht der Tisch aus, das Buy-In liegt zwischen <span className="num">{fmtInt(tier.minBuyIn)}</span> und <span className="lc-nowrap">{chips(tier.maxBuyIn)}.</span>
        </p>
      </div>
    );
  } else if (offer) {
    instead = (
      <div className="lc-instead" data-qa="refill-note">
        <p className="lc-instead-what">
          <span className="num">{fmtInt(profile.bankroll)}</span>
          <Icon name="arrow-right" size={24} />
          <span className="kyoto-sr-only">werden</span>
          {chips(offer.kind === 'free' ? applyDailyReload(profile.bankroll) : refilledBankroll(tier, profile.bankroll))}
        </p>
        <p>
          {offer.kind === 'paid' && <>kostet {rp(offer.price)}</>}
          {offer.kind === 'free' && (offer.waitMs ? <>Kostenlos auffüllen in <span className="num">{fmtLongClock(offer.waitMs)}</span></> : 'kostenlos, einmal am Tag')}
          {offer.kind === 'short' && <>Auffüllen geht hier ab <span className="lc-nowrap">{rp(offer.needRp)}.</span> Dir fehlen noch <span className="lc-nowrap">{rp(offer.needRp - profile.rp)}.</span></>}
        </p>
      </div>
    );
  }

  /** The one thing to know above the button: what stands in the way, what is going on, else what this buy-in is played for. */
  let say: ReactNode;
  if (leftTable) {
    say = (
      <div role="status" data-qa="left-table">
        {leftTable.kind === 'asking' ? <Loader inline>{LEFT_TABLE_TEXT.asking}</Loader> : <Note tone="info">{LEFT_TABLE_TEXT[leftTable.kind]}</Note>}
      </div>
    );
  } else if (refusal) {
    say = (
      <div role="status" data-qa="join-refusal">
        <Note>{refusal} Dein Buy-In ist zurück bei deinen Chips.</Note>
      </div>
    );
  } else if (locked) say = <Note tone="warn"><span data-qa="competitive-lock">Du bist zu oft früh gegangen, deshalb eine kurze Pause. Casual spielst du weiter.</span></Note>;
  else if (offer) {
    say = refill.line && (
      <div role="status" data-qa="refill-line">
        <Note tone={refill.tone} icon={refill.tone === 'warn' ? 'warning' : undefined}>{refill.line}</Note>
      </div>
    );
  } else if (waiting) {
    say = (
      <div data-qa="match-status">
        <Loader inline>
          Alle Plätze sind belegt. Der nächste gehört dir, <span className="lc-nowrap">Wartezeit {formatMatchWait(market.waitMs)}.</span>
        </Loader>
      </div>
    );
  } else if (matchTrouble) {
    say = (
      <div role="status" data-qa="match-status">
        <Note tone={market.phase === 'failed' ? 'bad' : 'info'}>{matchTrouble}</Note>
      </div>
    );
  } else {
    say = (
      <div className="lc-terms" data-qa="tier-terms">
        <p>
          Verdoppelt: <Qty value={`+${fmtInt(rpFor(shownValue))}`} unit="RP" /> · Verloren: <Qty value={`−${fmtInt(rpFor(-shownValue))}`} unit="RP" />
        </p>
        <p>
          Mindestens <span className="num">{tier.requiredActiveHands}</span> Hände, <span className="lc-nowrap">sonst <Qty value={`−${fmtInt(tier.leaveRpPenalty)}`} unit="RP" /></span>
        </p>
        {!blocked && effMin > tier.minBuyIn ? (
          <p>Du bist hier vorhin mit Gewinn gegangen. Zurück geht es ab <span className="lc-nowrap">{chips(effMin)}.</span></p>
        ) : (
          rates.rpMultiplier < tier.rpMultiplier && <p data-qa="below-league">Unter deiner Liga zählen Gewinne halb.</p>
        )}
      </div>
    );
  }

  return (
    <section className="lc-dock lc-dock--competitive" data-qa="competitive-lobby" aria-label="Competitive">
      <h1 className="kyoto-sr-only">Competitive</h1>
      <div className="lc-set-list" ref={listRef} inert={waiting}>
        <SeasonStanding rp={profile.rp} position={position} />

        <div className="lc-tiers" onPointerOver={(e) => e.pointerType === 'mouse' && look(e)} onPointerLeave={() => setHovered(null)} onFocus={look} onBlur={() => setHovered(null)}>
          <Choice
            label="Einsatz"
            value={tier.id}
            onChange={setSelected}
            options={COMPETITIVE_TIERS.map((t) => {
              const reason = tierLockReason(t, profile.rp, profile.bankroll, minFor(t));
              return {
                value: t.id,
                qa: `tier-${t.id}`,
                data: { 'data-tier': t.id },
                className: `lc-tier${reason ? ' is-locked' : ''}`,
                label: (
                  <>
                    {reason && t.id !== tier.id ? <Icon name="lock" /> : <Emblem src={t.iconPath} size={20} />}
                    <span className="lc-tier-name">{t.name}</span>
                  </>
                ),
                note: (
                  <>
                    <span className="num">{`${fmtInt(t.smallBlind)}/${fmtInt(t.bigBlind)}`}</span>
                    <span className="lc-tier-need">{reason ? <>Ab {reason === 'rp' ? rp(t.unlockRp) : chips(minFor(t))}</> : 'Offen'}</span>
                  </>
                ),
              };
            })}
          />
        </div>

        {instead ?? (
          <div className="lc-buyin" data-qa="buyin">
            <p className="lc-buyin-line">
              <span className="ui-field-label">Dein Buy-In</span>
              <Qty className="lc-buyin-value" size="l" value={fmtInt(shownValue)} unit="Chips" qa="buyin-value" />
            </p>
            <BuyInScale min={rangeMin} max={rangeMax} step={tier.bigBlind} value={shownValue} onChange={setWanted} disabled={!searchable || !!blocked || waiting} />
          </div>
        )}

        {searchable && !blocked && !waiting && (market.offered || matchTrouble) && (
          <div className="lc-match" data-qa="match-choice">
            <Choice
              label="Tisch"
              value={preference}
              onChange={setPreference}
              options={[
                { value: 'existing', qa: 'match-existing', label: 'Offener Tisch' },
                { value: 'fresh', qa: 'match-fresh', label: 'Neuer Tisch' },
              ]}
            />
            {!matchTrouble && (
              <p className="ui-text is-soft" role="status" data-qa="match-status">
                {/* The dot stays with the first half when the line breaks. */}
                {market.listing ? matchStatusLine(market.listing, preference).replace(' · ', '\u00a0· ') : '\u00a0'}
              </p>
            )}
          </div>
        )}
      </div>

      <div className="lc-step-foot">
        {say}
        <div className="lc-go ui-actions">
          {refill.cancel && (
            <Button key="cancel" kind="quiet" size="l" data-qa="refill-cancel" onClick={refill.cancel}>
              Abbrechen
            </Button>
          )}
          {waiting ? (
            <Button key="go" size="l" display data-qa="match-cancel" onClick={market.cancel}>
              Abbrechen
            </Button>
          ) : (
            <Button key="go" kind="main" size="l" icon={locked && !leftTable ? 'lock' : undefined} data-qa="competitive-start" disabled={dead} loading={searchable && !blocked && market.searching} onClick={press}>
              {cta}
            </Button>
          )}
        </div>
      </div>
    </section>
  );
}
