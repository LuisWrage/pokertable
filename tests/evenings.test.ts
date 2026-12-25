import { beforeEach, describe, expect, it } from 'vitest';
import { DOORS_MS, PLAN_AHEAD_MS, type PlannedEvening } from '../shared/evening/types';
import type { PushMessage } from '../shared/push/types';
import { calendarFile, EveningBook, forgetEvenings, handleEvenings, KEPT_MS, MAX_PLANNED } from '../worker/evenings';
import type { PushBook } from '../worker/push';
import { addAccount } from './support/account';
import { rows, sqliteD1, type FakeD1 } from './support/sqlite';

const NOW = Date.UTC(2026, 11, 25, 12);
const FRIDAY = Date.UTC(2027, 0, 1, 19);
const SITE = 'https://unit.invalid';
const PLAN = { code: 'CLUB-ABC23', startMs: FRIDAY, seats: 6, sb: 5, bb: 10, stack: 1000, name: 'Ana' };
const guest = 'browser-of-somebody-1';
let db: FakeD1;
let told: Array<{ to: string[]; message: PushMessage }>;
let book: EveningBook;

const ask = (path = '', { who = null, method, body, now = NOW, origin = SITE }: { who?: string | null; method?: string; body?: object; now?: number; origin?: string } = {}) =>
  handleEvenings(new Request(`${SITE}/api/evenings${path}`, body ? { method: method ?? 'POST', body: JSON.stringify(body), headers: { Origin: origin, 'Content-Type': 'application/json' } } : {}), db, async () => who, now);
const evening = async (...a: Parameters<typeof ask>) => (await ask(...a)).json() as Promise<PlannedEvening>;
const plan = () => evening('', { who: 'ana', body: PLAN });

beforeEach(() => {
  db = sqliteD1();
  for (const id of ['ana', 'ben']) addAccount(db, id);
  told = [];
  book = new EveningBook(db, { tell: async (to: string[], _topic: string, message: PushMessage) => void told.push({ to, message }) } as unknown as PushBook);
});

