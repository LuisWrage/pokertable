/**
 * Planned poker evenings. The table is open before the evening is written down; whoever has the link may say whether they come.
 *   POST   /api/evenings {code, startMs, seats, sb, bb, stack, name, visitor?}  -> PlannedEvening
 *   GET    /api/evenings[?visitor=]                                       -> { next: PlannedEvening | null }   the visitor's next one
 *   GET    /api/evenings/<id>[?visitor=]                                  -> PlannedEvening
 *   GET    /api/evenings/<id>/abend.ics                                   -> the entry for a calendar
 *   POST   /api/evenings/<id>/answer {coming, name, visitor?}             -> PlannedEvening
 *   PATCH  /api/evenings/<id> {startMs, visitor?}                         -> PlannedEvening, only for whoever planned it
 *   DELETE /api/evenings/<id> {visitor?}                                  -> PlannedEvening, called off
 * `remind` runs with the clock of the worker (index.ts, `scheduled`).
 */
import { ACCOUNT_UNREACHABLE, json, readJson } from '../party/http';
import type { D1Like, D1PreparedLike } from '../party/persistence/ingest';
import { sanitizeName } from '../party/table/model';
import { DOORS_MS, EVENING_ID, EVENING_LASTS_MS, MAX_GUESTS, PLAN_AHEAD_MS, type PlannedEvening } from '../shared/evening/types';
import type { PushMessage } from '../shared/push/types';
import { randomCode } from '../shared/utils/randomCode';
import { logFailure } from './logFailure';
import { PushBook } from './push';
import { visitorKey } from './visitor';

/** An evening is forgotten so long after it began. */
export const KEPT_MS = 3 * 24 * 60 * 60 * 1000;
/** Evenings one visitor may have ahead of them. */
export const MAX_PLANNED = 10;
const HOUR_S = 3600;

interface Row { id: string; code: string; host: string; start_ms: number; seats: number; sb: number; bb: number; stack: number; cancelled: number }
interface Guest { visitor: string; name: string; coming: number }
interface Plan { code: string; startMs: number; seats: number; sb: number; bb: number; stack: number }

const when = new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
const clock = new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit' });

export class EveningBook {
  constructor(private readonly db: D1Like, private readonly push = new PushBook(db)) {}

  async plan(host: string, name: string, plan: Plan, now: number): Promise<string | null> {
    const ahead = await this.db.prepare('SELECT count(*) AS n FROM evenings WHERE host = ?1 AND start_ms > ?2 AND cancelled = 0').bind(host, now).first<{ n: number }>();
    if (ahead!.n >= MAX_PLANNED) return null;
    const id = randomCode(12);
    await this.db.batch([
      this.db.prepare('DELETE FROM evenings WHERE start_ms < ?1').bind(now - KEPT_MS),
      this.db.prepare('INSERT INTO evenings(id, code, host, start_ms, seats, sb, bb, stack, created_ms) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)')
        .bind(id, plan.code, host, plan.startMs, plan.seats, plan.sb, plan.bb, plan.stack, now),
      this.db.prepare('INSERT INTO evening_guests(evening_id, visitor, name, coming, at_ms) VALUES (?1, ?2, ?3, 1, ?4)').bind(id, host, name, now),
    ]);
    return id;
  }

  async get(id: string, visitor: string | null): Promise<PlannedEvening | null> {
    const row = await this.db.prepare('SELECT * FROM evenings WHERE id = ?1').bind(id).first<Row>();
    if (!row) return null;
    // An account is called what it is called today.
    const { results } = await this.db.prepare(`SELECT g.visitor, coalesce(p.display_name, g.name) AS name, g.coming FROM evening_guests g
      LEFT JOIN players p ON g.visitor = 'a:' || p.id WHERE g.evening_id = ?1 ORDER BY g.visitor <> ?2, g.at_ms, g.visitor`).bind(id, row.host).all<Guest>();
    const names = (coming: number) => results.filter((g) => g.coming === coming).map((g) => g.name);
    const own = results.find((g) => g.visitor === visitor);
    return {
      id, code: row.code, startMs: row.start_ms, seats: row.seats, sb: row.sb, bb: row.bb, stack: row.stack,
      host: results.find((g) => g.visitor === row.host)?.name ?? 'Ein Freund',
      coming: names(1), notComing: names(0), cancelled: !!row.cancelled,
      mine: row.host === visitor, answer: own ? !!own.coming : null,
    };
  }

  /** The next evening somebody planned or comes to. */
  async next(visitor: string, now: number): Promise<PlannedEvening | null> {
    const row = await this.db.prepare(`SELECT e.id FROM evening_guests g JOIN evenings e ON e.id = g.evening_id
      WHERE g.visitor = ?1 AND g.coming = 1 AND e.cancelled = 0 AND e.start_ms > ?2 ORDER BY e.start_ms LIMIT 1`).bind(visitor, now - EVENING_LASTS_MS).first<{ id: string }>();
    return row ? this.get(row.id, visitor) : null;
  }

