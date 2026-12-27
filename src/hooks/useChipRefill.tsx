import { useState, type ReactNode } from 'react';
import { refillOffer, type RefillOffer } from '../../shared/competitive/refill';
import type { ChallengeProgress } from '../../shared/challenges/seasonProgress';
import { getRankForRp, type CompetitiveTier, type TierId } from '../../shared/competitive/tiers';
import { fmtInt } from '../../shared/utils/format';
import { soundEngine } from '../audio/soundEngine';
import { adoptStanding, claimDailyReload, dropRefill, openRefill, type CompetitiveProfile } from '../competitive/profileStore';
import Qty from '../components/lobby/Qty';
import { askServer, type ServerAnswer } from '../utils/ownServer';
import { updateProfile } from './useCompetitiveProfile';

type Trouble = 'silent' | 'changed';

const TROUBLE: Record<Trouble, string> = {
  silent: 'Keine Antwort vom Server. Versuch es noch einmal, abgezogen wird nur einmal.',
  changed: 'Dein Stand hat sich geändert. Es wurde nichts abgezogen.',
};

/** Asks for the chips. The profile takes over whatever the account says; null = done. */
export async function payForChips(tierId: TierId, price: number, ask: typeof askServer = askServer): Promise<Trouble | null> {
  const { id } = updateProfile((p) => openRefill(p, tierId)).openRefills.find((o) => o.tierId === tierId)!;
  const adopt = (answer: ServerAnswer) => {
    if (answer.kind === 'ok') updateProfile((p) => adoptStanding(p, answer.body as ChallengeProgress, Date.now()));
  };
  const answer = await ask('/api/chips/refill', { method: 'POST', body: { id, tier: tierId, price } });
  adopt(answer);
  if (answer.kind === 'ok') return null;
  if (answer.kind !== 'refused') return 'silent';
  updateProfile((p) => dropRefill(p, id));
  adopt(await ask('/api/challenges'));
  return 'changed';
}

export interface ChipRefill {
  /** What is possible at this tier, null while nothing is needed. */
  offer: RefillOffer | null;
  /** Text of the main button, null when it has nothing to do with it. */
  action: ReactNode;
  run: (() => void) | null;
  /** The question before RP are taken, or what went wrong. */
  line: ReactNode;
  /** How `line` is meant: it went wrong, the league falls, or neither. */
  tone: 'bad' | 'warn' | 'info';
  cancel: (() => void) | null;
}

/** New chips for the chosen tier: the first press asks, the second one pays. */
export function useChipRefill(tier: CompetitiveTier, profile: CompetitiveProfile, needed: boolean, now: number): ChipRefill {
  const [asked, setAsked] = useState<{ tierId: TierId; price: number } | null>(null);
  const [paying, setPaying] = useState(false);
  const [trouble, setTrouble] = useState<{ tierId: TierId; what: Trouble } | null>(null);

  const offer = needed ? refillOffer(tier, profile, now) : null;
  const said = trouble?.tierId === tier.id ? TROUBLE[trouble.what] : null;
  if (offer?.kind === 'free') {
    const claim = () => {
      soundEngine.unlock();
      updateProfile((p) => claimDailyReload(p, Date.now()));
    };
    const line = offer.waitMs ? (
      <>
        Sofort geht es mit <Qty value={fmtInt(offer.price)} unit="RP" />. Challenges an Casual-Tischen bringen welche.
      </>
    ) : null;
    return { offer, action: offer.waitMs ? null : 'Kostenlos auffüllen', run: offer.waitMs ? null : claim, line: said ?? line, tone: said ? 'bad' : 'info', cancel: null };
  }
  if (offer?.kind !== 'paid') return { offer, action: null, run: null, line: offer ? said : null, tone: 'bad', cancel: null };

  const { price } = offer;
  const left = profile.rp - price;
  const league = getRankForRp(left);
  const falls = league.id !== getRankForRp(profile.rp).id;
  // The question belongs to one tier and one price: when either changes it has to be asked anew.
  const asking = asked?.tierId === tier.id && asked.price === price;
  if (!asking) {
    const question = () => {
      soundEngine.unlock();
      setTrouble(null);
      setAsked({ tierId: tier.id, price });
    };
    const warning = falls ? `Damit bist du wieder in ${league.name}.` : null;
    return { offer, action: 'Chips auffüllen', run: question, line: said ?? warning, tone: said ? 'bad' : 'warn', cancel: null };
  }

  const pay = () => {
    if (paying) return;
    setPaying(true);
    setTrouble(null);
    void payForChips(tier.id, price).then((what) => {
      setPaying(false);
      if (what !== 'silent') setAsked(null);
      setTrouble(what && { tierId: tier.id, what });
    });
  };
  const question = (
    <>
      Danach hast du <Qty value={fmtInt(left)} unit="RP" />
      {falls ? ` und bist wieder in ${league.name}.` : '. Das nächste Mal heute kostet mehr.'}
    </>
  );
  return {
    offer,
    action: <span><Qty value={fmtInt(price)} unit="RP" /> einsetzen</span>,
    run: pay,
    line: said ?? question,
    tone: said ? 'bad' : falls ? 'warn' : 'info',
    cancel: paying ? null : () => { setAsked(null); setTrouble(null); },
  };
}
