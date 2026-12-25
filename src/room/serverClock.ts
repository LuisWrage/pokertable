import type { PublicTableState } from '../../shared/types/protocol';

/** Smaller corrections would only make running clocks jitter. */
const WORTH_CORRECTING_MS = 50;
/** The device clock was set meanwhile. */
const CLOCK_WAS_SET_MS = 1000;

/**
 * Deadlines come in the server's time. Snapshots carry the server's "now", so they can be moved onto this device's
 * clock, which may be minutes off. The fastest snapshot counts: every other one was only longer on its way.
 */
export function createServerClock() {
  let ahead: number | null = null;
  return {
    localize(state: PublicTableState, serverNow: number | undefined, now = Date.now()): PublicTableState {
      if (serverNow === undefined) return state;
      const seen = serverNow - now;
      if (ahead === null || seen > ahead + WORTH_CORRECTING_MS || seen < ahead - CLOCK_WAS_SET_MS) ahead = seen;
      const offset = ahead;
      if (offset === 0) return state;
      const local = (ts: number) => ts - offset;
      return {
        ...state,
        turnDeadlineTs: state.turnDeadlineTs === null ? null : local(state.turnDeadlineTs),
        ...(state.dealChoice?.deadlineTs ? { dealChoice: { ...state.dealChoice, deadlineTs: local(state.dealChoice.deadlineTs) } } : {}),
        ...(state.discard?.deadlineTs ? { discard: { deadlineTs: local(state.discard.deadlineTs) } } : {}),
        ...(state.twiceOffer?.deadlineTs ? { twiceOffer: { ...state.twiceOffer, deadlineTs: local(state.twiceOffer.deadlineTs) } } : {}),
        ...(state.tournament?.nextLevelAt ? { tournament: { ...state.tournament, nextLevelAt: local(state.tournament.nextLevelAt) } } : {}),
        ...(state.nextHandAt ? { nextHandAt: local(state.nextHandAt) } : {}),
        seats: state.seats.map((s) =>
          s?.competitive?.afkGraceDeadlineAt ? { ...s, competitive: { ...s.competitive, afkGraceDeadlineAt: local(s.competitive.afkGraceDeadlineAt) } } : s,
        ),
      };
    },
  };
}
