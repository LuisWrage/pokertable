/**
 * A finished hand or session counts for the account even if the global database is away for longer or the table is
 * restarted in between: every booking is written down in the room before it is sent, and taken off once it is through.
 * What is left is sent again at the next alarm. A booking counts once, however often it is sent (seasonBook.ts).
 */
import type { SeasonBook } from '../party/table/options';
import { logFailure } from './logFailure';

type Call<What extends 'count' | 'meet' | 'settle'> = { what: What; with: Parameters<SeasonBook[What]> };
type AnyCall = Call<'count'> | Call<'meet'> | Call<'settle'>;
type Booking = AnyCall & { since: number };

const PREFIX = 'booking:';
/** Longer than all tries of one sending take, so an alarm never doubles a booking that is still under way. */
const SEND_AGAIN_MS = 5 * 60_000;
/** So many accounts in a row that do not get through: the database is away, the rest waits for the next alarm. */
const AWAY_AFTER = 3;
/** After so long nobody misses it any more. */
const GIVE_UP_MS = 14 * 24 * 3_600_000;

type Kv = Pick<SyncKvStorage, 'get' | 'put' | 'delete' | 'list'>;

export class KeptBookings {
  private readonly underWay = new Set<string>();

  /** `wakeBy`: the room is woken up at the latest then, to send what is left. */
  constructor(private readonly kv: Kv, private readonly book: SeasonBook, private readonly wakeBy: (at: number) => void) {}

  count(...booking: Parameters<SeasonBook['count']>): ReturnType<SeasonBook['count']> {
    return this.keep({ what: 'count', with: booking }, () => this.book.count(...booking));
  }

  meet(...booking: Parameters<SeasonBook['meet']>): Promise<void> {
    return this.keep({ what: 'meet', with: booking }, () => this.book.meet(...booking));
  }

  settle(...booking: Parameters<SeasonBook['settle']>): Promise<void> {
    return this.keep({ what: 'settle', with: booking }, () => this.book.settle(...booking));
  }

  private keep<T>(call: AnyCall, send: () => Promise<T>): Promise<T> {
    const [account, id] = call.with;
    const key = `${PREFIX}${id}|${account}`;
    this.kv.put(key, { ...call, since: Date.now() } satisfies Booking);
    this.wakeBy(Date.now() + SEND_AGAIN_MS);
    return this.through(key, send);
  }

  private async through<T>(key: string, send: () => Promise<T>): Promise<T> {
    this.underWay.add(key);
    try {
      const answer = await send();
      this.kv.delete(key);
      return answer;
    } finally {
      this.underWay.delete(key);
    }
  }

  private async send(booking: Booking): Promise<unknown> {
    if (booking.what === 'count') return this.book.count(...booking.with);
    if (booking.what === 'meet') return this.book.meet(...booking.with);
    return this.book.settle(...booking.with);
  }

  /** Sends what is left, the oldest first. The next alarm stands before the work begins. False: something still is left. */
  async sendLeft(now: number): Promise<boolean> {
    const left = [...this.kv.list<Booking>({ prefix: PREFIX })].sort(([, a], [, b]) => a.since - b.since || a.with[3] - b.with[3]);
    if (left.length) this.wakeBy(now + SEND_AGAIN_MS);
    const stuck = new Set<string>();
    for (const [key, booking] of left) {
      const [account] = booking.with;
      if (stuck.size >= AWAY_AFTER) break;
      if (this.underWay.has(key) || stuck.has(account)) continue;
      try {
        await this.through(key, () => this.send(booking));
      } catch (err) {
        stuck.add(account);
        logFailure('booking_not_sent', err, { since: booking.since });
        if (now - booking.since > GIVE_UP_MS) this.kv.delete(key);
      }
    }
    const [still] = this.kv.list({ prefix: PREFIX, limit: 1 });
    return !still;
  }
}
