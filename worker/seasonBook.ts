/**
 * RP and challenges of the accounts in the global D1 (table account_seasons, migration global/0009).
 *
 * Every booking has an id and counts once: it reads the row, adds to it (src/challenges/progress.ts) and writes it back
 * only if nobody else wrote meanwhile. The row remembers the ids of its last bookings, so a try whose answer got lost is
 * recognised by the next one.
 */
import { keepsakesOf } from '../src/challenges/keepsakes';
import {
  addSession, countTally, EMPTY_PROGRESS, isBooked, progressView, withBooking,
  type ChallengeProgress, type Counted, type SeasonProgress, type SessionResult, type Tally,
} from '../src/challenges/progress';
import { seasonAt } from '../src/competitive/season';
import { addCareer, EMPTY_CAREER, type Career } from '../src/social/career';
import { seasonFieldAt } from '../src/competitive/seasonField';
import { betterRank, getRank, getRankForRp, type RankId } from '../src/competitive/tiers';
import type { D1Like } from '../party/persistence/ingest';
import type { AccountStanding, SeasonBook } from '../party/table/options';

/** Waits between the tries while the database does not answer. */
const RETRY_MS = [500, 2_000, 8_000, 30_000];
/** Two tables of one account rarely write at the same moment, never this often in a row. */
const MAX_RACES = 8;

interface Row { season: string; rp: number; progress: string; version: number }

/** The league these RP are worth right now. The best places are counted against the same field as in the Rangliste. */
function leagueAt(rp: number, now: number): RankId | null {
  if (rp <= 0) return null;
  const place = rp < getRank('meister').minRp ? null : 1 + seasonFieldAt(now).filter((p) => p.rp > rp).length;
  return getRankForRp(rp, place).id;
}

/** Rows written before a field existed simply have none of it yet; the league follows from the RP they hold. */
function read(row: Row | null): SeasonProgress {
  if (!row) return EMPTY_PROGRESS;
  const p: SeasonProgress = { ...EMPTY_PROGRESS, ...(JSON.parse(row.progress) as Partial<SeasonProgress>) };
  return { ...p, league: betterRank(p.league, row.rp > 0 ? getRankForRp(row.rp).id : null) };
}

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export class D1SeasonBook implements SeasonBook {
  constructor(private readonly db: D1Like, private readonly retryMs: readonly number[] = RETRY_MS) {}

  private async seasons(accountId: string): Promise<Row[]> {
    const { results } = await this.db.prepare('SELECT season, rp, progress, version FROM account_seasons WHERE account_id = ?1').bind(accountId).all<Row>();
    return results;
  }

  async standing(accountId: string, now: number): Promise<AccountStanding> {
    const { rp, leaves, keepsakes } = await this.view(accountId, now);
    return { rp, leaves, keepsakes };
  }

  /** Everything the lobby shows. */
  async view(accountId: string, now: number): Promise<ChallengeProgress & { keepsakes: string[] }> {
    const rows = await this.seasons(accountId);
    const { id } = seasonAt(now);
    const current = rows.find((r) => r.season === id) ?? null;
    return { ...progressView(read(current), current?.rp ?? 0, id, now), keepsakes: keepsakesOf(rows.map(read)) };
  }

  /** What everybody may see in the player window: the RP of this season and the hands of all seasons. */
  async career(accountId: string, now: number): Promise<{ rp: number; career: Career }> {
    const rows = await this.seasons(accountId);
    return {
      rp: rows.find((r) => r.season === seasonAt(now).id)?.rp ?? 0,
      career: rows.reduce((sum, r) => addCareer(sum, read(r).career), EMPTY_CAREER),
    };
  }

  async count(accountId: string, bookingId: string, tally: Tally, at: number): Promise<Pick<Counted, 'rp' | 'steps'> | null> {
    let counted: Pick<Counted, 'rp' | 'steps'> = { rp: 0, steps: [] };
    const booked = await this.book(accountId, bookingId, at, (progress, rp) => {
      const next = countTally(progress, tally, at);
      counted = { rp: next.rp, steps: next.steps };
      return { progress: next.progress, rp: rp + next.rp };
    });
    return booked ? counted : null;
  }

  async settle(accountId: string, bookingId: string, result: SessionResult, at: number): Promise<void> {
    await this.book(accountId, bookingId, at, (progress, rp) => addSession(progress, rp, result, at));
  }

  /** False: this account does not exist any more. Throws when the database stays out of reach. */
  private async book(
    accountId: string, bookingId: string, at: number, change: (progress: SeasonProgress, rp: number) => { progress: SeasonProgress; rp: number },
  ): Promise<boolean> {
    for (let failures = 0; ; ) {
      try {
        return await this.write(accountId, bookingId, at, change);
      } catch (err) {
        const wait = this.retryMs[failures++];
        if (wait === undefined) throw err;
        await pause(wait);
      }
    }
  }

  private async write(...[accountId, bookingId, at, change]: Parameters<D1SeasonBook['book']>): Promise<boolean> {
    const { id: season } = seasonAt(at);
    for (let race = 0; race < MAX_RACES; race++) {
      const row = await this.db.prepare('SELECT season, rp, progress, version FROM account_seasons WHERE account_id = ?1 AND season = ?2')
        .bind(accountId, season).first<Row>();
      const before = read(row);
      if (isBooked(before, bookingId)) return true;
      const { progress, rp } = change(before, row?.rp ?? 0);
      const json = JSON.stringify(withBooking({ ...progress, league: betterRank(progress.league, leagueAt(rp, at)) }, bookingId));
      const { meta } = row
        ? await this.db.prepare(`UPDATE account_seasons SET rp = ?3, progress = ?4, version = version + 1, updated_ms = ?5
            WHERE account_id = ?1 AND season = ?2 AND version = ?6`).bind(accountId, season, rp, json, at, row.version).run()
        : await this.db.prepare(`INSERT INTO account_seasons(account_id, season, rp, progress, version, updated_ms)
            SELECT player_id, ?2, ?3, ?4, 1, ?5 FROM accounts WHERE player_id = ?1 ON CONFLICT DO NOTHING`).bind(accountId, season, rp, json, at).run();
      if (meta.changes) return true;
      if (!row && !(await this.db.prepare('SELECT 1 AS there FROM accounts WHERE player_id = ?1').bind(accountId).first())) return false;
    }
    throw new Error('account_seasons: too many writers');
  }
}
