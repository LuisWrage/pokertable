/** Who leaves something on a page anybody may open: an account, or the random id of a guest's browser. */
const GUEST = /^[A-Za-z0-9-]{16,64}$/;

/** Null: neither signed in nor a usable id. */
export const visitorKey = (account: string | null, guest: unknown): string | null =>
  account ? `a:${account}` : typeof guest === 'string' && GUEST.test(guest) ? `g:${guest}` : null;
