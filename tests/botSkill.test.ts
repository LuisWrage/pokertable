import { expect, it } from 'vitest';
import { randomFrom } from '../shared/utils/seededRandom';
import { legalizeBotAction, type BotDecisionContext } from '../shared/engine/botBrain';
import { practiceMove, skillFor } from '../party/botSkill';

const weak: BotDecisionContext = {
  style:'tag', street:'preflop', position:'early', playersInHand:6, holeCards:['7D','2C'], board:[],
  stack:1000, pot:15, bigBlind:10, currentHighBet:10, currentBet:0,
  minRaiseTo:20, canRaise:true, raisesThisStreet:0, wasPreflopAggressor:false,
};

it('uses table bands until trusted Elo exists, including exact threshold values', () => {
  expect(skillFor(undefined, () => .74)).toEqual({band:'low',loose:true});
  expect(skillFor('basalt', () => .75).loose).toBe(false);
  expect(skillFor('shogun', () => .1).band).toBe('high');
  expect([1299,1300,1649,1650].map(elo=>skillFor('basalt',()=>0,elo).band)).toEqual(['low','middle','middle','high']);
});
it('low tiers play weaker starts and chase misses more often, never bypass legal raises', () => {
  const rates = [1200,1500,1700].map(elo => {
    const rng = randomFrom(72);
    let loose=0, entered=0, air=0;
    for(let i=0;i<2000;i++) {
      const p=skillFor(undefined,rng,elo);
      if(p.loose) loose++;
      if(practiceMove(weak,p,rng).action!=='fold') entered++;
      const river: BotDecisionContext = {...weak, street:'river', board:['AS','KH','4C','8H','TC'], pot:100,
        currentHighBet:40, minRaiseTo:80, canRaise:false, raisesThisStreet:1};
      const action=practiceMove(river,p,rng);
      if(action.action==='call') air++;
      if(i<20) expect(legalizeBotAction(action,river)).toEqual(action);
    }
    return {loose,entered,air};
  });
  console.log('2000 seats per band', rates);
  expect(rates[0]!.loose).toBeGreaterThan(1400);
  expect(rates[0]!.loose).toBeLessThan(1600);
  for (const k of ['entered','air'] as const) {
    expect(rates[0]![k]).toBeGreaterThan(rates[1]![k]);
    expect(rates[1]![k]).toBeGreaterThan(rates[2]![k]);
  }
});
