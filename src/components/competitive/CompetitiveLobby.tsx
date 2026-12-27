import { useEffect, useState, type ReactNode, type SyntheticEvent } from 'react';
import {
  calculateRatholingMinBuyIn,
  calculateSessionRpDelta,
  DAILY_RELOAD_AMOUNT,
  strikesInWindow,
} from '../../../shared/competitive/competitiveEngine';
import { clearRefusal, readRefusal, saveJoinIntent } from '../../competitive/clientSession';
import { formatMatchWait, matchStatusLine, type MatchPreference } from '../../competitive/matchClient';
import { isCompetitiveLocked, lastProfileDeadline, startSession, type CompetitiveProfile } from '../../competitive/profileStore';
import { claimTable } from '../../competitive/tableLock';
import { COMPETITIVE_TIERS, isTierId, rpRates, type CompetitiveTier, type TierId } from '../../../shared/competitive/tiers';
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
import Qty from '../lobby/Qty';
import type { CompetitivePreview } from '../lobby/stageScene';
import Button from '../ui/Button';
import Choice from '../ui/Choice';
import Icon from '../ui/Icon';
import Loader from '../ui/Loader';
import Note from '../ui/Note';
import { Emblem } from './CompIcon';
import SeasonStanding from './SeasonStanding';
import { fmtClock, fmtInt, fmtLongClock } from '../../../shared/utils/format';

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
export default function CompetitiveLobby({ navigate, active, profile, position, name, onNeedName, onPreview, leftTable }: Props) {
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

  const comeBack = leftTable?.kind === 'seated' ? () => navigate(`/room/${leftTable.roomCode}`) : null;

  // What the one main button says. A stake that is only looked at keeps the button in its place, switched off.
  let cta: ReactNode = 'Platz nehmen';
  if (comeBack) cta = 'Zurück an den Tisch';
  else if (locked) cta = <>Weiter in <span className="num">{fmtClock(lockLeft)}</span></>;
  else if (blocked === 'rp') cta = <>Ab <Qty value={fmtInt(tier.unlockRp)} unit="RP" /> offen</>;
  else if (blocked === 'bankroll') cta = refill.action ?? 'Deine Chips reichen nicht';
  else if (leftTable) cta = 'Platz nehmen';
  else if (retrySeconds > 0) cta = <>Bitte warte <span className="num">{retrySeconds} s</span></>;
  else if (market.phase === 'waiting') cta = 'Du wartest auf einen Platz';
  else if (market.searching) cta = 'Platz wird gesucht';

  const rangeMin = blocked ? tier.minBuyIn : effMin;
  const rangeMax = blocked ? tier.maxBuyIn : effMax;
  const middle = tier.minBuyIn + (tier.maxBuyIn - tier.minBuyIn) / 2;
  // First paint (before the range effect ran) already stands on the middle of the range, never on 0.
  const shownValue = blocked ? middle : Math.min(rangeMax, Math.max(rangeMin, buyIn || middle));

  /** What this buy-in brings when it is doubled, and takes when it is lost. */
  const rpFor = (net: number) => Math.abs(calculateSessionRpDelta(net, tier.bigBlind, rates));

  /** The stake under the pointer or the keyboard is the one on the table. */
  const look = (e: SyntheticEvent) => {
    const id = (e.target as HTMLElement).closest<HTMLElement>('[data-tier]')?.dataset.tier;
    setHovered(isTierId(id) ? id : null);
  };

  // Why this stake cannot be played right now, or what is special about it.
  const chips = (amount: number) => <Qty value={fmtInt(amount)} unit="Chips" />;
  let hint: ReactNode = null;
  if (locked) hint = <Note tone="warn"><span data-qa="competitive-lock">Du bist zu oft früh gegangen, deshalb eine kurze Pause. Casual spielst du weiter.</span></Note>;
  else if (blocked === 'rp') hint = <Note tone="info" icon="lock"><span data-qa="tier-locked-note">Dir fehlen noch <Qty value={fmtInt(Math.max(0, tier.unlockRp - profile.rp))} unit="RP" />. So sieht der Tisch aus.</span></Note>;
  else if (refill.offer) {
    const { offer } = refill;
    hint = (
      <Note tone="info" icon="chips">
        <span data-qa="refill-note">
          {offer.kind === 'paid' && <>Auffüllen auf {chips(offer.chips)} kostet <Qty value={fmtInt(offer.price)} unit="RP" />.</>}
          {offer.kind === 'free' && (offer.waitMs ? <>Kostenlos auffüllen in <span className="num">{fmtLongClock(offer.waitMs)}</span></> : <>Einmal am Tag füllst du kostenlos auf {chips(DAILY_RELOAD_AMOUNT)} auf.</>)}
          {offer.kind === 'short' && <>Auffüllen geht hier ab <Qty value={fmtInt(offer.needRp)} unit="RP" />. Spiel solange eine Stufe tiefer.</>}
        </span>
      </Note>
    );
  } else if (blocked === 'bankroll') hint = <Note tone="info" icon="chips"><span data-qa="tier-locked-note">Hier brauchst du mindestens {chips(effMin)}.</span></Note>;
  else if (effMin > tier.minBuyIn) hint = <Note tone="info">Du bist hier vorhin mit Gewinn gegangen. Zurück geht es ab {chips(effMin)}.</Note>;
  else if (rates.rpMultiplier < tier.rpMultiplier) hint = <Note tone="info"><span data-qa="below-league">Unter deiner Liga zählen Gewinne halb.</span></Note>;

  const searchable = !leftTable && !blocked && !locked;

  return (
    <section className="lc-dock lc-dock--competitive" data-qa="competitive-lobby" aria-label="Competitive">
      <div className="lc-set-list">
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
                    <Emblem src={t.iconPath} size={20} />
                    {t.name}
                  </>
                ),
                note: (
                  <>
                    <span className="num">{`${fmtInt(t.smallBlind)}/${fmtInt(t.bigBlind)}`}</span>
                    <span className="lc-tier-need">
                      {reason ? (
                        <>
                          <Icon name="lock" size={16} />
                          <span>Ab {reason === 'rp' ? <Qty value={fmtInt(t.unlockRp)} unit="RP" /> : chips(minFor(t))}</span>
                        </>
                      ) : (
                        'Offen'
                      )}
                    </span>
                  </>
                ),
              };
            })}
          />
        </div>
        {hint}

        <div className="lc-buyin" data-qa="buyin">
          <p className="lc-buyin-line">
            <span className="ui-field-label">Dein Buy-In</span>
            <Qty className="lc-buyin-value" size="l" value={fmtInt(shownValue)} unit="Chips" qa="buyin-value" />
          </p>
          <BuyInScale min={rangeMin} max={rangeMax} step={tier.bigBlind} value={shownValue} onChange={setBuyIn} disabled={!!blocked || !!leftTable} />
        </div>

        <div className="lc-terms" data-qa="tier-terms">
          <p>
            So viel nimmst du mit an den Tisch. Verdoppelst du es, gewinnst du <Qty value={fmtInt(rpFor(shownValue))} unit="RP" />. Verlierst du es, kostet das <Qty value={fmtInt(rpFor(-shownValue))} unit="RP" />.
          </p>
          <p>
            Bleib mindestens <span className="num">{tier.requiredActiveHands}</span> Hände. Wer früher geht, verliert <Qty value={fmtInt(tier.leaveRpPenalty)} unit="RP" />.
          </p>
        </div>

        {searchable && market.phase !== 'waiting' && (market.offered || matchTrouble) && (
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
                {market.listing ? matchStatusLine(market.listing, preference) : '\u00a0'}
              </p>
            )}
          </div>
        )}
      </div>

      <div className="lc-step-foot">
        {leftTable ? (
          <div role="status" data-qa="left-table">
            {leftTable.kind === 'asking' ? <Loader inline>{LEFT_TABLE_TEXT.asking}</Loader> : <Note tone="info">{LEFT_TABLE_TEXT[leftTable.kind]}</Note>}
          </div>
        ) : (
          refusal && (
            <div role="status" data-qa="join-refusal">
              <Note>{refusal} Dein Buy-In ist zurück bei deinen Chips.</Note>
            </div>
          )
        )}
        {refill.line && (
          <div className="lc-match" data-qa="refill-line">
            <p className="ui-text" role="status">
              {refill.line}
            </p>
            {refill.cancel && (
              <Button kind="quiet" size="s" data-qa="refill-cancel" onClick={refill.cancel}>
                Abbrechen
              </Button>
            )}
          </div>
        )}
        {searchable && market.phase === 'waiting' && (
          <div className="lc-match">
            <div role="status" data-qa="match-status">
              <Note tone="info" icon="clock">
                Alle Plätze sind belegt. Der nächste gehört dir, <span className="lc-nowrap">Wartezeit {formatMatchWait(market.waitMs)}.</span>
              </Note>
            </div>
            <Button kind="quiet" size="s" data-qa="match-cancel" onClick={market.cancel}>
              Abbrechen
            </Button>
          </div>
        )}
        {searchable && matchTrouble && (
          <div role="status" data-qa="match-status">
            <Note tone={market.phase === 'failed' ? 'bad' : 'info'}>{matchTrouble}</Note>
          </div>
        )}

        <Button
          kind="main"
          size="l"
          wide
          display
          icon={locked ? 'lock' : undefined}
          data-qa="competitive-start"
          disabled={!comeBack && !refill.run && (!canStart || retrySeconds > 0)}
          loading={searchable && market.searching}
          onClick={comeBack ?? refill.run ?? start}
        >
          {cta}
        </Button>
      </div>
    </section>
  );
}
