/**
 * The simulated field of the running season. Nobody's numbers are typed in: every player has a skill, an own rhythm and
 * a first day, and plays sessions from the season start until `now`. Each session is booked with the same RP rules
 * as a real one (`calculateSessionRpDelta`, tier multipliers, unlock limits, the floor at 0) and brings what challenges
 * bring in so many hands, so net BB, hands, RP and league always fit together, some players lose, and the table moves
 * over the evening.
 *
 * Deterministic: the same moment gives the same table on every device. No I/O, no clock (time comes in).
 * Replace `seasonFieldAt` by a server read once real ranked results are stored; the UI only knows `FieldPlayer`.
 */
import { AveragePlayer } from '../challenges/averagePlayer';
import { dayNumber, startOfDay } from '../utils/germanTime';
import { normalOf, seededRandom } from '../utils/seededRandom';
import { calculateSessionRpDelta } from './competitiveEngine';
import { seasonAt, type Season } from './season';
import { COMPETITIVE_TIERS, highestTierFor, rpRates, type CompetitiveTier, type RpRates, type TierId } from './tiers';

export interface FieldPlayer {
  id: string;
  name: string;
  rp: number;
  netBb: number;
  hands: number;
  /** Place in the field 24 hours ago, null for a player who was not on the table then. */
  placeYesterday: number | null;
}

const DAY_MS = 24 * 60 * 60 * 1000;
/** The day challenges came to the club: from here on they count for everybody, simulated or not. */
const CHALLENGES_FROM_MS = startOfDay(dayNumber(Date.UTC(2026, 11, 24)));

type Rates = Record<TierId, RpRates>;
const rates = (...[basalt, aizome, hinoki, shogun]: Array<[win: number, loss: number]>): Rates => {
  const of = ([rpMultiplier, lossMultiplier]: [number, number]) => ({ rpMultiplier, lossMultiplier });
  return { basalt: of(basalt), aizome: of(aizome), hinoki: of(hinoki), shogun: of(shogun) };
};

/** From this day the best moment of a session counts. */
const BEST_MOMENT_FROM_MS = startOfDay(dayNumber(Date.UTC(2026, 11, 25)));
/**
 * RP rates that are over, each until the given day; after the last one `rpRates` counts. Sessions stay booked the
 * way they were, like those of the real accounts, so nobody in the table jumps.
 */
const EARLIER_RATES: ReadonlyArray<{ untilMs: number; rates: Rates }> = [
  { untilMs: BEST_MOMENT_FROM_MS, rates: rates([1, 0.7], [1.5, 0.9], [2.2, 1], [3, 1]) },
  { untilMs: startOfDay(dayNumber(Date.UTC(2026, 11, 27))), rates: rates([1, 0.5], [1.5, 0.7], [2.2, 0.9], [3, 1]) },
];
const ratesAt = (tier: CompetitiveTier, rp: number, at: number) => EARLIER_RATES.find((r) => at < r.untilMs)?.rates[tier.id] ?? rpRates(tier, rp);