  /** False: too many people already. */
  async answer(id: string, visitor: string, name: string, coming: boolean, now: number): Promise<boolean> {
    const { meta } = await this.db.prepare(`INSERT INTO evening_guests(evening_id, visitor, name, coming, at_ms)
      SELECT ?1, ?2, ?3, ?4, ?5 WHERE (SELECT count(*) FROM evening_guests WHERE evening_id = ?1 AND visitor <> ?2) < ?6
      ON CONFLICT(evening_id, visitor) DO UPDATE SET name = excluded.name, coming = excluded.coming`).bind(id, visitor, name, Number(coming), now, MAX_GUESTS).run();
    return meta.changes > 0;
  }

  /** False: it is somebody else's, or called off. Everybody who comes hears about the new time. */
  async move(id: string, host: string, startMs: number): Promise<boolean> {
    const { meta } = await this.db.prepare('UPDATE evenings SET start_ms = ?3, reminded = 0 WHERE id = ?1 AND host = ?2 AND cancelled = 0').bind(id, host, startMs).run();
    if (meta.changes) await this.tellGuests(id, host, { title: 'Neuer Termin für den Pokerabend', body: `${when.format(startMs)} Uhr` });
    return meta.changes > 0;
  }

  async callOff(id: string, host: string): Promise<boolean> {
    const { meta } = await this.db.prepare('UPDATE evenings SET cancelled = 1 WHERE id = ?1 AND host = ?2 AND cancelled = 0').bind(id, host).run();
    if (meta.changes) {
      const row = await this.db.prepare('SELECT start_ms FROM evenings WHERE id = ?1').bind(id).first<Row>();
      await this.tellGuests(id, host, { title: 'Pokerabend abgesagt', body: `${when.format(row!.start_ms)} Uhr` });
    }
    return meta.changes > 0;
  }

  private async tellGuests(id: string, except: string | null, message: Pick<PushMessage, 'title' | 'body'>): Promise<void> {
    const { results } = await this.db.prepare('SELECT visitor FROM evening_guests WHERE evening_id = ?1 AND coming = 1 AND visitor <> ?2').bind(id, except ?? '').all<{ visitor: string }>();
    await this.push.tell(results.map((g) => g.visitor), 'evenings', { ...message, path: `/abend/${id}`, tag: `abend-${id}` }, HOUR_S);
  }

  /** Reminds everybody whose evening begins soon, once. */
  async remind(now: number): Promise<void> {
    const { results } = await this.db.prepare(`UPDATE evenings SET reminded = 1 WHERE reminded = 0 AND cancelled = 0 AND start_ms > ?1 AND start_ms <= ?2 RETURNING id, start_ms`)
      .bind(now - DOORS_MS, now + DOORS_MS).all<Row>();
    await Promise.all(results.map((e) => this.tellGuests(e.id, null, { title: 'Gleich ist Pokerabend', body: `Los geht es um ${clock.format(e.start_ms)} Uhr. Der Tisch ist offen.` })));
  }

  /** A guest signed in: what they planned and answered in this browser is the account's now. */
  async adopt(guest: string, account: string): Promise<void> {
    await this.db.batch([
      this.db.prepare('UPDATE evenings SET host = ?2 WHERE host = ?1').bind(guest, account),
      this.db.prepare('UPDATE OR REPLACE evening_guests SET visitor = ?2 WHERE visitor = ?1').bind(guest, account),
    ]);
  }
}

const stamp = (ms: number) => new Date(ms).toISOString().replace(/[-:]|\.\d+/g, '');
const icsText = (text: string) => text.replace(/[\\;,]/g, (c) => `\\${c}`);

/** One entry for a calendar (RFC 5545), four hours long, with an alarm of its own. */
export function calendarFile(e: PlannedEvening, origin: string, now: number): string {
  const link = `${origin}/abend/${e.id}`;
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Poker Club//Pokerabend//DE', 'METHOD:PUBLISH', 'BEGIN:VEVENT',
    `UID:${e.id}@poker-club`, `DTSTAMP:${stamp(now)}`, `DTSTART:${stamp(e.startMs)}`, `DTEND:${stamp(e.startMs + 4 * HOUR_S * 1000)}`,
    `SUMMARY:${icsText(`Pokerabend mit ${e.host}`)}`, `DESCRIPTION:${icsText(`Blinds ${e.sb}/${e.bb}. Zum Tisch: ${link}`)}`, `URL:${link}`,
    ...(e.cancelled ? ['STATUS:CANCELLED'] : []),
    'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Pokerabend', 'TRIGGER:-PT15M', 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR', '',
  ].join('\r\n');
}

