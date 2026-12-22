import type { PokerTable } from '../pokerTable';

/**
 * The one running wait of a table: runout steps and the time a result stays on the felt. A pause freezes it and keeps the
 * remaining time.
 */
export class PhaseClock {
  /** Runout steps and show/showdown hold. Frozen (remaining time kept) while the table is paused. */
  private timer: ReturnType<typeof setTimeout> | null = null;
  task: { fn: () => void | Promise<void>; dueAt: number; gen: number } | null = null;
  remainingMs: number | null = null;
  private gen = 0;

  constructor(private readonly table: PokerTable) {}

  /** Runs `fn` (inside the task queue) after `ms`; starts frozen if the table is paused. */
  schedule(ms: number, fn: () => void | Promise<void>): void {
    this.clear();
    const gen = ++this.gen;
    this.task = { fn, dueAt: this.table.now() + ms, gen };
    if (this.table.state.isPaused) {
      this.remainingMs = ms;
      return;
    }
    this.arm(ms, gen);
  }

  private arm(ms: number, gen: number): void {
    this.timer = setTimeout(() => {
      void this.table.enqueue(async () => {
        const task = this.task;
        if (!task || task.gen !== gen) return; // cleared or replaced meanwhile
        if (this.remainingMs !== null) return; // paused after the timer fired: resume re-arms it
        this.timer = null;
        this.task = null;
        await task.fn();
      });
    }, ms);
  }

  /** Pause: stop the runout / show-window clock but remember how much time was left. */
  freeze(): void {
    if (!this.task || this.remainingMs !== null) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.remainingMs = Math.max(0, this.task.dueAt - this.table.now());
  }

  resume(): void {
    if (!this.task || this.remainingMs === null) return;
    const ms = this.remainingMs;
    this.remainingMs = null;
    this.task.dueAt = this.table.now() + ms;
    this.arm(ms, this.task.gen);
  }

  clear(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.task = null;
    this.remainingMs = null;
  }
}