/** People one also meets at the tables, plus some who only show up here. At most 18 characters. */
export const SEASON_CAST: readonly string[] = [
  'Kenji', 'Hana', 'Ren', 'Yuki', 'Nico', 'Greta', 'Hannes', 'Merle', 'Oskar', 'Smilla', 'Tarek', 'Selin', 'Magnus', 'Ayla',
  'Juri', 'Frieda', 'Lasse', 'Ines', 'Arvid', 'Femke', 'Kalle', 'Enno', 'Yara', 'Aiko', 'Bruno', 'Chiara', 'Dorian', 'Edda',
  'Gesa', 'Jasper', 'Konrad', 'Liv', 'Mads', 'Piet', 'Svea', 'Tjark', 'Vito', 'Zeno', 'Esra', 'Haruto', 'Sakura', 'Mei',
  'abendrot', 'nachtfalter', 'kintsugi', 'tanuki', 'zedernholz', 'ginkgo', 'polarstern', 'wolkenbruch', 'bernstein',
  'stillwasser', 'nebelfuchs', 'kupferfalke', 'mondkranich', 'regenreiher', 'salzwiese', 'fjordblau', 'glutfuchs',
  'tauwind', 'aschekater', 'zimtotter', 'eisenmoos', 'nordwindtee', 'matchamond',
  'sam.k', 'lars_n', 'toni.s', 'nora_m', 'jens.hh', 'eva_koeln', 'ben.n', 'yannick.b', 'basti_ruhr', 'katha.ffm', 'domi_92',
  'svenja_kiel', 'mehmet.b', 'rike_dd', 'olli.wien', 'andi_muc', 'vero.zh', 'nils_95', 'leon.hb', 'clara_ol', 'finn.88',
  'hannah_s', 'malte.sh', 'mia_93', 'mats.kiel', 'keks_89',
  'turncall', 'checkback', 'gutshot', 'overpair', 'acehigh', 'potodds', 'setmine', 'riverrat', 'tiltfrei', 'deepstack',
  'nutflush', 'bluffbaron', 'blindhai', 'potcommitted', 'runitwice', 'floppedset', 'minraise', 'coolerkid', 'hijackhans',
  'marek_77', 'Joris', 'tobi.ka', 'luzie_b', 'fold2win', 'Noemi', 'kaltstart', 'sepp_ibk', 'graupel', 'Emre', 'dreibett',
  'jonte.sn', 'Alina', 'paul_h', 'sandbank', 'q7suited', 'Matteo', 'rheinkiesel', 'steff_81', 'Ronja', 'lowball_lu',
  'tim.bre', 'Kasimir', 'halbmond', 'anni_le', 'barrel3', 'Dilara', 'moritz.w', 'kranichfeder', 'jo_erfurt', 'Sinan',
  'schachmattes', 'nele.ac', 'c4_offsuit', 'Pauline', 'markus74', 'treibholz', 'vali_gr', 'Nuno', 'squeezeplay', 'herr_lehmann',
  'lisbeth', 'dave.lux', 'ofenwarm', 'Tamara', 'kev_do', 'backdoor_b', 'Anouk', 'rainer.z', 'spaetschicht', 'milo_x',
  'Birte', 'strassenende', 'jana.pb', 'openlimp', 'Viktor', 'hafenlicht', 'robin_ks', 'Zoe', 'tilt_o_mat', 'kathi.r',
  'Ole', 'sieben_zwei', 'marlon.g', 'dachboden',
];

/* ---------- one player's season ---------- */

/** Spread of the win rate over the cast, big blinds per 100 hands. */
const SKILL_SPREAD = 10;
/** The higher the RP, the stronger the table: this many BB per 100 at 0 RP, plus one more for every `RP_PER_STEP`. */
const FIELD_BASE = 1;
const RP_PER_STEP = 220;
/** Swing of a hand in 6-max no-limit, big blinds (about 95 BB per 100 hands). */
const SWING_BB = 9.5;
/** Nobody loses more than the buy-in, and hardly anyone stays with more than two and a half stacks. */
const BUY_IN_BB = 100;
const CASH_OUT_BB = 150;
const MAX_SESSIONS_A_DAY = 9;

interface Standing {
  rp: number;
  netBb: number;
  hands: number;
}

/** The highest stake the RP open; now and then people sit down one lower. */
function tierFor(rp: number, stepDown: boolean): CompetitiveTier {
  const highest = highestTierFor(rp);
  return stepDown ? COMPETITIVE_TIERS[COMPETITIVE_TIERS.indexOf(highest) - 1] ?? highest : highest;
}

/** The highest result on the way to `endBb`: maximum of a random walk with a known end, `u` in [0, 1) decides which. */
function bestMoment(endBb: number, hands: number, u: number): number {
  return (endBb + Math.sqrt(endBb ** 2 - 2 * SWING_BB ** 2 * hands * Math.log(1 - u))) / 2;
}

/** Midnights in Germany from the first day of the season until `end`; the evening of a session is the players' evening. */
function dawnsOf(season: Season, end: number): number[] {
  const first = dayNumber(season.startMs);
  return Array.from({ length: Math.max(0, dayNumber(end) - first) + 1 }, (_, day) => startOfDay(first + day));
}

interface Played {
  endsAt: number;
  hands: number;
  after: Standing;
}