const fail = (code: string, status: number) => json({ error: code }, status);
const whole = (v: unknown, least: number, most: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= least && v <= most;

function readPlan({ code, startMs, seats, sb, bb, stack }: Record<string, unknown>, now: number): Plan | null {
  if (typeof code !== 'string' || !/^CLUB-[A-Z0-9]{5}$/.test(code) || !isAhead(startMs, now)) return null;
  return whole(seats, 2, 9) && whole(sb, 1, 1e6) && whole(bb, 1, 1e6) && whole(stack, 1, 1e9) ? { code, startMs, seats, sb, bb, stack } : null;
}
const isAhead = (startMs: unknown, now: number): startMs is number => whole(startMs, now - DOORS_MS, now + PLAN_AHEAD_MS);

/** `signedIn`: account id of the cookie, null for a guest, ACCOUNT_UNREACHABLE when nobody knows. */
export async function handleEvenings(request: Request, db: D1Like | undefined, signedIn: () => Promise<string | null>, now = Date.now(), push?: PushBook): Promise<Response> {
  if (!db) return fail('EVENINGS_OFF', 404);
  const url = new URL(request.url);
  const [id, action, ...more] = url.pathname.slice('/api/evenings'.length).split('/').slice(1);
  const { method } = request;
  const book = new EveningBook(db, push);
  try {
    if (more.length || (id !== undefined && !EVENING_ID.test(id)) || (action !== undefined && action !== 'answer' && action !== 'abend.ics')) return fail('NOT_FOUND', 404);
    if (method === 'GET' && action === 'abend.ics') {
      const evening = await book.get(id, null);
      if (!evening) return fail('GONE', 410);
      return new Response(calendarFile(evening, url.origin, now), { headers: { 'Content-Type': 'text/calendar; charset=utf-8', 'Content-Disposition': 'inline; filename="pokerabend.ics"', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
    }
    const account = await signedIn();
    if (account === ACCOUNT_UNREACHABLE) return fail('SERVER_ERROR', 503);
    const who = async (guest: unknown) => {
      const guestKey = visitorKey(null, guest);
      if (account && guestKey) await book.adopt(guestKey, `a:${account}`);
      return account ? `a:${account}` : guestKey;
    };
    const show = async (which: string, visitor: string | null) => {
      const evening = await book.get(which, visitor);
      return evening ? json(evening) : fail('GONE', 410);
    };
    if (method === 'GET') {
      if (action) return fail('METHOD_NOT_ALLOWED', 405);
      const visitor = await who(url.searchParams.get('visitor'));
      if (id) return await show(id, visitor);
      return json({ next: visitor ? await book.next(visitor, now) : null });
    }

    if (request.headers.get('Origin') !== url.origin) return fail('BAD_ORIGIN', 403);
    if (!(request.headers.get('Content-Type') ?? '').includes('application/json')) return fail('BAD_REQUEST', 415);
    const body = await readJson(request.body, 1024);
    if (!body || typeof body !== 'object') return fail('BAD_REQUEST', 400);
    const { startMs, coming, name: rawName, visitor: guest } = body as Record<string, unknown>;
    const visitor = await who(guest);
    if (!visitor) return fail('BAD_REQUEST', 400);
    const name = typeof rawName === 'string' ? sanitizeName(rawName) : '';
    if (method === 'POST' && !id) {
      const plan = readPlan(body as Record<string, unknown>, now);
      if (!plan || !name) return fail('BAD_REQUEST', 400);
      const made = await book.plan(visitor, name, plan, now);
      return made ? await show(made, visitor) : fail('FULL', 409);
    }
    if (!id) return fail('METHOD_NOT_ALLOWED', 405);
    if (method === 'POST' && action === 'answer') {
      if (typeof coming !== 'boolean' || !name) return fail('BAD_REQUEST', 400);
      const evening = await book.get(id, visitor);
      if (!evening || evening.cancelled) return fail('GONE', 410);
      return (await book.answer(id, visitor, name, coming, now)) ? await show(id, visitor) : fail('FULL', 409);
    }
    if (action) return fail('METHOD_NOT_ALLOWED', 405);
    if (method === 'PATCH') {
      if (!isAhead(startMs, now)) return fail('BAD_REQUEST', 400);
      return (await book.move(id, visitor, startMs)) ? await show(id, visitor) : fail('NOT_YOURS', 403);
    }
    if (method === 'DELETE') return (await book.callOff(id, visitor)) ? await show(id, visitor) : fail('NOT_YOURS', 403);
    return fail('METHOD_NOT_ALLOWED', 405);
  } catch (err) {
    logFailure('evening_error', err, { method });
    return fail('SERVER_ERROR', 503);
  }
}

/** For an account that is deleted: what it planned goes with it, and its name in the evenings of others. */
export const forgetEvenings = (db: D1Like, accountId: string): D1PreparedLike[] => [
  db.prepare(`DELETE FROM evenings WHERE host = 'a:' || ?1`).bind(accountId),
  db.prepare(`DELETE FROM evening_guests WHERE visitor = 'a:' || ?1`).bind(accountId),
];
