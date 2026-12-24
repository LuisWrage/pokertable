/**
 * A finished hand or session counts for the account even if the global database is away for longer or the table is
 * restarted in between: every booking is written down in the room before it is sent, and taken off once it is through.
 * What is left is sent again at the next alarm. A booking counts once, however often it is sent (seasonBook.ts).
 */
import type { SeasonBook } from '../party/table/options';
import { logFailure } from './logFailure';

type Call<What extends 'count' | 'settle'> = { what: What; with: Parameters<SeasonBook[What]> };
type Booking = (Call<'count'> | Call<'settle'>) & { since: number };

const PREFIX = 'booking:';
/** Longer than all tries of one sending take, so an alarm never doubles a booking that is still under way. */
export const SEND_AGAIN_MS = 5 * 60_000;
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

  settle(...booking: Parameters<SeasonBook['settle']>): Promise<void> {
    return this.keep({ what: 'settle', with: booking }, () => this.book.settle(...booking));
  }

  private keep<T>(call: Call<'count'> | Call<'settle'>, send: () => Promise<T>): Promise<T> {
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

  /** Sends what is left. False: something still is. */
  async sendLeft(now: number): Promise<boolean> {
    const left = [...this.kv.list<Booking>({ prefix: PREFIX })];
    for (const [key, booking] of left) {
      if (this.underWay.has(key)) continue;
      try {
        await this.through(key, async () => (booking.what === 'count' ? this.book.count(...booking.with) : this.book.settle(...booking.with)));
      } catch (err) {
        logFailure('booking_not_sent', err, { since: booking.since });
        if (now - booking.since > GIVE_UP_MS) this.kv.delete(key);
      }
    }
    const [still] = this.kv.list({ prefix: PREFIX, limit: 1 });
    return !still;
  }
}
