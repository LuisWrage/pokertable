/** Draft v1. Server only. No schedulers, writes, or game effects on import. */
export const archetypes = ['nit', 'tag', 'lag', 'casual'] as const;
type Style = typeof archetypes[number];
type Odds = Record<Style, number>;
type Event = 'joined' | 'smallPot' | 'mediumPot' | 'bigPot' | 'badBeat' | 'bluffShown' | 'hit' | 'welcome' | 'emoteReply';
const odds = (nit: number, tag: number, lag: number, casual: number): Odds => ({ nit, tag, lag, casual });

export const balancing = {
  version: 1,
  pools: { ranked: 'humans_only', mixed: 'practice', simulation: 'isolated', disclosure: 'mode' },
  profiles: {
    nameLockDays: 90,
    names: [
      { weight: 30, examples: ['Lukas', 'Mina', 'Tobi_M', 'Jana', 'Sora'] },
      { weight: 35, examples: ['kuroi', 'minttea', 'nordlicht', 'driftwood', 'sencha'] },
      { weight: 20, examples: ['daniel.r', 'lena_hh', 'julian_98', 'fuchs94'] },
      { weight: 15, examples: ['rivercheck', 'smallblind', 'kicker_k'] },
    ],
    temperament: { nit: 'calm', tag: 'neutral', lag: 'aggressive', casual: 'neutral' },
    stylePct: odds(20, 35, 25, 20),
    casual: { lifetimeHours: [24, 72], hands: [80, 200] },
    simulation: { lifetimeHours: [168, 336], hands: [400, 1000], dailyCollectionPct: 5 },
    inventoryPct: { base: 48, emotes: 15, skinOrFrame: 12, regular: 15, pass: 10 },
    extras: { emotes: [1, 3], skinOrFrame: 1, regular: { skin: 1, emotes: [2, 4], badge: 1 }, passBadges: [1, 2] },
    weightedPass: { lowerPct: 8, upperPct: 16, upperPopulationPct: 20 },
    // Proposals. Pick only from legal actions and use information available to that seat.
    thinkMs: [900, 5200], sizingPotPct: [33, 50, 67, 75, 100], breakSeconds: [60, 900],
    endSessionPct: { switch: 30, pause: 45, logout: 25 },
  },
  // Server-side practice tuning. Probabilities are conditional on a specific decision, not VPIP targets.
  botSkill: {
    elo: { middle: 1300, high: 1650 },
    // The test bankroll has RP, not verified Elo. Use the fixed table tier until a rated source exists.
    tableBand: { basalt: 'low', aizome: 'middle', hinoki: 'middle', shogun: 'high' },
    low:    { loose: .75, enterWeak: .64, callWithAirChance: .38, chaseDraw: .56, bluffFrequency: .19, chaosNoise: .34, foldEquityRespect: .28 },
    middle: { loose: .36, enterWeak: .33, callWithAirChance: .14, chaseDraw: .22, bluffFrequency: .11, chaosNoise: .13, foldEquityRespect: .68 },
    high:   { loose: .07, enterWeak: .09, callWithAirChance: .03, chaseDraw: .05, bluffFrequency: .05, chaosNoise: .03, foldEquityRespect: .94 },
  },
  reactions: {
    pct: {
      // luis 2026-12-18: bots emote more often, answer emotes and greet newcomers.
      joined: odds(15, 30, 40, 50), smallPot: odds(3, 8, 15, 12), mediumPot: odds(2, 8, 15, 10),
      bigPot: odds(20, 40, 60, 45), badBeat: odds(10, 30, 60, 50),
      bluffShown: odds(5, 25, 60, 35), hit: odds(15, 30, 70, 55),
      welcome: odds(15, 30, 40, 45), emoteReply: odds(15, 30, 45, 40),
    } satisfies Record<Event, Odds>,
    smallBelowBB: 15, bigFromBB: 25, losingEquityAbovePct: 70,
    joinedConditionalPct: { hello: 70, neutral: 30 }, badBeatThrowConditionalPct: odds(0, 0, 30, 30),
    delayMs: { min: 900, max: 2800, mean: 1850, sigma: 400 },
    joinDelayMs: { min: 1500, max: 4500, mean: 3000, sigma: 600 },
    minSeconds: 20, minHands: 1, perHand: 3, tableGapSeconds: 3, throwWindowHands: 10,
    /** Replies per emote: a person's emote may get up to two, a bot's one; a reply never gets a reply. */
    maxRepliesHuman: 2, maxRepliesBot: 1,
    /** Fold-win: share of hands a bot shows when it bluffed or held a monster. Never at showdown, never always. */
    showBluffPct: 30, showStrongPct: 25,
    allowChains: false, joinBeforeDeal: 'next_hand', bluff: 'shown_high_card_after_river_bet_and_folds',
  },
  publicTable: {
    seats: 6, target: 5, refillAtMost: 3, fillCount: [1, 2], fillSeconds: [8, 20], eloRadius: 150,
    openAtPct: 85, releaseOneAfterHand: true, defaultJoin: 'existing',
    fresh: { secondAtSeconds: [4, 8], thirdAtSeconds: [9, 15], countdownSeconds: 3,
      furtherGapSeconds: [15, 35], firstHands: [2, 3] },
    aiHands: [18, 65], leaveAtBB: 250, leaveOnBust: true,
  },
  /** Public tables created by a player (party/publicCrowd.ts). Shares in percent, gaps are averages. */
  publicCrowd: {
    demandPct: {
      peak: { busy: 65, normal: 27, quiet: 8 },
      day: { busy: 50, normal: 35, quiet: 15 },
      night: { busy: 25, normal: 40, quiet: 35 },
    },
    busyFullPct: 75, redrawHands: [40, 90],
    gapSeconds: { busy: 14, normal: 24, quiet: 50 }, minGapSeconds: 4, firstGuestMaxSeconds: 25,
    fullerSlowdown: 0.8, settledAfterHands: 12, refillSlowdown: 1.6,
    pairPct: 28, pairDelayMs: [700, 2400],
    stayPct: { short: 7, normal: 63, long: 30 },
    stayHands: { short: [12, 24], normal: [30, 85], long: [85, 180] },
    rebuyPct: [65, 40], bigWinStacks: 3, bigWinLeavePct: 4,
  },
  stacks: { startBB: 100, refillBelowBB: 20, betweenHands: true, freeBusts: 3,
    rollingMinutes: 60, delaySeconds: 30, returnWindowMinutes: 30, rakePct: 0 },
  simulation: { handsPerHour: [15, 40], timeZone: 'Europe/Berlin', peakHours: [19, 23], quietHours: [3, 7] },
  rating: { formula: 'draft-tanh-v1', start: 1200, blockHands: 10, provisionalHands: 30,
    highAt: 1800, k: { provisional: 32, standard: 16, high: 12 }, scale: 400, bbPerHandScale: 5,
    decay: { graceDays: 7, daily: 15, floor: 1400 } },
  season: { anchorUtc: '2027-01-01T00:00:00Z', days: 30, keepFraction: 0.5,
    topPct: [1, 10, 25], minimumHands: 100, ties: 'shared_rank', boundary: 'hand_start' },
} as const;

