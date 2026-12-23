/**
 * Account id the worker read from the session cookie, on its way to a room. The gate removes it from everything that
 * comes in from outside (worker/partyGate.ts).
 */
export const ACCOUNT_HEADER = 'x-pokertable-account';
/** In place of the id: somebody may be signed in, but the database does not answer. */
export const ACCOUNT_UNREACHABLE = '?';

/** Every JSON answer of the server: never cached, never guessed to be another type. */
export function json(body: unknown, status = 200, headers: HeadersInit = {}): Response {
  const h = new Headers(headers);
  h.set('Content-Type', 'application/json');
  h.set('Cache-Control', 'no-store');
  h.set('X-Content-Type-Options', 'nosniff');
  return new Response(JSON.stringify(body), { status, headers: h });
}

/** Parses a JSON body of at most `maxBytes`. Reading stops at the limit; too long or broken gives null, no body undefined. */
export async function readJson(body: ReadableStream<Uint8Array> | null, maxBytes: number): Promise<unknown> {
  if (!body) return undefined;
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let text = '';
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      return null;
    }
    text += decoder.decode(value, { stream: true });
  }
  if (size === 0) return undefined;
  try {
    return JSON.parse(text + decoder.decode()) as unknown;
  } catch {
    return null;
  }
}
