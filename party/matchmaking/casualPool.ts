import { isListableCode } from '../../shared/utils/tableCodes';

/** `occupied` counts seated people only; server seats yield to a person. */
export interface CasualReport {
  watching: number; occupied: number; running: boolean;
  /** Chairs of the table (default 6). Tables created by a player have 2 to 9. */
  seats?: number;
  /** Not offered to anyone right now (paused by its host). */
  closed?: boolean;
}

/** Bounded directory. Room reports include viewers, never identities. One cold start shared by concurrent visitors. */
export class CasualPool {
  private rooms = new Map<string, CasualReport & { until: number }>();
  constructor(private now: () => number, private code: () => string) {}

  report(code: string, r: CasualReport) {
    if (!isListableCode(code)) return;
    if (!r.watching || r.closed) this.rooms.delete(code);
    else if (this.rooms.has(code) || this.rooms.size < 128) this.rooms.set(code, { ...r, until: this.now() + 120000 });
  }

  /** A table strangers may come to right now. */
  isOpen(code: string): boolean {
    return (this.rooms.get(code)?.until ?? 0) > this.now();
  }

  private prune() {
    for (const [code,r] of this.rooms) if (r.until <= this.now()) this.rooms.delete(code);
  }

  pick(exclude?: string): string | null {
    this.prune();
    const candidates = [...this.rooms].filter(([code,r]) => code !== exclude && r.occupied < (r.seats ?? 6) && r.watching < 36);
    // Running tables first, then the one with the most people (with a chair left for one more): public play should meet people.
    candidates.sort(([,a],[,b]) => Number(b.running) - Number(a.running) || b.occupied - a.occupied);
    const chosen = candidates[0];
    return chosen ? chosen[0] : this.open(exclude);
  }

  /** The code of a new round. Null: there are too many already. */
  open(exclude?: string): string | null {
    this.prune();
    if (this.rooms.size >= 128) return null;
    for (let i=0; i<5; i++) {
      const code = this.code();
      if (code === exclude || this.rooms.has(code)) continue;
      this.rooms.set(code, { watching: 0, occupied: 0, running: false, until: this.now() + 10000 });
      return code;
    }
    return null;
  }
}
