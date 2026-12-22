import { expect, it } from 'vitest';
import { readJson } from '../party/readJson';

const stream = (...chunks: string[]) => new ReadableStream<Uint8Array>({
  start(c) {
    for (const x of chunks) c.enqueue(new TextEncoder().encode(x));
    c.close();
  },
});

it('parses a body split anywhere, even inside a character', async () => {
  const bytes = new TextEncoder().encode('{"name":"Jörg"}');
  const cut = bytes.indexOf(0xc3) + 1;
  const body = new ReadableStream<Uint8Array>({ start(c) { c.enqueue(bytes.slice(0, cut)); c.enqueue(bytes.slice(cut)); c.close(); } });
  expect(await readJson(body, 100)).toEqual({ name: 'Jörg' });
});

it('stops reading an endless body at the limit', async () => {
  let pulled = 0;
  const endless = new ReadableStream<Uint8Array>({ pull(c) { pulled += 1; c.enqueue(new Uint8Array(1000).fill(32)); } });
  expect(await readJson(endless, 4096)).toBeNull();
  expect(pulled).toBeLessThan(10);
});

it('tells no body from a broken one', async () => {
  expect(await readJson(null, 10)).toBeUndefined();
  expect(await readJson(stream(), 10)).toBeUndefined();
  expect(await readJson(stream('{oops'), 10)).toBeNull();
});