export function inventoryWeights(band: 'base' | 'lower' | 'upper') {
  const { inventoryPct: q, weightedPass: w } = balancing.profiles;
  if (band === 'base') return q;
  const pass = band === 'upper' ? w.upperPct : w.lowerPct;
  const factor = (100 - pass) / (100 - q.pass);
  return { base: q.base * factor, emotes: q.emotes * factor,
    skinOrFrame: q.skinOrFrame * factor, regular: q.regular * factor, pass };
}

export function validateBalancing(config = balancing) {
  const { profiles: p, reactions: r, publicTable: t, stacks: s } = config;
  const groups = [Object.values(p.stylePct), p.names.map(n => n.weight), Object.values(p.inventoryPct),
    Object.values(r.joinedConditionalPct), Object.values(p.endSessionPct)];
  const probabilities = [...groups.flat(), ...Object.values(r.pct).flatMap(v => Object.values(v)),
    ...Object.values(r.badBeatThrowConditionalPct), ...Object.values(p.weightedPass),
    p.simulation.dailyCollectionPct, t.openAtPct, r.losingEquityAbovePct, r.showBluffPct, r.showStrongPct];
  if (probabilities.some(x => !Number.isFinite(x) || x < 0 || x > 100)
    || groups.some(g => g.reduce((a: number, b) => a + b, 0) !== 100)) throw Error('Invalid percentages');
  for (const d of [r.delayMs, r.joinDelayMs]) {
    if (!(d.min > 0 && d.min <= d.mean && d.mean <= d.max && d.sigma > 0)) throw Error('Invalid delay');
  }
  if (t.refillAtMost >= t.target || t.target >= t.seats || s.refillBelowBB >= s.startBB
    || r.smallBelowBB >= r.bigFromBB || t.target * 100 >= t.openAtPct * t.seats) throw Error('Invalid thresholds');
}
