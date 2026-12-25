import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import type { HandReplay } from '../shared/replay/handReplay';
import { D1HandShelf } from '../worker/handShelf';
import { handPage, roomPage, withPreview, type SiteFiles } from '../worker/linkPreview';
import { sqliteD1 } from './support/sqlite';

const html = readFileSync('index.html', 'utf8');
const assets: SiteFiles = {
  fetch: async (asked: Request | URL) => {
    const { pathname } = new URL(asked instanceof Request ? asked.url : asked);
    return pathname.startsWith('/assets/') ? new Response(readFileSync(`public${pathname}`)) : new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'X-Frame-Options': 'DENY' } });
  },
};
const metas = (page: string) => Object.fromEntries([...page.matchAll(/<meta (?:property|name)="((?:og|twitter):[^"]+)" content="([^"]*)"/g)].map((m) => [m[1], m[2]]));

it('a preview replaces the lines of the page and nothing in a name becomes markup', () => {
  const page = withPreview(html, { title: '"><script>$&', description: 'zwei', image: '/x.png' }, 'https://unit.invalid');
  expect(metas(page)).toEqual({ 'og:title': '&#34;&#62;&#60;script&#62;$&#38;', 'og:description': 'zwei', 'og:image': 'https://unit.invalid/x.png', 'twitter:card': 'summary_large_image', 'twitter:image': 'https://unit.invalid/x.png' });
  expect(page.length).toBeGreaterThan(html.length - 200);
});

it('the page of a hand tells the chat what happened, a hand that is gone is the plain page', async () => {
  const db = sqliteD1();
  const replay: HandReplay = {
    v: 1, at: 1, maxSeats: 6, sb: 5, bb: 10, dealer: 0, sbSeat: 0, bbSeat: 1, board: [],
    seats: [{ seat: 0, name: 'Pia', stack: 100 }, { seat: 1, name: 'Ben', stack: 100 }],
    actions: [{ seat: 0, street: 'preflop', action: 'raise', chips: 25 }, { seat: 1, street: 'preflop', action: 'fold', chips: 0 }], wins: [{ seat: 0, chips: 40 }],
  };
  const { id } = await new D1HandShelf(db).put(replay, new Map(), Date.now());
  const open = (path: string) => { const url = new URL(`https://unit.invalid/hand/${path}`); return handPage(new Request(url), url, assets, db); };
  const page = await open(id);
  expect(page.headers.get('X-Frame-Options')).toBe('DENY');
  expect(metas(await page.text())).toMatchObject({
    'og:title': 'Pia gewinnt ohne Showdown', 'og:description': '2 Spieler, Blinds 5 / 10, +10 Chips. Schau dir die Hand am Tisch an.', 'og:image': `https://unit.invalid/hand/${id}/bild.png`,
  });
  const picture = await open(`${id}/bild.png`);
  expect([picture.status, picture.headers.get('Content-Type')]).toEqual([200, 'image/png']);
  expect(await (await open('A'.repeat(20))).text()).toBe(html);
  expect((await open(`${'A'.repeat(20)}/bild.png`)).status).toBe(404);
});

it('an invitation says who asks, what is played and how many seats are free', async () => {
  const info = { roomCode: 'CLUB-ABC23', configured: true, hasPassword: false, mode: 'casual' as const, maxSeats: 6, seatsTaken: 2, smallBlind: 5, bigBlind: 10, startingStack: 1000, turnTimerSec: 25, handInProgress: false, tournament: null, host: 'Luis' };
  const asked: string[] = [];
  const open = async (path: string, more: Partial<typeof info> = {}) => {
    const url = new URL(`https://unit.invalid/room/${path}`);
    return metas(await (await roomPage(new Request(url), url, assets, async (code) => (asked.push(code), { ...info, ...more }))).text());
  };
  expect(await open('club-abc23')).toMatchObject({
    'og:title': 'Luis lädt dich an den Pokertisch ein', 'og:description': 'Blinds 5 / 10, 4 von 6 Plätzen frei. Link öffnen, Platz nehmen, spielen.', 'og:image': 'https://unit.invalid/og-share.jpg',
  });
  expect((await open('CLUB-ABC23-KEYKEY', { seatsTaken: 6 }))['og:description']).toContain('gerade voll besetzt');
  expect((await open('CLUB-ABC23', { configured: false }))['og:title']).toBe('Poker Club');
  asked.length = 0;
  await open('CASUAL-ABCDEFGH');
  expect(asked).toEqual([]);
});
