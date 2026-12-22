import { describe, expect, it } from 'vitest';
import { gateParty } from '../worker/partyGate';

const SITE = 'https://poker.example';
const room = (name: string) => ({ className: 'Main', name });
const open = (path: string, headers: Record<string, string> = {}) =>
  new Request(`${SITE}${path}`, { headers: { Upgrade: 'websocket', ...headers } });
const status = (r: Request | Response) => (r instanceof Response ? r.status : 'passed');

describe('gateParty', () => {
  it('replaces the connection id a client chose and keeps the other parameters', () => {
    const ids = [1, 2].map(() => {
      const out = gateParty(open('/parties/main/CLUB-AB234?_pk=mine&pid=p1&token=t1', { Origin: SITE }), room('CLUB-AB234')) as Request;
      const params = new URL(out.url).searchParams;
      expect([params.get('pid'), params.get('token')]).toEqual(['p1', 't1']);
      return params.get('_pk');
    });
    expect(ids[0]).not.toBe('mine');
    expect(ids[0]).not.toBe(ids[1]);
  });

  it('lets nobody reach another Durable Object or invent room names', () => {
    expect(status(gateParty(open('/parties/match-directory/CLUB-AB234'), { className: 'MatchDirectory', name: 'CLUB-AB234' }))).toBe(404);
    for (const name of ['club-ab234', 'A', 'CLUB_AB234', 'X'.repeat(25)]) {
      expect(status(gateParty(open(`/parties/main/${name}`), room(name))), name).toBe(404);
    }
  });

  it('refuses sockets and setups from other sites', () => {
    expect(status(gateParty(open('/parties/main/CLUB-AB234', { Origin: 'https://evil.example' }), room('CLUB-AB234')))).toBe(403);
    const post = new Request(`${SITE}/parties/main/CLUB-AB234`, { method: 'POST', body: '{}', headers: { Origin: 'https://evil.example' } });
    expect(status(gateParty(post, room('CLUB-AB234')))).toBe(403);
  });

  it('strips internal headers', () => {
    const out = gateParty(open('/parties/main/CLUB-AB234', { 'x-partykit-props': '%%%', 'x-partykit-room': 'OTHER' }), room('CLUB-AB234')) as Request;
    expect([out.headers.get('x-partykit-props'), out.headers.get('x-partykit-room')]).toEqual([null, null]);
  });

  it('answers HTTP for casual tables only', () => {
    expect(status(gateParty(new Request(`${SITE}/parties/main/CLUB-AB234`), room('CLUB-AB234')))).toBe('passed');
    expect(status(gateParty(new Request(`${SITE}/parties/main/COMP-BASALT-MRABC234`), room('COMP-BASALT-MRABC234')))).toBe(404);
    expect(status(gateParty(open('/parties/main/COMP-BASALT-MRABC234'), room('COMP-BASALT-MRABC234')))).toBe('passed');
  });
});
