import { expect, it, vi } from 'vitest';
import PokerRoom from '../party/pokerRoom';

function room() {
  const lines = new Map<string, { id: string; sent: string[]; closed: number | null; send: (data: string) => void; close: (code?: number) => void }>();
  const line = (id: string) => {
    const sent: string[] = [];
    const conn = { id, sent, closed: null as number | null, send: (data: string) => void sent.push(data), close: (code = 1000) => void (conn.closed = code) };
    lines.set(id, conn);
    return conn;
  };
  return { line, room: new PokerRoom({ id: 'CLUB-AB234', getConnection: (id) => lines.get(id) }) };
}
const open = (query = '') => ({ request: new Request(`https://unit.invalid/parties/main/CLUB-AB234${query}`) });

it('answers a ping of anybody with a pong, and nobody else hears of it', async () => {
  vi.useFakeTimers();
  const { line, room: r } = room();
  const [host, waiting] = [line('host'), line('waiting')];
  await r.onConnect(host, open('?sb=5&bb=10&stack=1000&pw=geheim&creator=1'));
  await r.onConnect(waiting, open());
  await r.table.idle();
  expect(waiting.sent.at(-1)).toContain('PASSWORD_REQUIRED');
  const timers = vi.getTimerCount();
  for (const who of [host, waiting]) {
    who.sent.length = 0;
    await r.onMessage('ping', who);
  }
  await r.table.idle();
  expect([host.sent, waiting.sent]).toEqual([['pong'], ['pong']]);
  expect(vi.getTimerCount()).toBe(timers);
  r.table.dispose();
  vi.useRealTimers();
});

it('counts for the flood control like every other frame', async () => {
  vi.useFakeTimers();
  const { line, room: r } = room();
  const loud = line('loud');
  await r.onConnect(loud, open('?sb=5&bb=10&stack=1000'));
  loud.sent.length = 0;
  for (let i = 0; i < 300; i++) await r.onMessage('ping', loud);
  expect(loud.sent.filter((s) => s === 'pong')).toHaveLength(40);
  expect(loud.closed).toBe(1008);
  r.table.dispose();
  vi.useRealTimers();
});