/** Plays the season of one player, session after session, to the end of the last given day. */
function* sessionsOf(season: Season, dawns: readonly number[], name: string): Generator<Played> {
  const r = seededRandom(`${season.id.toLowerCase()}:${name}`);
  const moments = seededRandom(`${season.id.toLowerCase()}:${name}:best`);
  const skill = Math.max(-2, Math.min(2, normalOf(r))) * SKILL_SPREAD;
  // Most play about once a day, a few play all evening. Whoever keeps losing sits down less often.
  const perDay = Math.min(6, 1.1 * Math.exp(normalOf(r) * 0.9)) * (skill < -2 ? 0.45 : 1);
  const firstDay = r() < 0.4 ? Math.floor(r() * 3) : Math.floor(-Math.log(1 - r()) * 30);
  const lastDay = r() < 0.12 ? firstDay + 3 + Math.floor(r() * 30) : Infinity;

  const firstWeekday = (dayNumber(dawns[0]) + 4) % 7; // 1 January 1970 was a Thursday
  const at: Standing = { rp: 0, netBb: 0, hands: 0 };
  const challenges = new AveragePlayer();

  for (let day = firstDay; day <= lastDay && day < dawns.length; day++) {
    const dawn = dawns[day];
    const weekday = (firstWeekday + day) % 7;
    const mean = perDay * (weekday === 0 || weekday === 6 ? 1.4 : 0.9);
    const today: Array<{ endsAt: number; extra: number; luck: number; stepDown: boolean }> = [];
    // Poisson count. The whole day is drawn before any of it is read, so a later moment never changes an earlier one.
    for (let p = r(), stop = Math.exp(-mean); p > stop && today.length < MAX_SESSIONS_A_DAY; p *= r()) {
      const hour = r() < 0.7 ? 20.5 + normalOf(r) * 2 : 9 + r() * 14;
      today.push({ endsAt: dawn + Math.min(24.9, Math.max(7, hour)) * 60 * 60 * 1000, extra: -Math.log(1 - r()) * 15, luck: normalOf(r), stepDown: r() < 0.12 });
    }
    today.sort((a, b) => a.endsAt - b.endsAt);
    for (const s of today) {
      const tier = tierFor(at.rp, s.stepDown);
      const hands = Math.min(140, Math.round(tier.requiredActiveHands + s.extra));
      const winRate = skill - FIELD_BASE - at.rp / RP_PER_STEP;
      const bb = Math.min(CASH_OUT_BB, Math.max(-BUY_IN_BB, (winRate * hands) / 100 + s.luck * SWING_BB * Math.sqrt(hands)));
      const chips = Math.round((bb * tier.bigBlind) / tier.smallBlind) * tier.smallBlind;
      const best = bestMoment(bb, hands, moments()) * tier.bigBlind;
      const rp = calculateSessionRpDelta(chips, tier.bigBlind, ratesAt(tier, at.rp, s.endsAt), s.endsAt >= BEST_MOMENT_FROM_MS ? best : 0);
      at.rp = Math.max(0, at.rp + rp);
      if (s.endsAt >= CHALLENGES_FROM_MS) at.rp += challenges.play(hands, day);
      at.netBb = Math.round((at.netBb + chips / tier.bigBlind) * 10) / 10;
      at.hands += hands;
      yield { endsAt: s.endsAt, hands, after: { ...at } };
    }
  }
}

/** The standing of one player at each of the given moments (ascending). Null: nothing played yet. */
function playSeason(season: Season, dawns: readonly number[], name: string, moments: readonly number[]): Array<Standing | null> {
  const read: Array<Standing | null> = [];
  let at: Standing | null = null;
  for (const { endsAt, after } of sessionsOf(season, dawns, name)) {
    while (read.length < moments.length && moments[read.length] < endsAt) read.push(at);
    at = after;
  }
  while (read.length < moments.length) read.push(at);
  return read;
}

/** Every ranked session of somebody of the cast from season 1 to the end of the day of `now`, oldest first. */
export function rankedSessions(name: string, now: number): Array<Pick<Played, 'endsAt' | 'hands'>> {
  const all: Array<Pick<Played, 'endsAt' | 'hands'>> = [];
  for (let season = seasonAt(0); ; season = seasonAt(season.endMs)) {
    const last = now < season.endMs;
    for (const { endsAt, hands } of sessionsOf(season, dawnsOf(season, last ? now : season.endMs - 1), name)) all.push({ endsAt, hands });
    if (last) return all;
  }
}

/* ---------- the table ---------- */

/** The table is played on in steps of this length. */
export const FIELD_STEP_MS = 5 * 60 * 1000;

let last: { step: number; field: readonly FieldPlayer[] } | null = null;

/** Everyone who has played at least one ranked session by `now`, in no particular order. */
export function seasonFieldAt(now: number): readonly FieldPlayer[] {
  const step = Math.floor(now / FIELD_STEP_MS);
  if (last?.step === step) return last.field;
  const t = step * FIELD_STEP_MS;
  const season = seasonAt(t);
  const dawns = dawnsOf(season, t);
  const seasons = SEASON_CAST.map((name) => {
    const [before, today] = playSeason(season, dawns, name, [t - DAY_MS, t]);
    return { name, before: before ?? null, today: today ?? null };
  });
  const yesterday = seasons.flatMap((s) => (s.before ? [s.before.rp] : []));
  const field = seasons.flatMap(({ name, before, today }) =>
    today
      ? [{
          id: `${season.id.toLowerCase()}-${name}`,
          name,
          ...today,
          placeYesterday: before ? 1 + yesterday.filter((rp) => rp > before.rp).length : null,
        }]
      : [],
  );
  last = { step, field };
  return field;
}
