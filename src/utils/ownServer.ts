import { introduced } from '#platform/server';

/** What our own server answered. Every way a request can go wrong has a name, so nobody mistakes one for another. */
export type ServerAnswer =
  | { kind: 'ok'; body: unknown }
  /** This server does not offer the service: a 404, or the page itself instead of an answer. */
  | { kind: 'off' }
  | { kind: 'limited'; seconds: number }
  /** `code`: why, in the words of the server (`{error}`). */
  | { kind: 'refused'; status: number; code?: string }
  /** No connection, a broken or a very late answer. May work in a moment. */
  | { kind: 'unreachable' };

const PATIENCE_MS = 10_000;

export interface Question {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  /** Sent as JSON. The server takes writing requests only with a body. */
  body?: unknown;
  signal?: AbortSignal;
  f?: typeof fetch;
}

/** Asks our own server for JSON. Never throws. */
export async function askServer(path: string, { method = 'GET', body, signal, f = fetch }: Question = {}): Promise<ServerAnswer> {
  const stop = new AbortController();
  const abort = () => stop.abort();
  const timer = setTimeout(abort, PATIENCE_MS);
  signal?.addEventListener('abort', abort);
  if (signal?.aborted) abort();
  try {
    const { url, headers, ...how } = await introduced(path);
    const res = await f(url, {
      method,
      signal: stop.signal,
      ...how,
      headers: { ...headers, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    if (res.status === 429) return { kind: 'limited', seconds: Math.max(1, Math.min(60, Math.ceil(Number(res.headers.get('Retry-After')) || 60))) };
    if (res.status >= 500) return { kind: 'unreachable' };
    const isJson = (res.headers.get('Content-Type') ?? '').includes('application/json');
    if (res.status === 404 || (res.ok && !isJson)) return { kind: 'off' };
    if (!res.ok) {
      const { error } = (isJson ? await res.json() : {}) as { error?: unknown };
      return { kind: 'refused', status: res.status, ...(typeof error === 'string' ? { code: error } : {}) };
    }
    return { kind: 'ok', body: await res.json() };
  } catch {
    return { kind: 'unreachable' };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
}
