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
