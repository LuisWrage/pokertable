import { expect, it } from 'vitest';
import { bigDecision } from '../shared/replay/decision';
import { replayFrames, type HandReplay } from '../shared/replay/handReplay';

const act = (seat: number, street: 'preflop' | 'flop', action: HandReplay['actions'][number]['action'], chips = 0) => ({ seat, street, action, chips });
const hand = (actions: HandReplay['actions'], cards: HandReplay['seats'][number]['cards'] = ['AS', 'AD']): HandReplay => ({
  v: 1, at: 0, maxSeats: 6, sb: 5, bb: 10, dealer: 0, sbSeat: 0, bbSeat: 1, board: ['2S', '7D', '9C'],
  seats: [{ seat: 0, name: 'Luis', stack: 1000, cards }, { seat: 1, name: 'Mina', stack: 400 }], actions, wins: [{ seat: 0, chips: 20 }],
});
const ask = (r: HandReplay) => bigDecision(r, replayFrames(r));
const START = [act(0, 'preflop', 'raise', 25), act(1, 'preflop', 'call', 20)];

it('asks about the decision with the most chips and offers what was possible', () => {
  expect(ask(hand([...START, act(1, 'flop', 'bet', 60), act(0, 'flop', 'raise', 200), act(1, 'flop', 'fold')])))
    .toEqual({ frame: 3, options: ['fold', 'call', 'raise'], toCall: 60, did: 'raise', to: 200 });
  expect(ask(hand([...START, act(1, 'flop', 'check'), act(0, 'flop', 'bet', 45), act(1, 'flop', 'fold')])))
    .toEqual({ frame: 3, options: ['check', 'bet'], toCall: 0, did: 'bet', to: 45 });
  expect(ask(hand([...START, act(1, 'flop', 'allin', 370), act(0, 'flop', 'fold')]))).toMatchObject({ toCall: 370, did: 'fold' });
});

it('asks nothing when it was about little, or when the cards are not shown', () => {
  expect(ask(hand([...START, act(1, 'flop', 'check'), act(0, 'flop', 'bet', 20), act(1, 'flop', 'fold')]))).toBeNull();
  expect(ask(hand([...START, act(1, 'flop', 'allin', 370), act(0, 'flop', 'call', 370)], undefined))).not.toBeNull();
  const { cards: _hidden, ...sharer } = hand([]).seats[0];
  expect(ask({ ...hand([...START, act(1, 'flop', 'allin', 370), act(0, 'flop', 'call', 370)]), seats: [sharer, hand([]).seats[1]] })).toBeNull();
});