describe('a planned evening', () => {
  it('shows everybody with the link who comes, the host first', async () => {
    const { id } = await plan();
    await ask(`/${id}/answer`, { who: 'ben', body: { coming: false, name: 'egal' } });
    expect(await evening(`/${id}/answer`, { body: { coming: true, name: ' Gina ', visitor: guest } })).toEqual({
      id, code: 'CLUB-ABC23', startMs: FRIDAY, seats: 6, sb: 5, bb: 10, stack: 1000, host: 'ana', coming: ['ana', 'Gina'], notComing: ['ben'], cancelled: false, mine: false, answer: true,
    });
    expect(await evening(`/${id}`, { who: 'ana' })).toMatchObject({ mine: true, answer: true });
    expect(await evening(`/${id}`)).toMatchObject({ mine: false, answer: null });
    expect(JSON.stringify(await evening(`/${id}`))).not.toMatch(/a:|g:/);
  });

  it('is the next one of whoever comes, until the night is over', async () => {
    const { id } = await plan();
    const next = async (who: string, now = NOW) => ((await (await ask('', { who, now })).json()) as { next: PlannedEvening | null }).next?.id ?? null;
    expect(await next('ana')).toBe(id);
    expect(await next('ben')).toBeNull();
    expect(await next('ana', FRIDAY + 3600_000)).toBe(id);
    expect(await next('ana', FRIDAY + 7 * 3600_000)).toBeNull();
    await ask(`/${id}/answer`, { who: 'ana', body: { coming: false, name: 'Ana' } });
    expect(await next('ana')).toBeNull();
  });

  it('is moved and called off only by whoever planned it, and the others hear about it', async () => {
    const { id } = await plan();
    await ask(`/${id}/answer`, { who: 'ben', body: { coming: true, name: 'Ben' } });
    expect((await ask(`/${id}`, { who: 'ben', method: 'PATCH', body: { startMs: FRIDAY + 3600_000 } })).status).toBe(403);
    expect((await ask(`/${id}`, { who: 'ben', method: 'DELETE', body: {} })).status).toBe(403);
    expect(await book.move(id, 'a:ana', FRIDAY + 3600_000)).toBe(true);
    expect(await book.callOff(id, 'a:ana')).toBe(true);
    expect(told).toEqual([
      { to: ['a:ben'], message: { title: 'Neuer Termin für den Pokerabend', body: 'Freitag, 1. Januar um 21:00 Uhr', path: `/abend/${id}`, tag: `abend-${id}` } },
      { to: ['a:ben'], message: { title: 'Pokerabend abgesagt', body: 'Freitag, 1. Januar um 21:00 Uhr', path: `/abend/${id}`, tag: `abend-${id}` } },
    ]);
    expect((await ask(`/${id}/answer`, { who: 'ben', body: { coming: true, name: 'Ben' } })).status).toBe(410);
    expect(await book.move(id, 'a:ana', FRIDAY)).toBe(false);
  });

  it('reminds everybody who comes once, shortly before', async () => {
    const { id } = await plan();
    await ask(`/${id}/answer`, { body: { coming: true, name: 'Gina', visitor: guest } });
    await ask(`/${id}/answer`, { who: 'ben', body: { coming: false, name: 'Ben' } });
    await book.remind(FRIDAY - DOORS_MS - 1);
    expect(told).toEqual([]);
    await book.remind(FRIDAY - DOORS_MS);
    await book.remind(FRIDAY - DOORS_MS + 60_000);
    expect(told).toEqual([{ to: ['a:ana', `g:${guest}`], message: expect.objectContaining({ title: 'Gleich ist Pokerabend', body: 'Los geht es um 20:00 Uhr. Der Tisch ist offen.' }) }]);
  });

  it('goes along when a guest signs in', async () => {
    const { id } = await evening('', { body: { ...PLAN, visitor: guest } });
    expect(await evening(`/${id}?visitor=${guest}`, { who: 'ben' })).toMatchObject({ mine: true, answer: true, host: 'ben' });
    expect(rows(db.db, `SELECT count(*) AS n FROM evening_guests WHERE visitor LIKE 'g:%'`)).toEqual([{ n: 0 }]);
  });

  it('is forgotten after three days, and with its account', async () => {
    const { id } = await plan();
    await ask('', { who: 'ben', body: { ...PLAN, startMs: FRIDAY + KEPT_MS + 9e6 }, now: FRIDAY + KEPT_MS + 1 });
    expect((await ask(`/${id}`)).status).toBe(410);
    await db.batch(forgetEvenings(db, 'ben'));
    expect(rows(db.db, 'SELECT * FROM evenings')).toEqual([]);
    expect(rows(db.db, 'SELECT * FROM evening_guests')).toEqual([]);
  });

  it('refuses what is not allowed', async () => {
    const status = async (...a: Parameters<typeof ask>) => (await ask(...a)).status;
    for (const wrong of [{ code: 'RANKED-1' }, { startMs: NOW - 3600_000 }, { startMs: NOW + PLAN_AHEAD_MS + 1 }, { seats: 12 }, { name: '  ' }, { bb: 1.5 }]) {
      expect(await status('', { who: 'ana', body: { ...PLAN, ...wrong } })).toBe(400);
    }
    expect(await status('', { body: PLAN })).toBe(400);
    expect(await status('', { who: 'ana', body: PLAN, origin: 'https://other.invalid' })).toBe(403);
    expect(await status('/nope')).toBe(404);
    for (let i = 0; i < MAX_PLANNED; i++) expect(await status('', { who: 'ana', body: PLAN })).toBe(200);
    expect(await status('', { who: 'ana', body: PLAN })).toBe(409);
  });

  it('fits into a calendar', async () => {
    const e = { ...(await plan()), host: 'Ana; die Große' };
    expect(calendarFile(e, SITE, NOW)).toContain(['DTSTART:20270101T190000Z', 'DTEND:20270101T230000Z', 'SUMMARY:Pokerabend mit Ana\\; die Große'].join('\r\n'));
    const res = await ask(`/${e.id}/abend.ics`);
    expect(res.headers.get('Content-Type')).toContain('text/calendar');
    expect(await res.text()).toContain(`URL:${SITE}/abend/${e.id}`);
  });
});
