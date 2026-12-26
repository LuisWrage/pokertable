import type { PushTopic, PushWants } from '../shared/push/types';

/** Who leaves something on a page anybody may open: an account, or the random id of a guest's browser. */
const GUEST = /^[A-Za-z0-9-]{16,64}$/;

/** Null: neither signed in nor a usable id. */
export const visitorKey = (account: string | null, guest: unknown): string | null =>
  account ? `a:${account}` : typeof guest === 'string' && GUEST.test(guest) ? `g:${guest}` : null;

/** The switches a page or the app sends: on is only what is said to be on. */
export function readWants(sent: unknown): PushWants {
  const wants = (sent ?? {}) as Partial<Record<PushTopic, unknown>>;
  return { invites: wants.invites === true, evenings: wants.evenings === true, hands: wants.hands === true };
}
